import { create } from "zustand";

/**
 * Home is holding its first paint (a skeleton, while the data that decides its cards arrives, for
 * a second at most): its tour targets are not mounted yet. The first-run tour waits for it, so it
 * opens on cards that are there. Set only by Home, and cleared when Home goes away, so it can
 * never keep the tour from starting.
 */
export const useFirstPaintHoldStore = create<{
  held: boolean;
  setHeld: (held: boolean) => void;
}>((set) => ({
  held: false,
  setHeld: (held) => set({ held }),
}));
