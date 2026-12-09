import { RefreshCw } from "lucide-react-native";
import { useCallback } from "react";
import { AccessibilityInfo, Pressable, Text, View } from "react-native";
import Animated from "react-native-reanimated";

import { AvatarImage } from "@/components/profile/AvatarImage";
import { radius, spacing } from "@/constants";
import { fontFamilies } from "@/constants/fonts";
import { useAvatarRefreshAnimation } from "@/hooks/useAvatarRefreshAnimation";
import { triggerHaptic } from "@/lib/haptics/nativeHaptics";
import { createThemedStyles, useTheme } from "@/theme";
import { formatMoney } from "@/utils/currency";
import { currentGreeting } from "@/utils/greeting";

/** A believable month total, so the currency's grouping, decimals and sign are all visible. */
export const PREVIEW_MONTH_AMOUNT = 1234.56;

const AVATAR_SIZE = 56;
const REFRESH_BADGE_SIZE = 24;
/** The preview is a picture of Home, not a control to read at any size: it grows a little, then stops. */
const MAX_FONT_SCALE = 1.3;

export type SetupHomePreviewProps = {
  /** The picture (the Google photo or a random avatar), or empty for initials. */
  avatarUrl: string;
  /** What the person typed; the greeting uses it as is. */
  name: string;
  currency: string;
  locale: string;
  disabled?: boolean;
  /** Called when the avatar is tapped: the screen picks a new random avatar. */
  onPickAvatar: () => void;
};

/**
 * A white card that looks like the top of Home: the avatar, "Good morning, José" and "This month
 * £1,234.56". It follows the name and currency being edited, so the person sees their formatting
 * before they commit. Tapping the avatar gives a new random one.
 */
export function SetupHomePreview({
  avatarUrl,
  name,
  currency,
  locale,
  disabled = false,
  onPickAvatar,
}: SetupHomePreviewProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { avatarAnimatedStyle, runRefreshFeedback } = useAvatarRefreshAnimation();
  const trimmed = name.trim();
  const greeting = trimmed ? `${currentGreeting()}, ${trimmed}` : currentGreeting();

  const handlePick = useCallback(() => {
    void triggerHaptic();
    onPickAvatar();
    runRefreshFeedback();
    AccessibilityInfo.announceForAccessibility("New avatar");
  }, [onPickAvatar, runRefreshFeedback]);

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New random avatar"
          disabled={disabled}
          hitSlop={8}
          onPress={handlePick}
          style={styles.avatarSlot}
        >
          <Animated.View style={avatarAnimatedStyle}>
            <AvatarImage
              uri={avatarUrl}
              name={trimmed}
              size={AVATAR_SIZE}
              accessibilityLabel="Profile photo"
            />
          </Animated.View>
          <View style={styles.badge} pointerEvents="none">
            <RefreshCw size={12} color={colors.accentText} strokeWidth={2.5} />
          </View>
        </Pressable>
        <Text
          style={styles.greeting}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          numberOfLines={2}
        >
          {greeting}
        </Text>
      </View>
      <View style={styles.divider} />
      <View style={styles.amountBlock}>
        <Text style={styles.amountLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          This month
        </Text>
        <Text
          accessibilityLabel={`This month, ${formatMoney(PREVIEW_MONTH_AMOUNT, { currency, locale })}`}
          style={styles.amount}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          adjustsFontSizeToFit
          numberOfLines={1}
        >
          {formatMoney(PREVIEW_MONTH_AMOUNT, { currency, locale })}
        </Text>
      </View>
    </View>
  );
}

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  card: {
    alignSelf: "stretch",
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.card,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatarSlot: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
  },
  badge: {
    position: "absolute",
    right: -spacing.xs,
    bottom: -spacing.xs,
    width: REFRESH_BADGE_SIZE,
    height: REFRESH_BADGE_SIZE,
    borderRadius: REFRESH_BADGE_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  greeting: {
    flex: 1,
    minWidth: 0,
    fontFamily: fontFamilies.semiBold,
    fontSize: 17,
    lineHeight: 23,
    color: colors.ink,
  },
  divider: {
    height: 1,
    backgroundColor: colors.line,
  },
  amountBlock: {
    gap: 2,
  },
  amountLabel: {
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
  },
  amount: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.4,
    color: colors.ink,
  },
}));
