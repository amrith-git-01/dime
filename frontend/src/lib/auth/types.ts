/** The session the API returns from `/auth/google` and `/auth/refresh`, stored as is. */
export type AuthSession = {
  access_token: string;
  token_type: string;
  expires_in: number;
  /** Unix seconds. */
  expires_at: number;
  refresh_token: string;
  user: { id: string; email: string | null };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * Checks the shape of a session body (from the API or from disk) and returns a normalised copy,
 * or null when it is unusable. Only what the app relies on is required: the two tokens, the
 * expiry and the user id. The email is informational (the access token no longer carries it; the
 * profile does), so it may be missing.
 */
export function parseAuthSession(value: unknown): AuthSession | null {
  if (!isRecord(value) || !isRecord(value.user)) {
    return null;
  }
  const { access_token, refresh_token, expires_at, token_type, expires_in } =
    value;
  if (
    !nonEmptyString(access_token) ||
    !nonEmptyString(refresh_token) ||
    typeof expires_at !== "number" ||
    !Number.isFinite(expires_at) ||
    !nonEmptyString(value.user.id)
  ) {
    return null;
  }
  const email = value.user.email;
  return {
    access_token,
    token_type: typeof token_type === "string" ? token_type : "bearer",
    expires_in:
      typeof expires_in === "number" && Number.isFinite(expires_in)
        ? expires_in
        : Math.max(0, expires_at - Math.floor(Date.now() / 1000)),
    expires_at,
    refresh_token,
    user: {
      id: value.user.id,
      email: typeof email === "string" ? email : null,
    },
  };
}

/** `POST /auth/google` response: a session plus whether this user already finished setup. */
export type SignInResponse = {
  session: AuthSession;
  /** Absent on a server that predates the flag. */
  onboarded: boolean | null;
};

export function parseSignInResponse(value: unknown): SignInResponse | null {
  const session = parseAuthSession(value);
  if (!session) {
    return null;
  }
  const onboarded = (value as { onboarded?: unknown }).onboarded;
  return {
    session,
    onboarded: typeof onboarded === "boolean" ? onboarded : null,
  };
}
