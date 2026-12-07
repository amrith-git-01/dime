import * as z from 'zod';

/** `GET /me` and `PUT /me/profile` response. Unset fields are `null` (Pydantic dumped them). */
export interface MeResponse {
  id: string;
  email: string | null;
  username: string | null;
  avatar_url: string | null;
  currency: string | null;
}

/**
 * Letters, digits and underscore only, 3 to 20 characters, i.e. `^[a-zA-Z0-9_]{3,20}$` (R-19: no spaces, emoji or control
 * characters in a name other people may see). Length and charset are separate checks so a too-short name keeps reporting
 * `string_too_short`, the shape the app already handles. The charset is checked in the service, and only for a new name,
 * so an older stored name never blocks an unrelated edit.
 */
export const USERNAME_CHARS = /^[a-zA-Z0-9_]+$/;

export const profileUpdateBodySchema = z.object({
  username: z.string().trim().min(3).max(20),
  currency: z.string().min(1).max(10).default('INR'),
  /** Null/absent keeps the stored one; otherwise it must be this user's own `/media/avatars/<userId>/` URL (checked in the service). */
  avatar_url: z.string().max(2048).nullish(),
});

export type ProfileUpdateBody = z.infer<typeof profileUpdateBodySchema>;

/** `public.users` columns this feature reads. */
export interface UserRow {
  id: string;
  username: string | null;
  avatar_url: string | null;
  currency: string | null;
  email: string | null;
}

export const USER_COLUMNS = 'id,username,avatar_url,currency,email';
