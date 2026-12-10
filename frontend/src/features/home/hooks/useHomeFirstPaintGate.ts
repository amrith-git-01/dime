import { useEffect, useState } from "react";

import { loadingGate } from "@/constants/motion";

/**
 * Holds Home's first paint while what decides its cards is on the way (`awaiting`): true means
 * "show the skeleton". It is a one-way gate: it opens as soon as nothing is awaited (at once when
 * the data was already cached) or after `loadingGate.homeWaitMs`, whichever comes first, and then
 * stays open, so a later refetch never swaps Home back for a skeleton and a slow query never
 * blocks the screen.
 */
export function useHomeFirstPaintGate(awaiting: boolean): boolean {
  const [open, setOpen] = useState(!awaiting);
  if (!awaiting && !open) {
    setOpen(true);
  }

  useEffect(() => {
    if (open) {
      return;
    }
    const timer = setTimeout(() => setOpen(true), loadingGate.homeWaitMs);
    return () => clearTimeout(timer);
  }, [open]);

  return !open;
}
