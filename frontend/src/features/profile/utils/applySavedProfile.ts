import type { QueryClient } from "@tanstack/react-query";

import { settingsQueryKeys } from "@/features/settings/queryKeys";
import type { UserSettings } from "@/features/settings/types";
import { useAuthSessionStore } from "@/stores/authSessionStore";
import { useCurrentUserStore } from "@/stores/currentUserStore";
import { setStoredTimezone } from "@/utils/clockZone";

import { profileQueryKeys } from "../queryKeys";
import type { MeResponse } from "../types";

/**
 * Takes a profile the server just saved into the app: the profile store (which also sets the
 * currency and locale amounts are formatted in), the profile query, and the clock zone ("today" is
 * read in the stored time zone, see `clockZone`) with the settings copy of it that `dayChange` reads.
 * Does nothing when the user signed out or switched meanwhile: the profile then belongs to nobody on
 * this device, and writing it would put it back on disk after the wipe.
 */
export function applySavedProfile(queryClient: QueryClient, data: MeResponse): void {
  if (useAuthSessionStore.getState().userId !== data.id) {
    return;
  }
  useCurrentUserStore.getState().setProfile(data);
  queryClient.setQueryData(profileQueryKeys.current(data.id), data);
  if (data.timezone) {
    setStoredTimezone(data.timezone);
    queryClient.setQueryData<UserSettings>(
      settingsQueryKeys.user(data.id),
      (previous) => (previous ? { ...previous, timezone: data.timezone } : previous),
    );
  }
  void queryClient.invalidateQueries({ queryKey: profileQueryKeys.all });
}
