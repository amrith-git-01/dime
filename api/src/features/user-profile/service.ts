import type { AuthUser } from '../../core/auth';
import type { Db } from '../../core/db';
import { ValidationError } from '../../core/errors';
import { isCountryCode, isCurrencyCode } from '../../core/iso';
import type { EmailService } from '../email/service';
import { replanForNewTimezone } from '../user-settings/service';
import * as repo from './repository';
import { LOCALE_MAX_LENGTH, NAME_BLANK_CHARS, NAME_FORBIDDEN_CHARS, NAME_MAX_CODE_POINTS } from './schemas';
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
    country: typeof profile?.country === 'string' ? profile.country : null,
    locale: typeof profile?.locale === 'string' ? profile.locale : null,
    timezone: typeof profile?.timezone === 'string' ? profile.timezone : null,
  };
}

/** Whether the runtime accepts this IANA zone (the same check the reminders use). */
function isValidTimezone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The canonical BCP 47 form of a locale tag, or null when it is not one single valid tag. */
function canonicalLocale(tag: string): string | null {
  try {
    const canonical = Intl.getCanonicalLocales(tag);
    const only = canonical.length === 1 ? canonical[0] : undefined;
    return only !== undefined && only.length <= LOCALE_MAX_LENGTH ? only : null;
  } catch {
    return null;
  }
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
  const currency = body.currency?.trim() || null;
  const country = body.country?.trim() || null;
  const timezone = body.timezone?.trim() || null;
  const before = await repo.fetchById(db, user.id);
  // Only new values are checked, so a stored avatar, name or region from before these rules never blocks an unrelated edit.
  if (avatar && avatar !== before?.avatar_url && !isOwnAvatarUrl(avatar, deps.publicBaseUrl, user.id)) {
    throw new ValidationError('avatar_url must be an avatar uploaded by this account.');
  }
  if (username !== before?.username) {
    const length = Array.from(username).length;
    if (length < 1 || length > NAME_MAX_CODE_POINTS) {
      throw new ValidationError(`Name must be 1 to ${NAME_MAX_CODE_POINTS} characters.`);
    }
    if (NAME_FORBIDDEN_CHARS.test(username)) {
      throw new ValidationError('Name cannot contain control characters, line breaks or invisible formatting characters.');
    }
    if (username.replace(NAME_BLANK_CHARS, '') === '') {
      throw new ValidationError(`Name must be 1 to ${NAME_MAX_CODE_POINTS} characters.`);
    }
  }
  if (currency !== null && currency !== before?.currency) {
    // The currency is chosen once, during setup (no username yet) and never changes after that; resending the stored one is fine.
    if (before?.username != null) throw new ValidationError("Currency can't be changed after setup.");
    if (!isCurrencyCode(currency)) throw new ValidationError('currency must be an ISO 4217 currency code, e.g. INR.');
  }
  if (country !== null && country !== before?.country && !isCountryCode(country)) {
    throw new ValidationError('country must be an ISO 3166-1 alpha-2 country code, e.g. IN.');
  }
  const rawLocale = body.locale?.trim() || null;
  let locale: string | null = null;
  if (rawLocale !== null && rawLocale !== before?.locale) {
    locale = canonicalLocale(rawLocale);
    if (locale === null) {
      throw new ValidationError('locale must be a valid BCP 47 language tag, e.g. en-IN.');
    }
  }
  if (timezone !== null && timezone !== before?.timezone && !isValidTimezone(timezone)) {
    throw new ValidationError('timezone must be a valid IANA time zone, e.g. Asia/Kolkata.');
  }
  const stored = await repo.upsertProfile(db, {
    userId: user.id,
    username,
    currency,
    avatarUrl: avatar ? avatar : null,
    country,
    locale,
    timezone,
  });
  const row: UserRow = { ...stored, timezone: timezone ?? before?.timezone ?? null };
  if (timezone !== null && before?.timezone && timezone !== before.timezone) {
    // Reminders fire in the user's own clock: re-plan them in the new zone, after the response.
    deps.background(replanForNewTimezone(db, user.id), 'replan-reminders');
  }

  const email = row.email?.trim();
  if (email && before?.username == null) {
    deps.background(deps.email.sendWelcomeIfNeeded({ userId: user.id, email, username: row.username }), 'welcome-email');
  }
  return rowToMe(user, row);
}
