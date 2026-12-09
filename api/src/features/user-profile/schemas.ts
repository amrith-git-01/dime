import * as z from 'zod';

/** `GET /me` and `PUT /me/profile` response. Unset fields are `null` (Pydantic dumped them). */
export interface MeResponse {
  id: string;
  email: string | null;
  /** The display name (the column and field keep their old name). */
  username: string | null;
  avatar_url: string | null;
  currency: string | null;
  /** ISO 3166-1 alpha-2. */
  country: string | null;
  /** BCP 47, canonical form. */
  locale: string | null;
  /** IANA zone, stored in `user_settings.timezone`. */
  timezone: string | null;
}

/**
 * The display name: 1 to 40 characters (code points, any script, spaces allowed), no control characters, line breaks or invisible
 * format characters (bidi overrides, zero-width spaces), except the zero-width joiner that emoji sequences use, and not blank.
 */
export const NAME_MAX_CODE_POINTS = 40;
export const NAME_FORBIDDEN_CHARS = /[\p{Cc}\p{Zl}\p{Zp}]|(?!\u200D)\p{Cf}/u;
/** What does not count as a visible character: a name with nothing else is blank. */
export const NAME_BLANK_CHARS = /[\p{Cf}\s]/gu;

export const LOCALE_MAX_LENGTH = 35;

/**
 * The schema only bounds each field (a coarse length, so a megabyte string never reaches the checks) and keeps the empty name on the
 * FastAPI `string_too_short` shape the app already handles. The real rules (code points, characters, ISO lists, zone and locale
 * validity) run in the service, and only for a value that differs from the stored one, so an older stored value never blocks an
 * unrelated edit.
 */
export const profileUpdateBodySchema = z.object({
  username: z.string().trim().min(1).max(NAME_MAX_CODE_POINTS * 4),
  /** Absent/null keeps the stored one. Set once, during setup; afterwards only the stored value is accepted (checked in the service). */
  currency: z.string().min(1).max(10).nullish(),
  /** Null/absent keeps the stored one; otherwise it must be this user's own `/media/avatars/<userId>/` URL (checked in the service). */
  avatar_url: z.string().max(2048).nullish(),
  /** Null/absent keeps the stored one. */
  country: z.string().min(2).max(2).nullish(),
  locale: z.string().min(1).max(LOCALE_MAX_LENGTH).nullish(),
  timezone: z.string().min(1).max(80).nullish(),
});

export type ProfileUpdateBody = z.infer<typeof profileUpdateBodySchema>;

/** `public.users` columns this feature reads, plus the zone from `user_settings`. */
export interface UserRow {
  id: string;
  username: string | null;
  avatar_url: string | null;
  currency: string | null;
  email: string | null;
  country: string | null;
  locale: string | null;
  timezone: string | null;
}

/** The columns written by the upsert's `RETURNING` (everything but the zone, which lives in another table). */
export const USER_COLUMNS = 'id,username,avatar_url,currency,email,country,locale';

/** The same columns plus the zone, for reads. */
export const USER_SELECT = `${USER_COLUMNS}, (SELECT timezone FROM user_settings WHERE user_id = users.id) AS timezone`;
