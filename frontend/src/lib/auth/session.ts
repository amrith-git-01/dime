import { getDimeApiBaseUrl } from "@/lib/api/baseUrl";
import { reportError } from "@/lib/reportError";

import {
  clearStoredAuthSession,
  readStoredAuthSession,
  writeStoredAuthSession,
} from "./authStorage";
import {
  parseAuthSession,
  parseSignInResponse,
  type AuthSession,
  type SignInResponse,
} from "./types";

/** Refresh when the access token has less than this left. */
const REFRESH_BUFFER_MS = 60_000;
const REQUEST_TIMEOUT_MS = 20_000;

/**
 * The server could not be reached, or answered with an error that says nothing about the session
 * (5xx, 429, timeout). The stored session is kept; the caller should retry later.
 */
export class AuthNetworkError extends Error {
  override name = "AuthNetworkError";
}

/**
 * The server answered 200 but the body is not a session the app can use (a contract break or a
 * proxy error page). Treated like an unreachable server (the stored session is kept, the caller
 * retries later) and reported, because retrying cannot fix it.
 */
export class AuthInvalidResponseError extends AuthNetworkError {
  override name = "AuthInvalidResponseError";
}

/** The server rejected a sign-in attempt (bad or expired Google token, unconfigured server). */
export class AuthRejectedError extends Error {
  override name = "AuthRejectedError";
}

/**
 * The server refused the Google token only because it was already used or is no longer fresh
 * (a token signs in once, within minutes of being issued). A new token from Google will work.
 */
export class GoogleTokenNotFreshError extends AuthRejectedError {
  override name = "GoogleTokenNotFreshError";
}

const GOOGLE_TOKEN_NOT_FRESH_CODES = new Set(["google_token_used", "google_token_stale"]);

type Listener = (session: AuthSession | null) => void;

let current: AuthSession | null = readStoredAuthSession();

// Local end-to-end runs only (debug builds against `wrangler dev`): a session minted for a seeded
// test user, passed when starting Metro. Never set for release bundles, and __DEV__ strips it.
if (__DEV__ && !current && process.env.EXPO_PUBLIC_DEV_SESSION) {
  try {
    current = parseAuthSession(JSON.parse(process.env.EXPO_PUBLIC_DEV_SESSION));
    if (current) {
      writeStoredAuthSession(current);
    }
  } catch {
    current = null;
  }
}

const listeners = new Set<Listener>();
let inflightRefresh: Promise<AuthSession | null> | null = null;

/** The current session, from memory (loaded from the encrypted store at launch). */
export function getSession(): AuthSession | null {
  return current;
}

/** Called with the new session (or null) after every sign-in, token refresh and sign-out. Returns unsubscribe. */
export function subscribeSession(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Persist first, then expose: a crash between the two can never leave a rotated-away refresh token on disk. */
function commit(session: AuthSession | null): void {
  if (session) {
    writeStoredAuthSession(session);
  } else {
    clearStoredAuthSession();
  }
  current = session;
  for (const listener of [...listeners]) {
    listener(session);
  }
}

/** Forget the session on this device (sign-out, or the server revoked it). */
export function clearSession(): void {
  if (current || readStoredAuthSession()) {
    commit(null);
  }
}

type PostResult = { status: number; body: unknown };

async function postJson(
  path: string,
  body: unknown,
  accessToken?: string,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<PostResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${getDimeApiBaseUrl()}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    let parsed: unknown = null;
    try {
      parsed = await response.json();
    } catch {
      // 204 or a non-JSON error page
    }
    return { status: response.status, body: parsed };
  } catch {
    throw new AuthNetworkError("Can't reach the server. Check your connection.");
  } finally {
    clearTimeout(timer);
  }
}

function detailOf(body: unknown): string | null {
  const detail = (body as { detail?: unknown } | null)?.detail;
  return typeof detail === "string" && detail.length > 0 ? detail : null;
}

/** Which terms and privacy policy the user was shown when they tapped sign-in (recorded by the server). */
export type SignInConsent = { termsVersion: string; privacyVersion: string };

/**
 * Exchange a Google ID token for a Dime session and store it. Resolves with the session and
 * whether the server says this user already finished setup (null from a server without the flag).
 */
export async function signInWithGoogleIdToken(
  idToken: string,
  consent?: SignInConsent,
): Promise<SignInResponse> {
  const { status, body } = await postJson("/api/v1/auth/google", {
    id_token: idToken,
    ...(consent
      ? {
          terms_version: consent.termsVersion,
          privacy_version: consent.privacyVersion,
        }
      : {}),
  });
  if (status >= 500 || status === 429) {
    throw new AuthNetworkError("Sign-in is unavailable right now. Try again.");
  }
  if (status !== 200) {
    const code = (body as { code?: unknown } | null)?.code;
    const message = detailOf(body) ?? "Couldn't sign in with Google. Try again.";
    if (status === 401 && typeof code === "string" && GOOGLE_TOKEN_NOT_FRESH_CODES.has(code)) {
      throw new GoogleTokenNotFreshError(message);
    }
    throw new AuthRejectedError(message);
  }
  const parsed = parseSignInResponse(body);
  if (!parsed) {
    const error = new AuthInvalidResponseError(
      "Sign-in is unavailable right now. Try again.",
    );
    reportError(error, "auth/google answered 200 with an unusable body");
    throw error;
  }
  commit(parsed.session);
  return parsed;
}

async function runRefresh(snapshot: AuthSession): Promise<AuthSession | null> {
  // The refresh token is single use: this is the only request that may carry it.
  const { status, body } = await postJson("/api/v1/auth/refresh", {
    refresh_token: snapshot.refresh_token,
  });

  // The user signed out (or in again) while the request was in flight: drop its result.
  const superseded = current?.refresh_token !== snapshot.refresh_token;

  const refreshed = status === 200 ? parseAuthSession(body) : null;
  if (refreshed) {
    if (superseded) {
      return current;
    }
    commit(refreshed);
    return refreshed;
  }
  if (status === 401) {
    if (!superseded) {
      commit(null);
    }
    return current;
  }
  // 5xx, 429, a malformed body: the session may be fine. Keep it and let the caller retry.
  if (status === 200) {
    const error = new AuthInvalidResponseError(
      "Couldn't refresh the session. Try again later.",
    );
    reportError(error, "auth/refresh answered 200 with an unusable body");
    throw error;
  }
  throw new AuthNetworkError("Couldn't refresh the session. Try again later.");
}

/**
 * Rotate the token pair. One request at a time: concurrent callers share the same promise, so the
 * same refresh token is never sent twice (the server revokes a token family on reuse).
 *
 * Resolves with the new session; null when there is none (signed out, or the server rejected the
 * refresh token with 401, in which case the session is cleared). Rejects with `AuthNetworkError`
 * when the server could not be reached, keeping the session.
 *
 * `staleAccessToken`: the token a request just failed with. If the session already holds a newer
 * one (another caller refreshed meanwhile), that one is returned without a new rotation.
 */
export function refreshSession(options?: {
  staleAccessToken?: string | undefined;
}): Promise<AuthSession | null> {
  if (inflightRefresh) {
    return inflightRefresh;
  }
  const snapshot = current;
  if (!snapshot) {
    return Promise.resolve(null);
  }
  if (
    options?.staleAccessToken &&
    snapshot.access_token !== options.staleAccessToken
  ) {
    return Promise.resolve(snapshot);
  }
  const promise = runRefresh(snapshot).finally(() => {
    inflightRefresh = null;
  });
  inflightRefresh = promise;
  return promise;
}

/**
 * A usable access token, refreshing first when it expires within a minute. Null when signed out.
 * If the refresh cannot reach the server, a token that has not actually expired yet is still
 * returned; otherwise `AuthNetworkError` is thrown.
 */
export async function getAccessToken(): Promise<string | null> {
  const session = current;
  if (!session) {
    return null;
  }
  if (session.expires_at * 1000 - Date.now() > REFRESH_BUFFER_MS) {
    return session.access_token;
  }
  try {
    return (await refreshSession())?.access_token ?? null;
  } catch (error) {
    if (
      error instanceof AuthNetworkError &&
      session.expires_at * 1000 > Date.now()
    ) {
      return session.access_token;
    }
    throw error;
  }
}

/**
 * Tell the server to revoke this device's session (and forget this device's push token, when
 * given). The refresh token alone authorises it, so an expired access token cannot make the call
 * fail; nothing is sent as a bearer token. Idempotent on the server. Rejects when the server could
 * not be reached or refused; the caller still clears the local session.
 *
 * `options.session`: revoke this session instead of the current one, using its refresh token as
 * it is (no refresh), so the call can run after the local session has already been cleared.
 * `options.expoPushToken`: this device's Expo push token, deleted in the same call.
 * `options.timeoutMs`: give up sooner than the default request timeout.
 */
export async function signOutRemote(options?: {
  session?: AuthSession;
  expoPushToken?: string | undefined;
  timeoutMs?: number;
}): Promise<void> {
  const session = options?.session ?? current;
  if (!session) {
    return;
  }
  const { status } = await postJson(
    "/api/v1/auth/sign-out",
    {
      refresh_token: session.refresh_token,
      ...(options?.expoPushToken
        ? { expo_push_token: options.expoPushToken }
        : {}),
    },
    undefined,
    options?.timeoutMs,
  );
  // 401 (an older server that still wants a bearer token): the session is gone or expired anyway.
  if (status >= 400 && status !== 401) {
    throw new AuthNetworkError("Sign-out request failed.");
  }
}
