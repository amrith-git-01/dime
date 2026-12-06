/**
 * The clock-driven animation helpers moved to `@/utils/clockMotion` (the Broke Report story player
 * uses them too); the reel scenes keep importing them from here.
 */
export {
  easeIn,
  easeInOut,
  easeOut,
  easeOutBack,
  lerp,
  seg,
} from "@/utils/clockMotion";

/** How many distinct values a count-up shows (about one per 60 ms of its run): a few dozen re-renders, not one per frame. */
export const COUNT_UP_STEPS = 30;

/**
 * `value` eased towards `target` in at most `COUNT_UP_STEPS` steps (the last one is exactly
 * `target`), for text that is mirrored into React state.
 */
export function quantizedCount(target: number, progress: number): number {
  "worklet";
  const step = Math.round(progress * COUNT_UP_STEPS);
  return step >= COUNT_UP_STEPS
    ? target
    : Math.round((target * step) / COUNT_UP_STEPS);
}
