import { SignJWT, decodeJwt, exportJWK, generateKeyPair } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';

import { USER_ID, call, makeEnv, signToken } from './helpers';
import { oneRow, rowsOf, seedPushToken, seedUser, testDb } from './db';
import { json, useSupabaseStub } from './supabase-stub';

// Google's keys are served by a stubbed fetch; D1 is real.
const stub = useSupabaseStub();
const AUD = 'test-web-client.apps.googleusercontent.com';
const KID = 'test-kid';

let privateKey: CryptoKey;
let publicJwk: Record<string, unknown>;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256', { extractable: true });
  privateKey = pair.privateKey;
  publicJwk = { ...(await exportJWK(pair.publicKey)), kid: KID, alg: 'RS256', use: 'sig' };
});

function stubGoogleKeys() {
  stub.on('GET', '/oauth2/v3/certs', () => json({ keys: [publicJwk] }));
}

interface GoogleOpts {
  sub?: string;
  email?: string | null;
  email_verified?: boolean;
  aud?: string;
  iss?: string;
  exp?: number;
  iat?: number;
}

async function googleToken(o: GoogleOpts = {}): Promise<string> {
  const claims: Record<string, unknown> = { email_verified: o.email_verified ?? true };
  if (o.email !== null) claims['email'] = o.email ?? 'new@example.com';
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: KID })
    .setSubject(o.sub ?? 'google-sub-1')
    .setIssuer(o.iss ?? 'https://accounts.google.com')
    .setAudience(o.aud ?? AUD)
    .setIssuedAt(o.iat ?? Math.floor(Date.now() / 1000))
    .setJti(crypto.randomUUID()) // like real Google tokens, every issue differs (each one signs in once, R-22)
    .setExpirationTime(o.exp ?? Math.floor(Date.now() / 1000) + 600)
    .sign(privateKey);
}

interface Session {
  access_token: string;
  token_type: string;
  expires_in: number;
  expires_at: number;
  refresh_token: string;
  user: { id: string; email: string | null };
  onboarded?: boolean;
}

const postAuth = (path: string, body: unknown, extra: { token?: string | false; env?: ReturnType<typeof makeEnv> } = {}) =>
  call(`/api/v1/auth/${path}`, { method: 'POST', json: body, token: extra.token ?? false, env: extra.env ?? makeEnv({ WRITE_LIMITER: undefined, AUTH_LIMITER: undefined }) });

async function signIn(opts: GoogleOpts = {}, extra: Record<string, unknown> = {}): Promise<Session> {
  stubGoogleKeys();
  const res = await postAuth('google', { id_token: await googleToken(opts), ...extra });
  expect(res.status).toBe(200);
  return await res.json<Session>();
}

const refresh = (token: string) => postAuth('refresh', { refresh_token: token });
const AGED = "UPDATE auth_sessions SET revoked_at = '2020-01-01T00:00:00.000Z' WHERE replaced_by IS NOT NULL";

describe('POST /auth/google', () => {
  it('creates the user, identity and session for a new account', async () => {
    const s = await signIn({ sub: 'g-new', email: 'new@example.com' });
    expect(s.token_type).toBe('bearer');
    expect(s.expires_in).toBe(900);
    expect(s.user.email).toBe('new@example.com');
    expect(s.onboarded).toBe(false);
    expect(Math.abs(s.expires_at - (Math.floor(Date.now() / 1000) + 900))).toBeLessThan(5);
    expect(s.refresh_token.length).toBeGreaterThanOrEqual(43);

    expect(await oneRow('users', 'id = ?', s.user.id)).toMatchObject({ email: 'new@example.com', username: null, currency: 'INR' });
    expect(await oneRow('auth_identities', "provider = 'google' AND subject = ?", 'g-new')).toMatchObject({
      user_id: s.user.id,
      email: 'new@example.com',
    });

    const claims = decodeJwt(s.access_token);
    expect(claims).toMatchObject({ sub: s.user.id, iss: 'dime-api', aud: 'authenticated' });
    expect(claims).not.toHaveProperty('email'); // R-23: the bearer token carries no PII
    expect(typeof claims['sid']).toBe('string');
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(900);
  });

  it('stores only the hash of the refresh token', async () => {
    const s = await signIn();
    const rows = await rowsOf<{ refresh_hash: string }>('auth_sessions');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.refresh_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]?.refresh_hash).not.toBe(s.refresh_token);
  });

  it('the access token works on authenticated routes', async () => {
    const s = await signIn({ email: 'me@example.com' });
    const res = await call('/api/v1/me', { token: s.access_token });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: s.user.id, email: 'me@example.com', username: null, avatar_url: null, currency: null, country: null, locale: null, timezone: null });
  });

  it('reuses the user on the next sign-in', async () => {
    const a = await signIn({ sub: 'g-again' });
    const b = await signIn({ sub: 'g-again' });
    expect(b.user.id).toBe(a.user.id);
    expect(await rowsOf('users')).toHaveLength(2); // seeded default user + this one
    expect(await rowsOf('auth_sessions')).toHaveLength(2);
  });

  it('R-01: a new Google sub with the email of an existing account gets its own account, never the old one', async () => {
    await seedUser('22222222-2222-2222-2222-222222222222', { email: 'Link@Example.com', username: 'linked' });
    const s = await signIn({ sub: 'g-link', email: 'link@example.com' });
    expect(s.user.id).not.toBe('22222222-2222-2222-2222-222222222222');
    expect(s.onboarded).toBe(false);
    expect(await rowsOf('users')).toHaveLength(3); // seeded default user, the existing account, the new one
    expect(await oneRow('auth_identities', "subject = 'g-link'")).toMatchObject({ user_id: s.user.id });
    // The existing account is untouched and has no identity attached.
    expect(await oneRow('users', 'id = ?', '22222222-2222-2222-2222-222222222222')).toMatchObject({ username: 'linked', email: 'Link@Example.com' });
    expect(await rowsOf('auth_identities', 'user_id = ?', '22222222-2222-2222-2222-222222222222')).toHaveLength(0);
    // The new session sees no profile of the old account.
    const me = await call('/api/v1/me', { token: s.access_token });
    expect(await me.json()).toMatchObject({ id: s.user.id, username: null });
  });

  it('a new sub with the email of the seeded default user is a new account too', async () => {
    await testDb().prepare('UPDATE users SET email = ? WHERE id = ?').bind('default@example.com', USER_ID).run();
    const s = await signIn({ sub: 'g-default', email: 'default@example.com' });
    expect(s.user.id).not.toBe(USER_ID);
  });

  it('onboarded is true once the account has a username', async () => {
    const first = await signIn({ sub: 'g-onb' });
    expect(first.onboarded).toBe(false);
    await testDb().prepare("UPDATE users SET username = 'amrith' WHERE id = ?").bind(first.user.id).run();
    expect((await signIn({ sub: 'g-onb' })).onboarded).toBe(true);
  });

  it('R-03: stores the terms/privacy versions and acceptance time when sent; the latest acceptance wins', async () => {
    const a = await signIn({ sub: 'g-terms' }, { terms_version: ' 2026-12-01 ', privacy_version: 'p1' });
    const row = await oneRow<{ terms_version: string; privacy_version: string; terms_accepted_at: string }>('users', 'id = ?', a.user.id);
    expect(row).toMatchObject({ terms_version: '2026-12-01', privacy_version: 'p1' });
    expect(Math.abs(Date.parse(row?.terms_accepted_at ?? '') - Date.now())).toBeLessThan(10_000);

    await testDb().prepare("UPDATE users SET terms_accepted_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").bind(a.user.id).run();
    await signIn({ sub: 'g-terms' }, { terms_version: '2027-01-01' });
    const again = await oneRow<{ terms_version: string; privacy_version: string; terms_accepted_at: string }>('users', 'id = ?', a.user.id);
    expect(again).toMatchObject({ terms_version: '2027-01-01', privacy_version: 'p1' }); // a version not sent is kept
    expect(again?.terms_accepted_at).not.toBe('2020-01-01T00:00:00.000Z');
  });

  it('a sign-in that sends no versions leaves the stored consent alone, and a new user has none', async () => {
    const a = await signIn({ sub: 'g-noterms' });
    expect(await oneRow('users', 'id = ?', a.user.id)).toMatchObject({ terms_version: null, privacy_version: null, terms_accepted_at: null });
    await signIn({ sub: 'g-noterms' }, { terms_version: 'v1' });
    const before = await oneRow<{ terms_accepted_at: string }>('users', 'id = ?', a.user.id);
    await signIn({ sub: 'g-noterms' });
    expect(await oneRow('users', 'id = ?', a.user.id)).toMatchObject({ terms_version: 'v1', terms_accepted_at: before?.terms_accepted_at });
  });

  it.each([
    ['empty', ''],
    ['too long', 'x'.repeat(33)],
    ['not a string', 5],
  ])('422 for a %s terms_version', async (_name, value) => {
    stubGoogleKeys();
    const res = await postAuth('google', { id_token: await googleToken(), terms_version: value });
    expect(res.status).toBe(422);
  });

  it('R-26: every sign-in pins the identity and user email to the one Google verified now', async () => {
    const a = await signIn({ sub: 'g-mail', email: 'old@example.com' });
    const b = await signIn({ sub: 'g-mail', email: 'renamed@example.com' });
    expect(b.user).toEqual({ id: a.user.id, email: 'renamed@example.com' });
    expect(await oneRow('auth_identities', "subject = 'g-mail'")).toMatchObject({ email: 'renamed@example.com' });
    expect(await oneRow('users', 'id = ?', a.user.id)).toMatchObject({ email: 'renamed@example.com' });
    const me = await call('/api/v1/me', { token: b.access_token });
    expect(await me.json()).toMatchObject({ email: 'renamed@example.com' });
  });

  it('accepts any configured client id', async () => {
    stubGoogleKeys();
    const env = makeEnv({ GOOGLE_WEB_CLIENT_ID: 'android-id, ios-id' });
    const ok = await postAuth('google', { id_token: await googleToken({ aud: 'ios-id' }) }, { env });
    expect(ok.status).toBe(200);
    const bad = await postAuth('google', { id_token: await googleToken({ aud: AUD }) }, { env });
    expect(bad.status).toBe(401);
  });

  const rejected: [string, () => Promise<string>][] = [
    ['wrong audience', () => googleToken({ aud: 'someone-else' })],
    ['wrong issuer', () => googleToken({ iss: 'https://evil.example.com' })],
    ['unverified email', () => googleToken({ email_verified: false })],
    ['missing email', () => googleToken({ email: null })],
    ['expired', () => googleToken({ exp: Math.floor(Date.now() / 1000) - 120 })],
    ['garbage', () => Promise.resolve('not-a-jwt')],
  ];
  it.each(rejected)('rejects %s with 401 and creates nothing', async (_name, make) => {
    stubGoogleKeys();
    const res = await postAuth('google', { id_token: await make() });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ detail: 'Invalid Google ID token.' });
    expect(await rowsOf('auth_sessions')).toHaveLength(0);
    expect(await rowsOf('auth_identities')).toHaveLength(0);
  });

  describe('replay protection (R-22: no nonce, so each token is fresh and single-use)', () => {
    it('a token signs in once; the same token again is refused with google_token_used', async () => {
      stubGoogleKeys();
      const token = await googleToken({ sub: 'g-replay' });
      expect((await postAuth('google', { id_token: token })).status).toBe(200);
      const again = await postAuth('google', { id_token: token });
      expect(again.status).toBe(401);
      expect(await again.json()).toEqual({ detail: 'Invalid Google ID token.', code: 'google_token_used' });
      expect(await rowsOf('auth_sessions')).toHaveLength(1);
      // A new token from Google signs in normally.
      expect((await postAuth('google', { id_token: await googleToken({ sub: 'g-replay' }) })).status).toBe(200);
    });

    it('two requests racing with one token: exactly one wins', async () => {
      stubGoogleKeys();
      const token = await googleToken({ sub: 'g-race' });
      const statuses = (await Promise.all([postAuth('google', { id_token: token }), postAuth('google', { id_token: token })])).map((r) => r.status);
      expect(statuses.sort()).toEqual([200, 401]);
    });

    it('a token issued more than 5 minutes ago is refused with google_token_stale and creates nothing', async () => {
      stubGoogleKeys();
      const now = Math.floor(Date.now() / 1000);
      const res = await postAuth('google', { id_token: await googleToken({ iat: now - 6 * 60 - 61, exp: now + 600 }) });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ detail: 'Invalid Google ID token.', code: 'google_token_stale' });
      expect(await rowsOf('auth_identities')).toHaveLength(0);
      expect(await rowsOf('used_google_tokens')).toHaveLength(0);
    });

    it('a token a few minutes old (within the limit) is accepted', async () => {
      stubGoogleKeys();
      const now = Math.floor(Date.now() / 1000);
      expect((await postAuth('google', { id_token: await googleToken({ iat: now - 4 * 60 }) })).status).toBe(200);
    });

    it('a rejected (invalid) token is not recorded as used', async () => {
      stubGoogleKeys();
      await postAuth('google', { id_token: await googleToken({ aud: 'someone-else' }) });
      expect(await rowsOf('used_google_tokens')).toHaveLength(0);
    });
  });

  it('accepts the bare accounts.google.com issuer', async () => {
    stubGoogleKeys();
    const res = await postAuth('google', { id_token: await googleToken({ iss: 'accounts.google.com' }) });
    expect(res.status).toBe(200);
  });

  it('422 for a missing id_token', async () => {
    expect((await postAuth('google', {})).status).toBe(422);
  });

  it('503 when the JWT secret or the client id is not configured', async () => {
    stubGoogleKeys();
    const body = { id_token: await googleToken() };
    expect((await postAuth('google', body, { env: makeEnv({ AUTH_JWT_SECRET: '' }) })).status).toBe(503);
    expect((await postAuth('google', body, { env: makeEnv({ GOOGLE_WEB_CLIENT_ID: '' }) })).status).toBe(503);
  });
});

describe('POST /auth/refresh', () => {
  it('rotates: new tokens, old refresh token dead, same family', async () => {
    const a = await signIn();
    const res = await refresh(a.refresh_token);
    expect(res.status).toBe(200);
    const b = await res.json<Session>();
    expect(b.refresh_token).not.toBe(a.refresh_token);
    expect(b.user).toEqual(a.user);
    const sidA = decodeJwt(a.access_token)['sid'];
    const sidB = decodeJwt(b.access_token)['sid'];
    expect(sidB).not.toBe(sidA);

    const sessions = await rowsOf<{ id: string; family_id: string; revoked_at: string | null; replaced_by: string | null }>('auth_sessions');
    expect(new Set(sessions.map((r) => r.family_id)).size).toBe(1);
    const old = sessions.find((r) => r.id === sidA);
    expect(old?.revoked_at).not.toBeNull();
    expect(old?.replaced_by).toBe(sidB);

    expect((await refresh(b.refresh_token)).status).toBe(200); // the chain continues
  });

  it('unknown token: 401', async () => {
    const res = await refresh('does-not-exist');
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ detail: 'Invalid refresh token.' });
  });

  it('expired refresh token: 401', async () => {
    const a = await signIn();
    await testDb().prepare("UPDATE auth_sessions SET expires_at = '2020-01-01T00:00:00.000Z'").run();
    expect((await refresh(a.refresh_token)).status).toBe(401);
  });

  it('two concurrent refreshes of one token: both succeed (the second is a grace replay) in one family', async () => {
    const a = await signIn();
    const [r1, r2] = await Promise.all([refresh(a.refresh_token), refresh(a.refresh_token)]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const [s1, s2] = [await r1.json<Session>(), await r2.json<Session>()];
    expect(s1.refresh_token).not.toBe(s2.refresh_token);
    const live = await rowsOf<{ family_id: string }>('auth_sessions', 'revoked_at IS NULL');
    expect(live).toHaveLength(2);
    expect(new Set((await rowsOf<{ family_id: string }>('auth_sessions')).map((r) => r.family_id)).size).toBe(1);
    // Both chains keep working.
    expect((await refresh(s1.refresh_token)).status).toBe(200);
    expect((await refresh(s2.refresh_token)).status).toBe(200);
  });

  it('replaying a just-rotated token (lost response / double-fire) mints a fresh session in the same family', async () => {
    const a = await signIn();
    const b = await (await refresh(a.refresh_token)).json<Session>();
    const replay = await refresh(a.refresh_token);
    expect(replay.status).toBe(200);
    const c = await replay.json<Session>();
    expect(c.refresh_token).not.toBe(b.refresh_token);
    expect(c.user).toEqual(a.user);
    expect(new Set((await rowsOf<{ family_id: string }>('auth_sessions')).map((r) => r.family_id)).size).toBe(1);
    expect((await refresh(b.refresh_token)).status).toBe(200);
    expect((await refresh(c.refresh_token)).status).toBe(200);
  });

  it('a grace replay after the family was signed out is 401', async () => {
    const a = await signIn();
    const b = await (await refresh(a.refresh_token)).json<Session>();
    await postAuth('sign-out', { scope: 'global' }, { token: b.access_token });
    expect((await refresh(a.refresh_token)).status).toBe(401);
    expect(await rowsOf('auth_sessions', 'revoked_at IS NULL')).toHaveLength(0);
  });

  it('reuse detection: replaying an old rotated token revokes the whole family', async () => {
    const a = await signIn();
    const b = await (await refresh(a.refresh_token)).json<Session>();
    const c = await (await refresh(b.refresh_token)).json<Session>();
    await testDb().prepare(AGED).run(); // age the rotations beyond the grace window
    expect((await refresh(a.refresh_token)).status).toBe(401);
    expect(await rowsOf('auth_sessions', 'revoked_at IS NULL')).toHaveLength(0);
    expect((await refresh(c.refresh_token)).status).toBe(401);
  });

  it('reuse detection does not touch other families', async () => {
    const a = await signIn({ sub: 'g-a' });
    const other = await signIn({ sub: 'g-b' });
    await refresh(a.refresh_token);
    await testDb().prepare(AGED).run();
    await refresh(a.refresh_token);
    expect((await refresh(other.refresh_token)).status).toBe(200);
  });
});

describe('refresh family lifetime (R-24)', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const ageFamily = (days: number) =>
    testDb()
      .prepare('UPDATE auth_sessions SET family_started_at = ?')
      .bind(new Date(Date.now() - days * DAY).toISOString())
      .run();

  it('a new session records the family start, and rotation carries it forward', async () => {
    const a = await signIn();
    const [first] = await rowsOf<{ family_started_at: string | null }>('auth_sessions');
    expect(Math.abs(Date.parse(first?.family_started_at ?? '') - Date.now())).toBeLessThan(10_000);
    await ageFamily(10);
    const stamp = (await oneRow<{ family_started_at: string }>('auth_sessions', '1 = 1'))?.family_started_at;
    await refresh(a.refresh_token);
    const rows = await rowsOf<{ family_started_at: string }>('auth_sessions');
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.family_started_at)).toEqual([stamp, stamp]);
  });

  it('a family younger than 180 days still rotates, with an expiry that never passes day 180', async () => {
    const a = await signIn();
    await ageFamily(150);
    const res = await refresh(a.refresh_token);
    expect(res.status).toBe(200);
    const live = await oneRow<{ expires_at: string; family_started_at: string }>('auth_sessions', 'revoked_at IS NULL');
    const cap = Date.parse(live?.family_started_at ?? '') + 180 * DAY;
    expect(Date.parse(live?.expires_at ?? '')).toBeLessThanOrEqual(cap);
    expect(Date.parse(live?.expires_at ?? '')).toBeGreaterThan(Date.now() + 25 * DAY);
  });

  it('a family older than 180 days cannot be rotated: 401 like an expired token, and the family is revoked', async () => {
    const a = await signIn();
    await ageFamily(181);
    const res = await refresh(a.refresh_token);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ detail: 'Invalid refresh token.' });
    expect(await rowsOf('auth_sessions', 'revoked_at IS NULL')).toHaveLength(0);
  });

  it('a rotated-away token of an over-age family is rejected too (grace replay does not extend a family)', async () => {
    const a = await signIn();
    await refresh(a.refresh_token);
    await ageFamily(181);
    expect((await refresh(a.refresh_token)).status).toBe(401);
  });

  it('rows from before migration 0021 (no family_started_at) fall back to their own created_at', async () => {
    const young = await signIn({ sub: 'g-legacy-young' });
    await testDb().prepare('UPDATE auth_sessions SET family_started_at = NULL').run();
    expect((await refresh(young.refresh_token)).status).toBe(200);

    const old = await signIn({ sub: 'g-legacy-old' });
    await testDb()
      .prepare('UPDATE auth_sessions SET family_started_at = NULL, created_at = ? WHERE revoked_at IS NULL AND user_id = ?')
      .bind(new Date(Date.now() - 200 * DAY).toISOString(), old.user.id)
      .run();
    expect((await refresh(old.refresh_token)).status).toBe(401);
  });
});

describe('auth rate limit (R-21)', () => {
  const withLimiter = (success: boolean, keys: string[]) => {
    const env = makeEnv({ WRITE_LIMITER: undefined });
    (env as unknown as Record<string, unknown>).AUTH_LIMITER = {
      limit: ({ key }: { key: string }) => {
        keys.push(key);
        return Promise.resolve({ success });
      },
    };
    return env;
  };

  it('sign-in is limited by client IP on AUTH_LIMITER, answering 429 with the usual shape', async () => {
    stubGoogleKeys();
    const keys: string[] = [];
    const res = await call('/api/v1/auth/google', {
      method: 'POST',
      json: { id_token: await googleToken() },
      token: false,
      headers: { 'CF-Connecting-IP': '203.0.113.7' },
      env: withLimiter(false, keys),
    });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ detail: 'Too many requests' });
    expect(keys).toEqual(['203.0.113.7']);
    expect(await rowsOf('auth_sessions')).toHaveLength(0);
  });

  it('refresh is limited per refresh token (hashed), not per IP', async () => {
    const a = await signIn({ sub: 'g-rl-a' });
    const b = await signIn({ sub: 'g-rl-b' });
    const keys: string[] = [];
    const env = withLimiter(true, keys);
    expect((await postAuth('refresh', { refresh_token: a.refresh_token }, { env })).status).toBe(200);
    expect((await postAuth('refresh', { refresh_token: b.refresh_token }, { env })).status).toBe(200);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(/^refresh:[0-9a-f]{32}$/);
    expect(keys[1]).not.toBe(keys[0]);
    expect(keys.join()).not.toContain(a.refresh_token);
  });

  it('a denied refresh answers 429 and does not rotate', async () => {
    const a = await signIn({ sub: 'g-rl-c' });
    const res = await postAuth('refresh', { refresh_token: a.refresh_token }, { env: withLimiter(false, []) });
    expect(res.status).toBe(429);
    expect(await rowsOf('auth_sessions', 'revoked_at IS NOT NULL')).toHaveLength(0);
  });

  it('WRITE_LIMITER no longer applies to sign-in or refresh', async () => {
    stubGoogleKeys();
    const env = makeEnv({ AUTH_LIMITER: undefined });
    (env as unknown as Record<string, unknown>).WRITE_LIMITER = { limit: () => Promise.resolve({ success: false }) };
    const res = await postAuth('google', { id_token: await googleToken() }, { env });
    expect(res.status).toBe(200);
    const session = await res.json<Session>();
    expect((await postAuth('refresh', { refresh_token: session.refresh_token }, { env })).status).toBe(200);
  });
});

describe('POST /auth/sign-out', () => {
  it('401 with neither a refresh token nor a valid access token', async () => {
    expect((await postAuth('sign-out', {})).status).toBe(401);
    expect((await postAuth('sign-out', {}, { token: 'not-a-jwt' })).status).toBe(401);
  });

  it('local with a refresh token revokes only that session', async () => {
    const a = await signIn({ sub: 'g-x' });
    const b = await signIn({ sub: 'g-x' }); // second device, same user
    const res = await postAuth('sign-out', { scope: 'local', refresh_token: a.refresh_token }, { token: a.access_token });
    expect(res.status).toBe(204);
    expect((await refresh(a.refresh_token)).status).toBe(401);
    expect((await refresh(b.refresh_token)).status).toBe(200);
  });

  it('local without a refresh token revokes the session of the access token', async () => {
    const a = await signIn({ sub: 'g-y' });
    const b = await signIn({ sub: 'g-y' });
    expect((await postAuth('sign-out', {}, { token: a.access_token })).status).toBe(204);
    expect((await refresh(a.refresh_token)).status).toBe(401);
    expect((await refresh(b.refresh_token)).status).toBe(200);
  });

  it('global revokes every session of the caller and nobody else', async () => {
    const a = await signIn({ sub: 'g-z' });
    const b = await signIn({ sub: 'g-z' });
    const other = await signIn({ sub: 'g-other', email: 'o@example.com' });
    expect((await postAuth('sign-out', { scope: 'global' }, { token: a.access_token })).status).toBe(204);
    expect((await refresh(a.refresh_token)).status).toBe(401);
    expect((await refresh(b.refresh_token)).status).toBe(401);
    expect((await refresh(other.refresh_token)).status).toBe(200);
  });

  it('R-02: works with no access token at all, authorised by the refresh token; the whole family is revoked', async () => {
    const a = await signIn({ sub: 'g-nobearer' });
    const b = await (await refresh(a.refresh_token)).json<Session>(); // rotated: the family has a revoked row and a live one
    const other = await signIn({ sub: 'g-nobearer' }); // another device, another family
    const res = await postAuth('sign-out', { refresh_token: b.refresh_token });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect((await refresh(b.refresh_token)).status).toBe(401);
    expect(await rowsOf('auth_sessions', 'revoked_at IS NULL')).toHaveLength(1); // only the other device's session is left
    expect((await refresh(other.refresh_token)).status).toBe(200);
  });

  it('R-02: works with an expired access token too', async () => {
    const a = await signIn({ sub: 'g-expired' });
    const expired = await signToken({ sub: a.user.id, expiresIn: Math.floor(Date.now() / 1000) - 120 });
    const res = await postAuth('sign-out', { refresh_token: a.refresh_token }, { token: expired });
    expect(res.status).toBe(204);
    expect((await refresh(a.refresh_token)).status).toBe(401);
  });

  it('R-02: deletes the given expo push token of that user in the same call, and only theirs', async () => {
    const a = await signIn({ sub: 'g-push' });
    const other = await signIn({ sub: 'g-push-other', email: 'po@example.com' });
    await seedPushToken('ExponentPushToken[mine-device]', a.user.id);
    await seedPushToken('ExponentPushToken[mine-tablet]', a.user.id);
    await seedPushToken('ExponentPushToken[theirs-1234]', other.user.id);
    const res = await postAuth('sign-out', { refresh_token: a.refresh_token, expo_push_token: 'ExponentPushToken[mine-device]' });
    expect(res.status).toBe(204);
    expect((await rowsOf<{ expo_push_token: string }>('user_push_tokens')).map((r) => r.expo_push_token).sort()).toEqual([
      'ExponentPushToken[mine-tablet]',
      'ExponentPushToken[theirs-1234]',
    ]);
    // Naming somebody else's push token does not delete it.
    await postAuth('sign-out', { refresh_token: a.refresh_token, expo_push_token: 'ExponentPushToken[theirs-1234]' });
    expect(await rowsOf('user_push_tokens', "expo_push_token = 'ExponentPushToken[theirs-1234]'")).toHaveLength(1);
  });

  it('R-02: an unknown, used or expired refresh token is still 204 (idempotent)', async () => {
    const a = await signIn({ sub: 'g-idem' });
    expect((await postAuth('sign-out', { refresh_token: 'does-not-exist' })).status).toBe(204);
    expect((await postAuth('sign-out', { refresh_token: a.refresh_token })).status).toBe(204);
    expect((await postAuth('sign-out', { refresh_token: a.refresh_token })).status).toBe(204);
    await testDb().prepare("UPDATE auth_sessions SET expires_at = '2020-01-01T00:00:00.000Z'").run();
    expect((await postAuth('sign-out', { refresh_token: a.refresh_token })).status).toBe(204);
  });

  it('an unknown refresh token with a valid access token still removes that user\'s push token', async () => {
    const a = await signIn({ sub: 'g-fallback' });
    await seedPushToken('ExponentPushToken[fallback-1]', a.user.id);
    const res = await postAuth('sign-out', { refresh_token: 'unknown', expo_push_token: 'ExponentPushToken[fallback-1]' }, { token: a.access_token });
    expect(res.status).toBe(204);
    expect(await rowsOf('user_push_tokens')).toHaveLength(0);
  });

  it('a dead (rotated-away) refresh token cannot sign the user out everywhere or remove their push token', async () => {
    const a = await signIn({ sub: 'g-stale' });
    const b = await (await refresh(a.refresh_token)).json<Session>(); // a.refresh_token is now revoked
    const otherDevice = await signIn({ sub: 'g-stale' });
    await seedPushToken('ExponentPushToken[stale-1]', a.user.id);
    const res = await postAuth('sign-out', { scope: 'global', refresh_token: a.refresh_token, expo_push_token: 'ExponentPushToken[stale-1]' });
    expect(res.status).toBe(204);
    expect((await refresh(otherDevice.refresh_token)).status).toBe(200); // other devices untouched
    expect(await rowsOf('user_push_tokens')).toHaveLength(1);
    expect((await refresh(b.refresh_token)).status).toBe(401); // its own family is still ended
  });

  it('global with a refresh token revokes every session of that user and nobody else', async () => {
    const a = await signIn({ sub: 'g-glob' });
    const b = await signIn({ sub: 'g-glob' });
    const other = await signIn({ sub: 'g-glob-other', email: 'x@example.com' });
    expect((await postAuth('sign-out', { scope: 'global', refresh_token: a.refresh_token })).status).toBe(204);
    expect((await refresh(b.refresh_token)).status).toBe(401);
    expect((await refresh(other.refresh_token)).status).toBe(200);
  });

  it('422 for an unknown scope', async () => {
    const a = await signIn();
    expect((await postAuth('sign-out', { scope: 'everything' }, { token: a.access_token })).status).toBe(422);
  });

  it('access tokens are stateless: still valid after sign-out until they expire', async () => {
    const a = await signIn();
    await postAuth('sign-out', { scope: 'global' }, { token: a.access_token });
    expect((await call('/api/v1/me', { token: a.access_token })).status).toBe(200);
  });
});
