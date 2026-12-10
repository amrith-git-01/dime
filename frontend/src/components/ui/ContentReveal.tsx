import { useState, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { motion } from "@/constants/motion";
import { useReduceMotion } from "@/hooks/useReduceMotion";

type ContentRevealProps = {
  /** True while the data is on its way: the skeleton shows instead of the content. */
  loading: boolean;
  skeleton: ReactNode;
  /** Style of the wrapper, the same for the skeleton and the content. */
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Skeleton while loading, then the content fades in where the skeleton was (opacity only, no
 * movement; the skeleton should be the content's size so nothing shifts). Content that is already
 * there at mount appears at once, and so does everything under "reduce motion". One wrapper type
 * for every case, so the content never remounts when the setting flips.
 */
export function ContentReveal({
  loading,
  skeleton,
  style,
  children,
}: ContentRevealProps) {
  const reduceMotion = useReduceMotion();
  const [readyAtMount] = useState(!loading);

  if (loading) {
    return (
      <View key="skeleton" style={style}>
        {skeleton}
      </View>
    );
  }
  return (
    <Animated.View
      key="content"
      style={style}
      entering={
        readyAtMount || reduceMotion
          ? undefined
          : FadeIn.duration(motion.revealFadeMs)
      }
    >
      {children}
    </Animated.View>
  );
}
