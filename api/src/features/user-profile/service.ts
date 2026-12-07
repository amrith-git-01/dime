import type { AuthUser } from '../../core/auth';
import type { Db } from '../../core/db';
import { ValidationError } from '../../core/errors';
import type { EmailService } from '../email/service';
import * as repo from './repository';
import { USERNAME_CHARS } from './schemas';
import type { MeResponse, ProfileUpdateBody, UserRow } from './schemas';

/** Schedules work that must not delay the response (`ctx.waitUntil`). */
export type Background = (task: Promise<unknown>, name: string) => void;

function rowToMe(user: Pick<AuthUser, 'id'>, row: UserRow | null): MeResponse {
  // Sign-in creates the row with column defaults (currency 'INR'); until a username is set the account is
  // not onboarded and answers exactly like the old "no row" case. The email is the stored (Google-verified) one:
  // the access token carries none.
  const profile = row?.username == null ? null : row;
  return {
    id: user.id,
    email: row?.email ?? null,
    username: typeof profile?.username === 'string' ? profile.username : null,
    avatar_url: typeof profile?.avatar_url === 'string' ? profile.avatar_url : null,
    currency: typeof profile?.currency === 'string' ? profile.currency : null,
  };
}

/** Read the profile. A pure read: the email is kept current at sign-in and the welcome email is sent by `updateProfile`. */
export async function getMe(db: Db, user: AuthUser): Promise<MeResponse> {
  return rowToMe(user, await repo.fetchById(db, user.id));
}

/**
 * Whether `url` is one of this user's own avatars on this Worker (R-19): the Worker's origin, path
 * `/media/avatars/<userId>/...`, no credentials. A query string (`?v=<ms>`) is how uploads are cache-busted.
 */
export function isOwnAvatarUrl(url: string, publicBaseUrl: string, userId: string): boolean {
  let parsed: URL;
  let base: URL;
  try {
    parsed = new URL(url);
    base = new URL(publicBaseUrl);
  } catch {
    return false;
  }
  if (parsed.origin !== base.origin || parsed.username !== '' || parsed.password !== '') return false;
  const prefix = `/media/avatars/${encodeURIComponent(userId)}/`;
  return parsed.pathname.startsWith(prefix) && parsed.pathname.length > prefix.length;
}

/**
 * Save the profile (first time = finishing setup). The welcome email goes out, once, the first time this takes the
 * account from "not onboarded" (no username) to onboarded, never earlier (R-03: nothing is sent to Brevo before the
 * user has finished setup). `email_sends` still guarantees it is sent once even if two requests race.
 */
export async function updateProfile(
  db: Db,
  user: AuthUser,
  body: ProfileUpdateBody,
  deps: { email: EmailService; background: Background; publicBaseUrl: string },
): Promise<MeResponse> {
  const avatar = body.avatar_url?.trim();
  const username = body.username.trim();
  const before = await repo.fetchById(db, user.id);
  // Only new values are checked, so a stored avatar or name from before these rules never blocks an unrelated edit.
  if (avatar && avatar !== before?.avatar_url && !isOwnAvatarUrl(avatar, deps.publicBaseUrl, user.id)) {
    throw new ValidationError('avatar_url must be an avatar uploaded by this account.');
  }
  if (username !== before?.username && !USERNAME_CHARS.test(username)) {
    throw new ValidationError('Username can only contain letters, numbers and underscores.');
  }
  const row = await repo.upsertProfile(db, {
    userId: user.id,
    username,
    currency: body.currency.trim(),
    avatarUrl: avatar ? avatar : null,
  });

  const email = row.email?.trim();
  if (email && before?.username == null) {
    deps.background(deps.email.sendWelcomeIfNeeded({ userId: user.id, email, username: row.username }), 'welcome-email');
  }
  return rowToMe(user, row);
}
