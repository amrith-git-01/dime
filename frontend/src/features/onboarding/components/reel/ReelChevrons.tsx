import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { radius, spacing } from "@/constants";
import { createThemedStyles, useTheme } from "@/theme";

import { REEL_CHEVRON_GAP, REEL_CHEVRON_SIZE } from "./reelLogic";

/** 32 dp circle + hitSlop 6 on every side = a 44 dp touch target. */
const HIT_SLOP = 6;

export type ReelChevronsProps = {
  onPrevious: () => void;
  onNext: () => void;
  /** Frozen reel (Google sign-in in progress): the buttons stay but do nothing. */
  disabled?: boolean;
};

/**
 * The reel's previous / next buttons, right-aligned under the progress bar. They replace the swipe;
 * both wrap around, so the reel can be browsed in a loop in either direction.
 */
export function ReelChevrons({
  onPrevious,
  onNext,
  disabled = false,
}: ReelChevronsProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const iconColor = disabled ? colors.inkFaint : colors.accentText;
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Previous feature"
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={HIT_SLOP}
        onPress={onPrevious}
        style={({ pressed }) => [styles.button, pressed && !disabled && styles.pressed]}
      >
        <ChevronLeft size={18} color={iconColor} strokeWidth={2.25} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Next feature"
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={HIT_SLOP}
        onPress={onNext}
        style={({ pressed }) => [styles.button, pressed && !disabled && styles.pressed]}
      >
        <ChevronRight size={18} color={iconColor} strokeWidth={2.25} />
      </Pressable>
    </View>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  row: {
    marginTop: REEL_CHEVRON_GAP,
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.md,
  },
  button: {
    width: REEL_CHEVRON_SIZE,
    height: REEL_CHEVRON_SIZE,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  pressed: {
    opacity: 0.7,
  },
}));
