import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react-native";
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
  /** The reel is playing by itself (the Pause button shows Pause), otherwise it shows Play. */
  playing: boolean;
  onTogglePlay: () => void;
  /** The system's Reduce Motion is on: the reel cannot play, so the Play button is inert. */
  playUnavailable?: boolean;
};

/**
 * The reel's controls under the progress bar: a Pause / Play button on the left (the reel moves
 * on its own, so it must be stoppable) and previous / next on the right. Previous and next replace
 * the swipe; both wrap around, so the reel can be browsed in a loop in either direction.
 */
export function ReelChevrons({
  onPrevious,
  onNext,
  disabled = false,
  playing,
  onTogglePlay,
  playUnavailable = false,
}: ReelChevronsProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const iconColor = disabled ? colors.inkFaint : colors.accentText;
  const playDisabled = disabled || playUnavailable;
  const playIconColor = playDisabled ? colors.inkFaint : colors.accentText;
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? "Pause features" : "Play features"}
        accessibilityHint={
          playUnavailable
            ? "Features do not move on their own because Reduce Motion is on."
            : undefined
        }
        accessibilityState={{ disabled: playDisabled }}
        disabled={playDisabled}
        hitSlop={HIT_SLOP}
        onPress={onTogglePlay}
        style={({ pressed }) => [
          styles.button,
          styles.playButton,
          pressed && !playDisabled && styles.pressed,
        ]}
      >
        {playing ? (
          <Pause size={16} color={playIconColor} strokeWidth={2.25} />
        ) : (
          <Play size={16} color={playIconColor} strokeWidth={2.25} />
        )}
      </Pressable>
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
  /** Pushes Pause / Play to the far left of the row; previous / next stay on the right. */
  playButton: {
    marginRight: "auto",
  },
  pressed: {
    opacity: 0.7,
  },
}));
