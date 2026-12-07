import { RefreshCw } from "lucide-react-native";
import { memo, useCallback, useMemo } from "react";
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated from "react-native-reanimated";

import { fontFamilies } from "@/constants/fonts";
import { spacing } from "@/constants";
import { useAvatarRefreshAnimation } from "@/hooks/useAvatarRefreshAnimation";
import { triggerHaptic } from "@/lib/haptics/nativeHaptics";
import { createThemedStyles, useTheme } from "@/theme";

import { AvatarImage } from "./AvatarImage";

const DEFAULT_AVATAR_SIZE = 96;

/** Place refresh FAB center on the avatar circle at bottom-right (45°). */
function refreshFabOnRingPosition(
  avatarSize: number,
  refreshFabSize: number,
): { left: number; top: number } {
  const radius = avatarSize / 2;
  const onRing = radius * Math.SQRT1_2;
  return {
    left: radius + onRing - refreshFabSize / 2,
    top: radius + onRing - refreshFabSize / 2,
  };
}

export type ProfileAvatarEditorProps = {
  /** The picture to show; empty for none (the initials of `name` show instead, also if it fails to load). */
  avatarUrl: string;
  /** Whose avatar it is: the initials shown while there is no picture. */
  name: string;
  disabled?: boolean;
  onRefreshRandom: () => void;
  /** Avatar diameter; profile setup uses 120, account settings uses ~112. */
  avatarSize?: number;
  /** Refresh button diameter; default 44 (onboarding). */
  refreshFabSize?: number;
  /** Lucide icon size inside refresh button; default 18. */
  refreshIconSize?: number;
  hint?: string | null;
};

export const ProfileAvatarEditor = memo(function ProfileAvatarEditor({
  avatarUrl,
  name,
  disabled = false,
  onRefreshRandom,
  avatarSize = DEFAULT_AVATAR_SIZE,
  refreshFabSize = 44,
  refreshIconSize = 18,
  hint = "Tap refresh for a new random avatar.",
}: ProfileAvatarEditorProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { avatarAnimatedStyle, runRefreshFeedback } =
    useAvatarRefreshAnimation();

  const fabPosition = useMemo(
    () => refreshFabOnRingPosition(avatarSize, refreshFabSize),
    [avatarSize, refreshFabSize],
  );

  const fabBleed = refreshFabSize / 2;
  const stageSize = avatarSize + fabBleed;

  const handleRefresh = useCallback(() => {
    void triggerHaptic();
    onRefreshRandom();
    runRefreshFeedback();
    // The new picture is only visual; say that it changed.
    AccessibilityInfo.announceForAccessibility("New avatar");
  }, [onRefreshRandom, runRefreshFeedback]);

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.avatarStage,
          { width: stageSize, height: stageSize, padding: fabBleed / 2 },
        ]}
      >
        <View
          style={[
            styles.avatarAnchor,
            { width: avatarSize, height: avatarSize },
          ]}
        >
          <Animated.View
            style={[
              styles.avatarRing,
              {
                width: avatarSize,
                height: avatarSize,
                borderRadius: avatarSize / 2,
              },
              avatarAnimatedStyle,
            ]}
          >
            <AvatarImage
              uri={avatarUrl}
              name={name}
              size={avatarSize}
              accessibilityLabel="Profile photo"
            />
          </Animated.View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New random avatar"
            hitSlop={8}
            disabled={disabled}
            onPress={handleRefresh}
            style={({ pressed }) => [
              styles.refreshFab,
              {
                left: fabPosition.left,
                top: fabPosition.top,
                width: refreshFabSize,
                height: refreshFabSize,
                borderRadius: refreshFabSize / 2,
              },
              pressed && !disabled ? styles.refreshFabPressed : null,
              disabled ? styles.refreshFabDisabled : null,
            ]}
          >
            <RefreshCw
              size={refreshIconSize}
              color={colors.accentText}
              strokeWidth={2}
            />
          </Pressable>
        </View>
      </View>

      {hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
});

const useStyles = createThemedStyles(({ colors, shadows }) => ({

  wrap: {
    width: "100%",
    alignItems: "center",
    gap: spacing.md,
    overflow: "visible",
  },
  avatarStage: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  avatarAnchor: {
    position: "relative",
    overflow: "visible",
  },
  avatarRing: {
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  refreshFab: {
    position: "absolute",
    zIndex: 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    ...shadows.pill,
  },
  refreshFabPressed: {
    opacity: 0.92,
  },
  refreshFabDisabled: {
    opacity: 0.45,
  },
  hint: {
    alignSelf: "stretch",
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
    textAlign: "center",
  },
}));
