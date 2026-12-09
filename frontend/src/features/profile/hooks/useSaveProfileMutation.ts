import { useMutation, useQueryClient } from "@tanstack/react-query";

import { recordTimezoneChoice } from "@/features/settings/utils/timezoneChoice";

import { putProfile } from "../api/meApi";
import { applySavedProfile } from "../utils/applySavedProfile";

export type SaveProfileVariables = {
  /** The display name. */
  username: string;
  /** ISO 4217. Only profile setup sets it; it can never be changed afterwards, so Settings leaves it out. */
  currency?: string;
  avatarUrl?: string | null;
  country?: string | null;
  locale?: string | null;
  timezone?: string | null;
};

export function useSaveProfileMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (vars: SaveProfileVariables) =>
      putProfile({
        username: vars.username,
        currency: vars.currency,
        avatar_url:
          vars.avatarUrl != null && vars.avatarUrl.trim() !== ""
            ? vars.avatarUrl.trim()
            : undefined,
        country: vars.country,
        locale: vars.locale,
        timezone: vars.timezone,
      }),
    onSuccess: (data, vars) => {
      if (vars.timezone) {
        recordTimezoneChoice(data.id, vars.timezone);
      }
      applySavedProfile(queryClient, data);
    },
  });
}
