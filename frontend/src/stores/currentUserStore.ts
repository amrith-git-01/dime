import { create } from "zustand";

import type { MeResponse } from "@/features/profile/types";
import {
  clearPersistedProfile,
  readPersistedProfile,
  writePersistedProfile,
} from "@/lib/profile/profileMmkv";
import { setMoneyLocale } from "@/utils/currency";

/**
 * Every amount in the app is formatted in the profile's currency and locale (INR / en-IN until it says otherwise).
 * The currency is chosen once, on the Setup screen, and never changes afterwards, so setting it whenever a
 * profile arrives (cold start, `/me`, the Setup save) can never leave a drawn screen in the old format.
 */
function applyProfileMoneyLocale(profile: MeResponse | null): void {
  setMoneyLocale(profile ? { currency: profile.currency ?? undefined, locale: profile.locale ?? undefined } : null);
}

type CurrentUserState = {
  profile: MeResponse | null;
  setProfile: (profile: MeResponse | null) => void;
  clearProfile: () => void;
};

const initialProfile = readPersistedProfile();
applyProfileMoneyLocale(initialProfile);

export const useCurrentUserStore = create<CurrentUserState>((set) => ({
  profile: initialProfile,
  setProfile: (profile) => {
    applyProfileMoneyLocale(profile);
    if (profile) {
      writePersistedProfile(profile);
    } else {
      clearPersistedProfile();
    }
    set({ profile });
  },
  clearProfile: () => {
    applyProfileMoneyLocale(null);
    clearPersistedProfile();
    set({ profile: null });
  },
}));
