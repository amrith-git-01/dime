import { batch, first, nowIso, run, stmt } from '../../core/db';
import type { Db } from '../../core/db';
import type { SessionRow } from './schemas';

export interface NewSession {
  id: string;
  userId: string;
  refreshHash: string;
  familyId: string;
  /** ISO time the family's first session was issued; every session of a family carries the same value (R-24). */
  familyStartedAt: string;
  expiresAt: string;
}

export async function findIdentityUser(db: Db, provider: string, subject: string): Promise<string | null> {
  const row = await first<{ user_id: string }>(
    db,
    'SELECT user_id FROM auth_identities WHERE provider = ? AND subject = ?',
    [provider, subject],
  );
  return row?.user_id ?? null;
}

/** New account + identity in one transaction. A lost race on the identity rolls the user back too. */
export async function createUserWithIdentity(
  db: Db,
  input: { userId: string; provider: string; subject: string; email: string },
): Promise<void> {
  const now = nowIso();
  await batch(db, [
    stmt(db, 'INSERT INTO users (id, email, created_at, updated_at) VALUES (?, ?, ?, ?)', [input.userId, input.email, now, now]),
    stmt(db, 'INSERT INTO auth_identities (provider, subject, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)', [
      input.provider,
      input.subject,
      input.userId,
      input.email,
      now,
    ]),
  ]);
}

/**
 * Every Google sign-in: pin the identity's and the user's email to the one Google just verified (R-26), and record the
 * terms/privacy versions when the app sent them (the latest acceptance wins; a version that was not sent is kept).
 * Returns whether the account has finished profile setup (`username` set).
 */
export async function recordSignIn(
  db: Db,
  input: { userId: string; provider: string; subject: string; email: string; termsVersion?: string | undefined; privacyVersion?: string | undefined },
): Promise<{ onboarded: boolean }> {
  const now = nowIso();
  const consent = input.termsVersion !== undefined || input.privacyVersion !== undefined;
  const [, users] = await batch<{ username: string | null }>(db, [
    stmt(db, 'UPDATE auth_identities SET email = ? WHERE provider = ? AND subject = ? AND email IS NOT ?', [
      input.email,
      input.provider,
      input.subject,
      input.email,
    ]),
    stmt(
      db,
      `UPDATE users SET email = ?, updated_at = ?,
         terms_version = COALESCE(?, terms_version),
         privacy_version = COALESCE(?, privacy_version),
         terms_accepted_at = CASE WHEN ? = 1 THEN ? ELSE terms_accepted_at END
       WHERE id = ? RETURNING username`,
      [input.email, now, input.termsVersion ?? null, input.privacyVersion ?? null, consent ? 1 : 0, now, input.userId],
    ),
  ]);
  return { onboarded: users?.[0]?.username != null };
}

export async function userEmail(db: Db, userId: string): Promise<string | null> {
  const row = await first<{ email: string | null }>(db, 'SELECT email FROM users WHERE id = ?', [userId]);
  return row?.email ?? null;
}

export async function insertSession(db: Db, s: NewSession): Promise<void> {
  await run(
    db,
    'INSERT INTO auth_sessions (id, user_id, refresh_hash, family_id, family_started_at, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [s.id, s.userId, s.refreshHash, s.familyId, s.familyStartedAt, nowIso(), s.expiresAt],
  );
}

export async function findByRefreshHash(db: Db, hash: string): Promise<SessionRow | null> {
  return first<SessionRow>(
    db,
    'SELECT id, user_id, family_id, created_at, family_started_at, expires_at, revoked_at, replaced_by FROM auth_sessions WHERE refresh_hash = ?',
    [hash],
  );
}

/**
 * Rotate in one transaction. The UPDATE is the compare-and-set (only a still-live session is revoked);
 * the INSERT runs only if that update won (`replaced_by` is our new id), so two concurrent refreshes of
 * one token can never both mint a session. True = we won.
 */
export async function rotate(db: Db, oldId: string, next: NewSession): Promise<boolean> {
  const now = nowIso();
  const [won] = await batch<{ id: string }>(db, [
    stmt(db, 'UPDATE auth_sessions SET revoked_at = ?, replaced_by = ? WHERE id = ? AND revoked_at IS NULL RETURNING id', [
      now,
      next.id,
      oldId,
    ]),
    stmt(
      db,
      `INSERT INTO auth_sessions (id, user_id, refresh_hash, family_id, family_started_at, created_at, expires_at)
       SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM auth_sessions WHERE id = ? AND replaced_by = ?)`,
      [next.id, next.userId, next.refreshHash, next.familyId, next.familyStartedAt, now, next.expiresAt, oldId, next.id],
    ),
  ]);
  return (won?.length ?? 0) > 0;
}

/** Extra session for a grace replay of a just-rotated token; only inserted while the family still has a live session. True = inserted. */
export async function insertGraceChild(db: Db, s: NewSession): Promise<boolean> {
  const row = await first<{ id: string }>(
    db,
    `INSERT INTO auth_sessions (id, user_id, refresh_hash, family_id, family_started_at, created_at, expires_at)
     SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM auth_sessions WHERE family_id = ? AND revoked_at IS NULL)
     RETURNING id`,
    [s.id, s.userId, s.refreshHash, s.familyId, s.familyStartedAt, nowIso(), s.expiresAt, s.familyId],
  );
  return row !== null;
}

export async function revokeFamily(db: Db, familyId: string): Promise<void> {
  await run(db, 'UPDATE auth_sessions SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL', [nowIso(), familyId]);
}

/** Revoke one session of this user, by id or by refresh-token hash. */
export async function revokeSession(db: Db, userId: string, by: { id: string } | { refreshHash: string }): Promise<void> {
  const [col, value] = 'id' in by ? (['id', by.id] as const) : (['refresh_hash', by.refreshHash] as const);
  await run(db, `UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND ${col} = ? AND revoked_at IS NULL`, [
    nowIso(),
    userId,
    value,
  ]);
}

export async function revokeAllForUser(db: Db, userId: string): Promise<void> {
  await run(db, 'UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [nowIso(), userId]);
}

/** Record a Google ID token as used (R-22). False when it was already used: the insert is the compare-and-set. */
export async function claimGoogleToken(db: Db, tokenHash: string, expiresAt: string): Promise<boolean> {
  const row = await first<{ token_hash: string }>(
    db,
    'INSERT INTO used_google_tokens (token_hash, expires_at) VALUES (?, ?) ON CONFLICT (token_hash) DO NOTHING RETURNING token_hash',
    [tokenHash, expiresAt],
  );
  return row !== null;
}
