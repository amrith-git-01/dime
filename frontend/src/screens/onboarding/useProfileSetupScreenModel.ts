import { useFocusEffect } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { BackHandler } from "react-native";

import { useConfirmSignOut } from "@/features/auth/hooks/useConfirmSignOut";
import { useRegionDraft } from "@/features/profile/hooks/useRegionDraft";
import { useSaveProfileMutation } from "@/features/profile/hooks/useSaveProfileMutation";
import { classifyProfileSaveError } from "@/features/profile/utils/profileSaveError";
import { uploadAvatarAfterSetup } from "@/features/profile/utils/uploadAvatarAfterSetup";
import {
  NAME_ERROR_MESSAGE,
  NAME_MAX_LENGTH,
} from "@/features/profile/utils/validateName";
import { useProfileSetup } from "@/hooks/useProfileSetup";
import { useSessionUserId } from "@/hooks/useSessionUserId";
import { detectRegion } from "@/lib/region";
import { useSignInHintStore } from "@/stores/signInHintStore";

export const SAVE_FAILED_MESSAGE =
  "Couldn't finish setup. Check your connection and try again.";

/** Why the sign-out question is open: Back (leaving setup) or the "Not you?" link. */
type LeaveReason = "back" | "link";

/** The Google first name as a prefill: trimmed and cut to the name limit. */
function prefillName(givenName: string | null | undefined): string {
  return Array.from(givenName?.trim() ?? "")
    .slice(0, NAME_MAX_LENGTH)
    .join("");
}

export function useProfileSetupScreenModel() {
  const queryClient = useQueryClient();
  const { userId } = useSessionUserId();

  // What Google told us at sign-in, read once: the root route clears the hint as soon as `/me` answers.
  const [hint] = useState(() => {
    const current = useSignInHintStore.getState().hint;
    return current && current.userId === userId ? current : null;
  });
  // What the device says about where the person is; the preview and the rows start from it.
  const [detected] = useState(() => detectRegion());

  const { avatarUrl, pickRandomAvatar, username, setUsername, validation } =
    useProfileSetup({
      initialName: prefillName(hint?.givenName),
      initialPhotoUrl: hint?.photoUrl ?? null,
    });
  const region = useRegionDraft(
    {
      country: detected.country,
      currency: detected.currency,
      timeZone: detected.timeZone,
    },
    { followCountry: true },
  );

  /** "Enter a name" shows once the person edited the name or tried to start with it empty. */
  const [nameChecked, setNameChecked] = useState(false);
  const [serverNameError, setServerNameError] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [leaveReason, setLeaveReason] = useState<LeaveReason>("back");

  const saveProfileMutation = useSaveProfileMutation();
  const { confirmSignOut, signOutLoading, signOutConfirmModalProps } =
    useConfirmSignOut();

  /** A save is running: a second tap must not start another one. */
  const savingRef = useRef(false);

  const saving = saveProfileMutation.isPending;
  const busy = saving || signOutLoading;

  const askToLeave = useCallback(
    (reason: LeaveReason) => {
      setLeaveReason(reason);
      confirmSignOut();
    },
    [confirmSignOut],
  );

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          // While saving or signing out Back does nothing: it would start a sign-out mid-save.
          if (!busy) {
            askToLeave("back");
          }
          return true;
        },
      );
      return () => subscription.remove();
    }, [askToLeave, busy]),
  );

  const handleNameChange = useCallback(
    (text: string) => {
      setUsername(text);
      setNameChecked(true);
      setServerNameError(false);
      setSaveError(null);
    },
    [setUsername],
  );

  // One blocking call saves everything that matters; Home opens when it succeeds (the root route
  // follows the saved profile). The avatar goes up afterwards and can never block this.
  const handleStart = useCallback(async () => {
    if (savingRef.current) {
      return;
    }
    if (!validation.isValid) {
      setNameChecked(true);
      return;
    }
    savingRef.current = true;
    setSaveError(null);
    setServerNameError(false);
    try {
      await saveProfileMutation.mutateAsync({
        username: username.trim(),
        currency: region.currency,
        country: region.country,
        locale: detected.locale,
        timezone: region.timeZone,
      });
      if (userId && avatarUrl) {
        void uploadAvatarAfterSetup(queryClient, userId, avatarUrl);
      }
    } catch (error) {
      if (classifyProfileSaveError(error).field === "username") {
        setServerNameError(true);
      } else {
        setSaveError(SAVE_FAILED_MESSAGE);
      }
    } finally {
      savingRef.current = false;
    }
  }, [
    avatarUrl,
    detected.locale,
    queryClient,
    region.country,
    region.currency,
    region.timeZone,
    saveProfileMutation,
    userId,
    username,
    validation.isValid,
  ]);

  const nameError =
    serverNameError || (nameChecked && !validation.isValid)
      ? NAME_ERROR_MESSAGE
      : null;

  const leavingFromBack = leaveReason === "back";

  return {
    username,
    nameError,
    onNameChange: handleNameChange,
    avatarUrl,
    onPickAvatar: pickRandomAvatar,
    country: region.country,
    currency: region.currency,
    timeZone: region.timeZone,
    locale: detected.locale,
    onCountryChange: region.setCountry,
    onCurrencyChange: region.setCurrency,
    onTimeZoneChange: region.setTimeZone,
    saveError,
    saving,
    /** Everything is locked while saving or signing out. */
    disabled: busy,
    onStart: () => void handleStart(),
    onSignOutPress: () => askToLeave("link"),
    signOutLoading,
    /** Props of the "Leave setup?" / "Sign out?" confirmation. */
    leaveModalProps: {
      ...signOutConfirmModalProps,
      title: leavingFromBack ? "Leave setup?" : "Sign out?",
      message: leavingFromBack
        ? "You'll be signed out."
        : signOutConfirmModalProps.message,
    },
  };
}
