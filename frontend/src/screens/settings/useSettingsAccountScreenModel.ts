import { useCallback, useEffect, useMemo, useState } from "react";

import { uploadProfileAvatarFromUrl } from "@/features/profile/api/avatarApi";
import { useAccountAvatarDraft } from "@/features/profile/hooks/useAccountAvatarDraft";
import { useCurrentUserProfileQuery } from "@/features/profile/hooks/useCurrentUserProfileQuery";
import {
  useRegionDraft,
  type RegionValues,
} from "@/features/profile/hooks/useRegionDraft";
import { useSaveProfileMutation } from "@/features/profile/hooks/useSaveProfileMutation";
import { resolveProfileDisplay } from "@/features/profile/profileDisplay";
import { validateName } from "@/features/profile/utils/validateName";
import type { MeResponse } from "@/features/profile/types";
import { useToast } from "@/features/toast/useToast";
import { useSessionUserId } from "@/hooks/useSessionUserId";
import { canonicalTimeZone, detectRegion } from "@/lib/region";
import { useCurrentUserStore } from "@/stores/currentUserStore";
import { DEFAULT_MONEY_LOCALE } from "@/utils/currency";

/**
 * The region the profile holds; what the device says fills in a country or zone an older account
 * never stored. The currency is never guessed: it is the one amounts are shown in (INR when the
 * profile holds none), and it is read-only here.
 */
function regionOfProfile(profile: MeResponse | null | undefined): RegionValues {
  const detected = detectRegion();
  return {
    country: profile?.country ?? detected.country,
    currency: profile?.currency ?? DEFAULT_MONEY_LOCALE.currency,
    timeZone: canonicalTimeZone(profile?.timezone) || detected.timeZone,
  };
}

export function useSettingsAccountScreenModel() {
  const { userId } = useSessionUserId();
  const storedProfile = useCurrentUserStore((s) => s.profile);
  const cachedProfile = storedProfile?.id === userId ? storedProfile : null;
  const { data: queryProfile } = useCurrentUserProfileQuery(userId);
  const profile = queryProfile ?? cachedProfile;

  const { avatarUrl: savedAvatarUrl, displayName } = useMemo(
    () => resolveProfileDisplay(profile),
    [profile],
  );

  const saveMutation = useSaveProfileMutation();
  const { showToast } = useToast();
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const {
    previewUrl,
    isDirty: avatarDirty,
    refreshRandomAvatar,
    resetPreview,
  } = useAccountAvatarDraft(savedAvatarUrl ?? "");

  const initialUsername = profile?.username?.trim() ?? "";
  const [username, setUsername] = useState(initialUsername);

  useEffect(() => {
    setUsername(profile?.username?.trim() ?? "");
  }, [profile?.username]);

  // The currency was chosen on Setup and never changes: it is only displayed, changing the country
  // does not move it, and it is not part of what Update saves.
  const savedRegion = regionOfProfile(profile);
  const region = useRegionDraft(savedRegion, { followCountry: false });
  const { reset: resetRegion } = region;
  const { country: savedCountry, currency: savedCurrency, timeZone: savedTimeZone } = savedRegion;
  useEffect(() => {
    resetRegion({ country: savedCountry, currency: savedCurrency, timeZone: savedTimeZone });
  }, [resetRegion, savedCountry, savedCurrency, savedTimeZone]);

  const validation = useMemo(() => validateName(username), [username]);
  const usernameDirty = username.trim() !== initialUsername;
  const regionDirty =
    region.country !== savedCountry || region.timeZone !== savedTimeZone;
  /** Shown once the name was edited into something the server would refuse. */
  const nameError = usernameDirty && !validation.isValid ? validation.message : null;

  const saveDisabled = useMemo(
    () => (!usernameDirty && !avatarDirty && !regionDirty) || !validation.isValid,
    [avatarDirty, regionDirty, usernameDirty, validation.isValid],
  );

  const handleClear = useCallback(() => {
    setUsername(initialUsername);
    resetPreview();
    resetRegion({ country: savedCountry, currency: savedCurrency, timeZone: savedTimeZone });
  }, [initialUsername, resetPreview, resetRegion, savedCountry, savedCurrency, savedTimeZone]);

  const handleSave = useCallback(async () => {
    const trimmed = username.trim();
    if (!usernameDirty && !avatarDirty && !regionDirty) {
      return;
    }
    if (!validation.isValid) {
      return;
    }

    try {
      let nextAvatarUrl = profile?.avatar_url?.trim() || savedAvatarUrl;

      if (avatarDirty) {
        setUploadingAvatar(true);
        const uploaded = await uploadProfileAvatarFromUrl(previewUrl);
        nextAvatarUrl = uploaded.avatar_url;
      }

      // Only what the user changed is sent: a region part they left alone keeps what the server
      // holds, so a name-only save never writes the device's guesses (or an older copy) back. The
      // currency is never sent (the server keeps it and refuses a different one).
      await saveMutation.mutateAsync({
        username: trimmed,
        country: region.country !== savedCountry ? region.country : undefined,
        timezone: region.timeZone !== savedTimeZone ? region.timeZone : undefined,
        avatarUrl: nextAvatarUrl,
      });
      showToast({ variant: "success", message: "Profile updated" });
    } catch {
      showToast({ variant: "error", message: "Could not update profile" });
    } finally {
      setUploadingAvatar(false);
    }
  }, [
    avatarDirty,
    previewUrl,
    profile?.avatar_url,
    region.country,
    region.timeZone,
    regionDirty,
    savedAvatarUrl,
    savedCountry,
    savedTimeZone,
    saveMutation,
    showToast,
    username,
    usernameDirty,
    validation.isValid,
  ]);

  const busy = saveMutation.isPending || uploadingAvatar;

  return {
    editorProps: {
      previewAvatarUrl: previewUrl,
      avatarName: username.trim() || displayName,
      username,
      nameError,
      email: profile?.email?.trim() || "—",
      onUsernameChange: setUsername,
      avatarBusy: uploadingAvatar,
      onRefreshRandomAvatar: refreshRandomAvatar,
      country: region.country,
      currency: savedCurrency,
      timeZone: region.timeZone,
      onCountryChange: region.setCountry,
      onTimeZoneChange: region.setTimeZone,
      saveLoading: busy,
      saveDisabled: saveDisabled || busy,
      onClear: handleClear,
      onSave: () => void handleSave(),
    },
  };
}
