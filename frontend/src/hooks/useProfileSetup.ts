import { randomUUID } from "expo-crypto";
import { useCallback, useMemo, useState } from "react";

import { validateUsername } from "@/features/profile/utils/validateUsername";
import { dicebearAdventurerNeutralUrl } from "@/lib/avatar/dicebearAdventurerNeutralUrl";

/**
 * Avatar and username state of profile setup. The avatar is an optional random DiceBear pick whose
 * seed is a fresh random string, never anything about the person or their account.
 */
export function useProfileSetup() {
  const [avatarSeed, setAvatarSeed] = useState(() => randomUUID());
  const [username, setUsername] = useState("");

  const validation = useMemo(() => validateUsername(username), [username]);

  const refreshAvatarSeed = useCallback(() => {
    setAvatarSeed(randomUUID());
  }, []);

  const avatarUrl = useMemo(
    () => dicebearAdventurerNeutralUrl(avatarSeed),
    [avatarSeed],
  );

  return {
    avatarUrl,
    refreshAvatarSeed,
    username,
    setUsername,
    validation,
  };
}
