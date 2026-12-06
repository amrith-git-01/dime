import type { MeResponse } from "./types";

export type ProfileDisplay = {
  displayName: string;
  /** The stored picture, or null: the app then draws the person's initials (see `AvatarImage`). */
  avatarUrl: string | null;
};

function displayNameFromEmail(email: string | null): string {
  if (!email) return "You";
  const at = email.indexOf("@");
  if (at <= 0) return email;
  return email.slice(0, at);
}

/** Resolve greeting label and avatar URL from a profile row. */
export function resolveProfileDisplay(
  profile: MeResponse | null | undefined,
): ProfileDisplay {
  const username = profile?.username ?? null;
  const email = profile?.email ?? null;
  const avatarUrl = profile?.avatar_url?.trim() || null;

  const trimmed = username?.trim();
  const displayName = trimmed
    ? trimmed
    : (() => {
        const fromEmail = displayNameFromEmail(email);
        return fromEmail.length > 0 ? fromEmail : "You";
      })();

  return { displayName, avatarUrl };
}
