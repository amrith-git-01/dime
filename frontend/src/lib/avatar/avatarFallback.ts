/**
 * The avatar shown when a person has no picture (or it fails to load): their initials on a colour
 * derived from their NAME. It is computed on the device, so nothing about the person (and never
 * their account id) is sent to an avatar service.
 */

import { AVATAR_COLORS, AVATAR_INITIALS_COLOR } from "@/constants/avatarColors";

export { AVATAR_INITIALS_COLOR };

/** Up to two initials: first and last word ("Ada Lovelace" -> "AL", "ada_l" -> "AL", "ada" -> "A"). */
export function avatarInitials(name: string | null | undefined): string {
  const words = (name ?? "")
    .trim()
    .split(/[\s._-]+/u)
    .filter((word) => word.length > 0);
  if (words.length === 0) {
    return "?";
  }
  const first = Array.from(words[0] as string)[0] as string;
  const lastWord = words.length > 1 ? (words[words.length - 1] as string) : "";
  const last = lastWord ? (Array.from(lastWord)[0] as string) : "";
  return (first + last).toLocaleUpperCase();
}

/** The same name always gets the same colour. */
export function avatarColorFor(name: string | null | undefined): string {
  const key = (name ?? "").trim().toLocaleLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length] as string;
}

export const AVATAR_PALETTE: readonly string[] = AVATAR_COLORS;
