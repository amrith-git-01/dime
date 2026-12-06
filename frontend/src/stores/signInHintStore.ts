import { create } from "zustand";

/**
 * What `POST /auth/google` said about the user who just signed in, kept in memory only (a cold
 * start has no hint, so a returning user's route never depends on it).
 *
 * It lets the root route tell "a brand-new user whose first `/me` failed" (must see profile setup)
 * from "a returning user who is offline" (opens the tabs from the data on the device).
 */
export type SignInHint = {
  userId: string;
  /** The server's `onboarded` flag; null from a server that does not send it. */
  onboarded: boolean | null;
};

type SignInHintState = {
  hint: SignInHint | null;
  setHint: (hint: SignInHint) => void;
  clearHint: () => void;
};

export const useSignInHintStore = create<SignInHintState>((set) => ({
  hint: null,
  setHint: (hint) => set({ hint }),
  clearHint: () => set({ hint: null }),
}));
