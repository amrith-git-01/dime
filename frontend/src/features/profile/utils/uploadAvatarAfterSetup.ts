import type { QueryClient } from "@tanstack/react-query";

import { reportError } from "@/lib/reportError";
import { useAuthSessionStore } from "@/stores/authSessionStore";
import { useCurrentUserStore } from "@/stores/currentUserStore";

import { uploadProfileAvatarFromUrl } from "../api/avatarApi";

import { applySavedProfile } from "./applySavedProfile";

/**
 * Setup's avatar, after Home is already open: the chosen picture (the Google photo or a random
 * DiceBear one) goes through the API, which stores it and points the account at it, and the saved
 * address is then merged into the profile held on the device. It never throws: a failure is
 * logged and the person simply keeps their initials, so it can never block setup.
 */
export async function uploadAvatarAfterSetup(
  queryClient: QueryClient,
  userId: string,
  imageUrl: string,
): Promise<void> {
  try {
    const { avatar_url } = await uploadProfileAvatarFromUrl(imageUrl);
    const profile = useCurrentUserStore.getState().profile;
    // Signed out or switched while uploading, or an avatar was already set from Settings meanwhile.
    if (
      !profile ||
      profile.id !== userId ||
      useAuthSessionStore.getState().userId !== userId ||
      profile.avatar_url
    ) {
      return;
    }
    applySavedProfile(queryClient, { ...profile, avatar_url });
  } catch (error) {
    reportError(error, "profile setup avatar upload failed");
  }
}
