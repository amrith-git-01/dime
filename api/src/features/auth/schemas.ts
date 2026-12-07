import * as z from 'zod';

const policyVersion = z.string().trim().min(1).max(32).optional();

/** `terms_version` / `privacy_version`: the document versions the user accepted on the Welcome screen (R-03). */
export const googleBodySchema = z.object({
  id_token: z.string().min(1).max(8192),
  terms_version: policyVersion,
  privacy_version: policyVersion,
});
export const refreshBodySchema = z.object({ refresh_token: z.string().min(1).max(512) });
/** The refresh token alone authorises a sign-out (the access token may already have expired); `expo_push_token` is this device's push token. */
export const signOutBodySchema = z.object({
  scope: z.enum(['global', 'local']).default('local'),
  refresh_token: z.string().min(1).max(512).optional(),
  expo_push_token: z.string().min(1).max(512).optional(),
});

/** Shape the app's encrypted session store keeps: `{ access_token, refresh_token, expires_at, user }`. */
export interface SessionResponse {
  access_token: string;
  token_type: 'bearer';
  expires_in: number;
  /** Unix seconds. */
  expires_at: number;
  refresh_token: string;
  user: { id: string; email: string | null };
}

/** `POST /auth/google`: the session plus whether profile setup is done (`users.username` is set). */
export interface GoogleSessionResponse extends SessionResponse {
  onboarded: boolean;
}

export interface SessionRow {
  id: string;
  user_id: string;
  family_id: string;
  created_at: string;
  /** When the family's first session was issued (`null` only for rows from before migration 0021 that the backfill missed). */
  family_started_at: string | null;
  expires_at: string;
  revoked_at: string | null;
  replaced_by: string | null;
}
