import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * The last value the system reported. React Native only offers the setting asynchronously, so it
 * is read once when this module loads (well before the first screen mounts) and kept current by
 * the change event; a hook that mounts later starts from the real value instead of `false`.
 */
let lastKnown = false;

function warmUp(): void {
  try {
    void AccessibilityInfo.isReduceMotionEnabled?.()
      ?.then((enabled) => {
        lastKnown = enabled;
      })
      .catch(() => undefined);
    AccessibilityInfo.addEventListener?.("reduceMotionChanged", (enabled) => {
      lastKnown = enabled;
    });
  } catch {
    // Accessibility info is unavailable (a test runtime): the hook falls back to `false`.
  }
}
warmUp();

/** Tracks the system "reduce motion" accessibility setting. */
export function useReduceMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(lastKnown);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      lastKnown = enabled;
      if (mounted) {
        setReduceMotion(enabled);
      }
    });
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (enabled) => {
        lastKnown = enabled;
        setReduceMotion(enabled);
      },
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  return reduceMotion;
}
