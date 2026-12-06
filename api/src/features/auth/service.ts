import { SignJWT, createRemoteJWKSet, errors as joseErrors, jwtVerify } from 'jose';
import type { JWTPayload } from 'jose';

import { ACCESS_TOKEN_AUDIENCE, ACCESS_TOKEN_ISSUER, jwtKey } from '../../core/auth';
import { newId } from '../../core/db';
import type { Db } from '../../core/db';
import { ServiceUnavailableError, UnauthorizedError } from '../../core/errors';
import { log } from '../../core/logging';
import * as repo from './repository';
import * as pushTokens from '../push-tokens/repository';
import type { GoogleSessionResponse, SessionResponse } from './schemas';

/** Short on purpose (R-23): an access token cannot be revoked, so it only has to outlive one refresh. */
export const ACCESS_TTL_SECONDS = 15 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const REFRESH_TTL_MS = 60 * DAY_MS;
/** Absolute cap on a refresh family (R-24): rotation extends a session by 60 days at a time, but never past this age. */
export const FAMILY_MAX_AGE_MS = 180 * DAY_MS;
/** See `refresh`: a token rotated this recently is a retry/double-fire, not theft. */
const ROTATION_GRACE_MS = 30_000;

const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
// Module scope = one key cache per isolate (jose caches keys and cools down refetches).
const googleJwks = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), {
  timeoutDuration: 5000,
  cooldownDuration: 30_000,
});

const INVALID_GOOGLE = 'Invalid Google ID token.';
/**
 * R-22 (no nonce: the sign-in library cannot carry one): a Google ID token must be fresh and is accepted once. The app sends it
 * within seconds of Google issuing it, so five minutes only stops a token that was captured and kept for later.
 */
export const GOOGLE_TOKEN_MAX_AGE_SECONDS = 5 * 60;
/** Phones and Google's clock may disagree a little; applies to `iat` and `exp`. */
const GOOGLE_CLOCK_TOLERANCE_SECONDS = 60;
/** Codes the app acts on: get a new token from Google and try once more. */
export const GOOGLE_TOKEN_STALE = 'google_token_stale';
export const GOOGLE_TOKEN_USED = 'google_token_used';
const INVALID_REFRESH = 'Invalid refresh token.';

export interface GoogleIdentity {
  subject: string;
  email: string;
  /** Token expiry, epoch seconds: how long its one-time-use record has to be kept. */
  expiresAt: number;
}

/** Verify a Google ID token (signature, issuer, audience, expiry) and require a verified email. */
export async function verifyGoogleIdToken(idToken: string, clientIds: string[]): Promise<GoogleIdentity> {
  if (clientIds.length === 0) throw new ServiceUnavailableError('Sign-in is not configured (missing GOOGLE_WEB_CLIENT_ID).');
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(idToken, googleJwks, {
      issuer: GOOGLE_ISSUERS,
      audience: clientIds,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'iat', 'sub'],
      maxTokenAge: GOOGLE_TOKEN_MAX_AGE_SECONDS,
      clockTolerance: GOOGLE_CLOCK_TOLERANCE_SECONDS,
    }));
  } catch (err) {
    // Too old (or issued in the future): a genuine token, just not a fresh one. The app fetches a new one and retries.
    if ((err instanceof joseErrors.JWTExpired || err instanceof joseErrors.JWTClaimValidationFailed) && err.claim === 'iat') {
      throw new UnauthorizedError(INVALID_GOOGLE, GOOGLE_TOKEN_STALE);
    }
    if (err instanceof joseErrors.JOSEError && !(err instanceof joseErrors.JWKSTimeout)) throw new UnauthorizedError(INVALID_GOOGLE);
    // Google's key set unreachable is not the client's fault: do not make the app discard its sign-in.
    log.error('google_jwks_unavailable', { err });
    throw new ServiceUnavailableError('Google sign-in is temporarily unavailable.', 5);
  }
  const verified = payload['email_verified'] === true || payload['email_verified'] === 'true';
  const email = payload['email'];
  if (!verified || typeof email !== 'string' || !email || !payload.sub) throw new UnauthorizedError(INVALID_GOOGLE);
  return { subject: payload.sub, email, expiresAt: payload.exp ?? 0 };
}

const b64url = (bytes: Uint8Array): string => {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface Minted {
  id: string;
  refreshToken: string;
  refreshHash: string;
  expiresAt: string;
}

/** A new refresh token whose expiry never passes the end of its family's absolute lifetime. */
async function mint(familyStartedMs: number): Promise<Minted> {
  const refreshToken = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const expires = Math.min(Date.now() + REFRESH_TTL_MS, familyStartedMs + FAMILY_MAX_AGE_MS);
  return {
    id: newId(),
    refreshToken,
    refreshHash: await sha256Hex(refreshToken),
    expiresAt: new Date(expires).toISOString(),
  };
}

async function toResponse(
  secret: string | undefined,
  user: { id: string; email: string | null },
  sessionId: string,
  refreshToken: string,
): Promise<SessionResponse> {
  const key = jwtKey(secret);
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + ACCESS_TTL_SECONDS;
  // No email claim (R-23): a bearer token gets logged and copied; `users.email` is read when needed.
  const accessToken = await new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuer(ACCESS_TOKEN_ISSUER)
    .setAudience(ACCESS_TOKEN_AUDIENCE)
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(key);
  return {
    access_token: accessToken,
    token_type: 'bearer',
    expires_in: ACCESS_TTL_SECONDS,
    expires_at: exp,
    refresh_token: refreshToken,
    user: { id: user.id, email: user.email },
  };
}

/**
 * Google sign-in. Identity (google, sub) -> user; an unknown `sub` always creates a new account (R-01: never link by email,
 * a reassigned address or re-registered domain would otherwise land in the previous owner's financial data). `users.email`
 * has no UNIQUE index, so two accounts may share an address; each keeps its own data. The `users` row exists from here on
 * (other tables have FKs to it); "not onboarded yet" is `users.username IS NULL`, not row absence (see user-profile/service.ts).
 */
export async function signInWithGoogle(
  db: Db,
  config: { jwtSecret: string | undefined; googleClientIds: string[] },
  idToken: string,
  consent: { termsVersion?: string | undefined; privacyVersion?: string | undefined } = {},
): Promise<GoogleSessionResponse> {
  jwtKey(config.jwtSecret); // 503 before any work if the deployment is unconfigured
  const google = await verifyGoogleIdToken(idToken, config.googleClientIds);
  // One use per token (R-22). Recorded before any account work, so two racing requests with one token cannot both win.
  const firstUse = await repo.claimGoogleToken(db, await sha256Hex(idToken), new Date(google.expiresAt * 1000).toISOString());
  if (!firstUse) throw new UnauthorizedError(INVALID_GOOGLE, GOOGLE_TOKEN_USED);

  let userId = await repo.findIdentityUser(db, 'google', google.subject);
  if (!userId) {
    const created = newId();
    try {
      await repo.createUserWithIdentity(db, { provider: 'google', subject: google.subject, email: google.email, userId: created });
      userId = created;
    } catch (err) {
      // A concurrent first sign-in won the identity (its transaction, user row included, committed).
      userId = await repo.findIdentityUser(db, 'google', google.subject);
      if (!userId) throw err;
    }
  }
  const { onboarded } = await repo.recordSignIn(db, {
    userId,
    provider: 'google',
    subject: google.subject,
    email: google.email,
    termsVersion: consent.termsVersion,
    privacyVersion: consent.privacyVersion,
  });

  const startedAt = Date.now();
  const session = await mint(startedAt);
  await repo.insertSession(db, {
    id: session.id,
    userId,
    refreshHash: session.refreshHash,
    familyId: newId(),
    familyStartedAt: new Date(startedAt).toISOString(),
    expiresAt: session.expiresAt,
  });
  // The body's email is Google's verified one (also stored on the user); the access token carries none.
  const response = await toResponse(config.jwtSecret, { id: userId, email: google.email }, session.id, session.refreshToken);
  return { ...response, onboarded };
}

/**
 * Refresh-token rotation with reuse detection.
 *
 * ponytail: a rotated token presented again is either theft or a mobile retry/double-fire (response
 * lost, or two requests raced). Within ROTATION_GRACE_MS of the rotation it is answered like a normal
 * refresh: a fresh child in the same family (only while the family still has a live session, so a sign-out
 * in between wins), so a client that never saw the first response stays signed in. An older replay
 * revokes the whole family. Cost: a token stolen and replayed inside the 30 s window gets a session too.
 */
export async function refresh(db: Db, secret: string | undefined, refreshToken: string): Promise<SessionResponse> {
  jwtKey(secret);
  const row = await repo.findByRefreshHash(db, await sha256Hex(refreshToken));
  if (!row) throw new UnauthorizedError(INVALID_REFRESH);

  // Absolute lifetime (R-24): a family older than FAMILY_MAX_AGE_MS cannot be rotated, whatever its rows say.
  const familyStartedAt = row.family_started_at ?? row.created_at;
  const familyStartedMs = Date.parse(familyStartedAt);
  if (!Number.isFinite(familyStartedMs) || Date.now() - familyStartedMs >= FAMILY_MAX_AGE_MS) {
    await repo.revokeFamily(db, row.family_id);
    throw new UnauthorizedError(INVALID_REFRESH);
  }

  const now = new Date().toISOString();
  if (row.revoked_at) {
    const recentRotation = row.replaced_by !== null && Date.now() - Date.parse(row.revoked_at) < ROTATION_GRACE_MS;
    if (!recentRotation || row.expires_at <= now) {
      if (!recentRotation) await repo.revokeFamily(db, row.family_id);
      throw new UnauthorizedError(INVALID_REFRESH);
    }
    const email = await repo.userEmail(db, row.user_id);
    const child = await mint(familyStartedMs);
    const minted = await repo.insertGraceChild(db, {
      id: child.id,
      userId: row.user_id,
      refreshHash: child.refreshHash,
      familyId: row.family_id,
      familyStartedAt,
      expiresAt: child.expiresAt,
    });
    if (!minted) throw new UnauthorizedError(INVALID_REFRESH); // the family was signed out meanwhile
    return toResponse(secret, { id: row.user_id, email }, child.id, child.refreshToken);
  }
  if (row.expires_at <= now) throw new UnauthorizedError(INVALID_REFRESH);

  const email = await repo.userEmail(db, row.user_id);
  const next = await mint(familyStartedMs);
  const won = await repo.rotate(db, row.id, {
    id: next.id,
    userId: row.user_id,
    refreshHash: next.refreshHash,
    familyId: row.family_id,
    familyStartedAt,
    expiresAt: next.expiresAt,
  });
  if (!won) return refresh(db, secret, refreshToken); // lost the race to a concurrent refresh of this token: it is now a grace replay
  return toResponse(secret, { id: row.user_id, email }, next.id, next.refreshToken);
}

/**
 * Sign out. The refresh token proves who is signing out, so no access token is needed (R-02: it has often expired by
 * the time the user taps Sign out). With a refresh token the whole refresh family is revoked and, when the device's
 * `expo_push_token` is given, that push token is deleted for the same user. An unknown, expired or already revoked
 * refresh token is not an error (idempotent); a request with neither a refresh token nor a valid access token has
 * nobody to sign out and answers 401. `scope: 'global'` revokes every session of the user.
 */
export async function signOut(
  db: Db,
  caller: { userId: string | undefined; sessionId: string | undefined },
  body: { scope: 'global' | 'local'; refresh_token?: string | undefined; expo_push_token?: string | undefined },
): Promise<void> {
  const row = body.refresh_token ? await repo.findByRefreshHash(db, await sha256Hex(body.refresh_token)) : null;
  // Only a live token (not revoked, not expired) may act for the whole account: a leaked old token must not be able
  // to sign the user out everywhere or remove their push token. A dead token can still end its own family, which is
  // what refresh-token reuse detection does anyway.
  const live = row !== null && row.revoked_at === null && row.expires_at > new Date().toISOString();
  const userId = (live ? row.user_id : undefined) ?? caller.userId;
  if (!userId) {
    if (row) await repo.revokeFamily(db, row.family_id);
    if (body.refresh_token) return; // unknown or dead token and no valid access token: nothing more to do
    throw new UnauthorizedError('Not authenticated.');
  }

  if (body.scope === 'global') await repo.revokeAllForUser(db, userId);
  else if (row && row.user_id === userId) await repo.revokeFamily(db, row.family_id);
  else if (caller.sessionId && caller.userId) await repo.revokeSession(db, caller.userId, { id: caller.sessionId });

  if (body.expo_push_token) await pushTokens.deleteToken(db, userId, body.expo_push_token);
}
