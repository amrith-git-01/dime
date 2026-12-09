import { useEffect, useRef, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import {
  KeyboardAvoidingView,
  useReanimatedKeyboardAnimation,
} from "react-native-keyboard-controller";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { StackScreenShell } from "@/components/layout/StackScreenShell";
import { ConfirmModal } from "@/components/shared";
import { Button, FormError, TextField } from "@/components/ui";
import { radius, spacing } from "@/constants";
import { fontFamilies } from "@/constants/fonts";
import { SPLASH_WORDMARK_ASPECT } from "@/constants/splash";
import { RegionFields, SetupHomePreview } from "@/features/profile/components";
import { NAME_MAX_LENGTH } from "@/features/profile/utils/validateName";
import { useKeyboardVisible } from "@/hooks/useKeyboardVisible";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { createThemedStyles, useTheme } from "@/theme";

import { useProfileSetupScreenModel } from "./useProfileSetupScreenModel";

const wordmark = require("../../../assets/images/splash-wordmark.png");

/** Wordmark width; its height follows the PNG's aspect so the mark sits flush with the text edge (as on Welcome). */
const WORDMARK_WIDTH = 84;
const WORDMARK_HEIGHT = WORDMARK_WIDTH / SPLASH_WORDMARK_ASPECT;
const PANEL_BOTTOM_PADDING = 20;
/**
 * The preview card plus its caption at 100% text scale, until it has been measured: close enough
 * that the panel does not jump when the real height arrives.
 */
const PREVIEW_HEIGHT_ESTIMATE = 236;
/** Space between the wordmark and the preview. */
const PREVIEW_TOP_GAP = spacing.md;
/** With reduced motion the panel switches at once, half way through the keyboard's slide. */
const REDUCED_MOTION_STEP = 0.5;
/** The tinted panel is about this share of the screen, like Welcome's but shorter. */
const PANEL_HEIGHT_SHARE = 0.4;
/** From this system text scale up, the preview is dropped so the form and the button keep the room. */
const COLLAPSE_FONT_SCALE = 1.5;
const HEADLINE_MAX_FONT_SCALE = 1.5;

export default function ProfileSetupScreen() {
  const { colors, scheme } = useTheme();
  const styles = useStyles();
  const model = useProfileSetupScreenModel();
  const insets = useSafeAreaInsets();
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const keyboardVisible = useKeyboardVisible();
  const reduceMotion = useReduceMotion();
  // 0 with the keyboard down, 1 with it up, moving with the keyboard's own slide on the UI thread.
  const { progress: keyboardProgress } = useReanimatedKeyboardAnimation();
  const scrollRef = useRef<ScrollView>(null);
  /** The preview's own height (it does not change while the panel shrinks around it). */
  const [previewHeight, setPreviewHeight] = useState(PREVIEW_HEIGHT_ESTIMATE);

  // A text scale so large the preview would crowd the form: the panel keeps only the logo for good,
  // so the field and the button stay on screen. Typing the name does the same, but animated.
  const fontCollapsed = fontScale >= COLLAPSE_FONT_SCALE;

  // The panel is the logo alone (collapsed) or the logo and the preview (expanded: about 40% of the
  // screen, or taller when the preview needs it).
  const collapsedHeight = insets.top + spacing.lg + WORDMARK_HEIGHT + PANEL_BOTTOM_PADDING;
  const previewBlock = PREVIEW_TOP_GAP + previewHeight;
  const expandedHeight = fontCollapsed
    ? collapsedHeight
    : Math.max(windowHeight * PANEL_HEIGHT_SHARE, collapsedHeight + previewBlock);
  // The preview sits in the middle of the room under the logo, as it did when the panel was static.
  const previewOffset = Math.max(0, (expandedHeight - collapsedHeight - previewBlock) / 2);
  const footerRestPadding = Math.max(insets.bottom, spacing.lg);

  // How collapsed the panel is, 0..1: the keyboard's own progress; a step for reduced motion.
  const panelStyle = useAnimatedStyle(() => {
    const t = fontCollapsed
      ? 1
      : reduceMotion
        ? keyboardProgress.value >= REDUCED_MOTION_STEP
          ? 1
          : 0
        : keyboardProgress.value;
    return {
      height: interpolate(t, [0, 1], [expandedHeight, collapsedHeight], Extrapolation.CLAMP),
    };
  });
  // The card is gone before the shrinking panel could clip it, and shrinks a little on the way.
  const previewStyle = useAnimatedStyle(() => {
    const t = reduceMotion
      ? keyboardProgress.value >= REDUCED_MOTION_STEP
        ? 1
        : 0
      : keyboardProgress.value;
    return {
      opacity: interpolate(t, [0, 0.6], [1, 0], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(t, [0, 1], [1, 0.94], Extrapolation.CLAMP) }],
    };
  });
  // The button keeps its distance from the bottom edge, then from the keyboard, without a jump.
  const footerStyle = useAnimatedStyle(() => {
    const t = reduceMotion
      ? keyboardProgress.value >= REDUCED_MOTION_STEP
        ? 1
        : 0
      : keyboardProgress.value;
    return {
      paddingBottom: interpolate(t, [0, 1], [footerRestPadding, spacing.md], Extrapolation.CLAMP),
    };
  });

  // When the keyboard goes down the panel grows again: start the form from the top, because it may
  // have scrolled while the panel was small, and that offset would hide the headline.
  useEffect(() => {
    if (!keyboardVisible) {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [keyboardVisible]);

  // A name error must be seen, wherever the form was scrolled to.
  useEffect(() => {
    if (model.nameError) {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    }
  }, [model.nameError]);

  return (
    <StackScreenShell
      scrollEnabled={false}
      contentContainerStyle={styles.shellContent}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.screen}>
        <Animated.View
          style={[styles.panel, { paddingTop: insets.top + spacing.lg }, panelStyle]}
        >
          <Image
            source={wordmark}
            style={[
              styles.wordmark,
              scheme === "dark" ? { tintColor: colors.onAccent } : null,
            ]}
            accessibilityLabel="Dime"
            resizeMode="contain"
          />
          {fontCollapsed ? null : (
            <Animated.View
              onLayout={(event) =>
                setPreviewHeight(Math.ceil(event.nativeEvent.layout.height))
              }
              // Out of reach of touch and screen readers while the keyboard has the panel collapsed.
              pointerEvents={keyboardVisible ? "none" : "auto"}
              accessibilityElementsHidden={keyboardVisible}
              importantForAccessibility={keyboardVisible ? "no-hide-descendants" : "auto"}
              style={[
                styles.previewRegion,
                { marginTop: PREVIEW_TOP_GAP + previewOffset },
                previewStyle,
              ]}
            >
              <SetupHomePreview
                avatarUrl={model.avatarUrl}
                name={model.username}
                currency={model.currency}
                locale={model.locale}
                disabled={model.disabled}
                onPickAvatar={model.onPickAvatar}
              />
              <Text style={styles.caption} maxFontSizeMultiplier={1.3}>
                This is how Dime will look
              </Text>
            </Animated.View>
          )}
        </Animated.View>

        {/* Scrolls when the text is so large that the form no longer fits; the button below never does. */}
        <ScrollView
          ref={scrollRef}
          style={styles.formScroll}
          contentContainerStyle={styles.form}
          bounces={false}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View>
            <Text
              accessibilityRole="header"
              textBreakStrategy="balanced"
              maxFontSizeMultiplier={HEADLINE_MAX_FONT_SCALE}
              style={styles.headline}
            >
              Make Dime yours
            </Text>
            <Text style={styles.subhead}>
              Check these look right. You can change your name, country and time zone later in Settings.
            </Text>
          </View>

          <TextField
            label="Name"
            value={model.username}
            onChangeText={model.onNameChange}
            errorMessage={model.nameError}
            autoCapitalize="words"
            autoCorrect={false}
            maxLength={NAME_MAX_LENGTH}
            returnKeyType="done"
            autoComplete="name-given"
            textContentType="givenName"
            editable={!model.disabled}
            showClear
          />

          <RegionFields
            origin="ProfileSetup"
            country={model.country}
            currency={model.currency}
            timeZone={model.timeZone}
            disabled={model.disabled}
            onCountryChange={model.onCountryChange}
            onCurrencyChange={model.onCurrencyChange}
            onTimeZoneChange={model.onTimeZoneChange}
          />
        </ScrollView>

        <Animated.View style={[styles.footer, footerStyle]}>
          <FormError message={model.saveError} style={styles.errorText} />
          <Button
            title="Start using Dime"
            busyLabel="Starting"
            accessibilityLabel="Start using Dime"
            loading={model.saving}
            disabled={model.disabled}
            onPress={model.onStart}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Not you? Sign out"
            disabled={model.disabled}
            hitSlop={8}
            onPress={model.onSignOutPress}
            style={styles.signOutLink}
          >
            <Text style={styles.signOutText}>Not you? Sign out</Text>
          </Pressable>
        </Animated.View>
      </KeyboardAvoidingView>

      <ConfirmModal
        {...model.leaveModalProps}
        cancelLabel="Stay"
        confirmLabel="Sign out"
        confirmTone="danger"
      />
    </StackScreenShell>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  shellContent: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  screen: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  // The same soft accent-tinted panel as Welcome, shorter; holds the wordmark and the preview.
  panel: {
    flexShrink: 0,
    overflow: "hidden",
    paddingHorizontal: spacing.xl,
    paddingBottom: PANEL_BOTTOM_PADDING,
    backgroundColor: colors.accentTint,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
  },
  wordmark: {
    width: WORDMARK_WIDTH,
    height: WORDMARK_HEIGHT,
  },
  // Laid out at its full size whatever the panel's height; the panel clips it as it shrinks.
  previewRegion: {
    flexShrink: 0,
    gap: spacing.sm,
    transformOrigin: "top",
  },
  caption: {
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
    textAlign: "center",
  },
  formScroll: {
    flex: 1,
    minHeight: 0,
  },
  form: {
    gap: spacing.xl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  headline: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
    color: colors.ink,
  },
  subhead: {
    marginTop: 10,
    fontFamily: fontFamilies.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.inkSoft,
  },
  footer: {
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    backgroundColor: colors.paper,
  },
  errorText: {
    fontFamily: fontFamilies.regular,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 0,
    textAlign: "center",
  },
  signOutLink: {
    alignSelf: "center",
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  signOutText: {
    fontFamily: fontFamilies.medium,
    fontSize: 14,
    lineHeight: 20,
    color: colors.accentText,
    textDecorationLine: "underline",
    textAlign: "center",
  },
}));
