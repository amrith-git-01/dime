import { randomUUID } from "expo-crypto";
import { useCallback, useMemo, useState } from "react";

import { validateName } from "@/features/profile/utils/validateName";
import { dicebearAdventurerNeutralUrl } from "@/lib/avatar/dicebearAdventurerNeutralUrl";

export type UseProfileSetupOptions = {
  /** Prefilled name (the Google account's first name). */
  initialName?: string;
  /** The picture to start with (the Google photo); null or none = initials on a colour. */
  initialPhotoUrl?: string | null;
};

/**
 * Avatar and name state of profile setup. The avatar starts as the Google photo, or no picture
 * at all (the initials show); only when the person asks for a random one does it become a
 * DiceBear pick, whose seed is a fresh random string, never anything about the person or their account.
 */
export function useProfileSetup({
  initialName = "",
  initialPhotoUrl = null,
}: UseProfileSetupOptions = {}) {
  const [avatarSeed, setAvatarSeed] = useState<string | null>(null);
  const [username, setUsername] = useState(initialName);

  const validation = useMemo(() => validateName(username), [username]);

  const pickRandomAvatar = useCallback(() => {
    setAvatarSeed(randomUUID());
  }, []);

  /** The picture shown and later uploaded; empty when there is none (initials). */
  const avatarUrl = useMemo(
    () => (avatarSeed ? dicebearAdventurerNeutralUrl(avatarSeed) : (initialPhotoUrl ?? "")),
    [avatarSeed, initialPhotoUrl],
  );

  return {
    avatarUrl,
    /** True once the person picked a random avatar (it replaces the Google photo). */
    randomAvatarPicked: avatarSeed !== null,
    pickRandomAvatar,
    username,
    setUsername,
    validation,
  };
}
