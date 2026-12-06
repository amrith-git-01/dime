import { memo } from "react";
import { Pressable, Text } from "react-native";

import { radius, spacing } from "@/constants";
import { fontFamilies } from "@/constants/fonts";
import { triggerHaptic } from "@/lib/haptics/nativeHaptics";
import { createThemedStyles } from "@/theme";

export type SegmentChipVariant = "default" | "onDark";

export type SegmentChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Use onDark on violet bento headers (on-dark bento headers). */
  variant?: SegmentChipVariant;
  /** Dimmed and not pressable (an option the current choices rule out). */
  disabled?: boolean;
  /** Spoken label when the visible one is not enough ("3 days" -> "3 days before"). */
  accessibilityLabel?: string;
};

/**
 * Two-state segment chip for forms (bordered chip with a tinted selected state).
 * The sliding track toggles (Expense / Income, Monthly / Yearly) use SlidingSegmentedControl.
 */
export const SegmentChip = memo(function SegmentChip({
  label,
  selected,
  onPress,
  variant = "default",
  disabled = false,
  accessibilityLabel,
}: SegmentChipProps) {
  const styles = useStyles();
  const onDark = variant === "onDark";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={() => {
        void triggerHaptic();
        onPress();
      }}
      style={({ pressed }) => [
        styles.chip,
        onDark && styles.chipOnDark,
        !onDark && selected && styles.chipSelected,
        onDark && selected && styles.chipOnDarkSelected,
        pressed && styles.chipPressed,
        disabled && styles.chipDisabled,
      ]}
    >
      <Text
        numberOfLines={2}
        style={[
          styles.chipText,
          onDark && styles.chipTextOnDark,
          !onDark && selected && styles.chipTextOn,
          onDark && selected && styles.chipTextOnDarkSelected,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
});

const useStyles = createThemedStyles(({ colors }) => ({
  chip: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.paper,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  chipSelected: {
    backgroundColor: colors.surfaces.primaryTint10,
    borderColor: colors.accent,
  },
  chipPressed: {
    opacity: 0.92,
  },
  chipDisabled: {
    opacity: 0.4,
  },
  chipText: {
    fontFamily: fontFamilies.medium,
    fontSize: 15,
    lineHeight: 20,
    color: colors.inkSoft,
    textAlign: "center",
  },
  chipTextOn: {
    color: colors.ink,
  },
  chipOnDark: {
    borderColor: colors.line,
    backgroundColor: colors.surfaces.onPrimaryChipBg,
  },
  chipOnDarkSelected: {
    backgroundColor: colors.surface,
    borderColor: colors.surface,
  },
  chipTextOnDark: {
    color: colors.inkSoft,
  },
  chipTextOnDarkSelected: {
    color: colors.ink,
  },
}));
