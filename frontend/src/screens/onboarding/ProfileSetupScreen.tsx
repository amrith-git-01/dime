import { useEffect, useRef } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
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
import { createThemedStyles, useTheme } from "@/theme";

import { useProfileSetupScreenModel } from "./useProfileSetupScreenModel";

const wordmark = require("../../../assets/images/splash-wordmark.png");

/** Wordmark width; its height follows the PNG's aspect so the mark sits flush with the text edge (as on Welcome). */
const WORDMARK_WIDTH = 84;
const PANEL_BOTTOM_PADDING = 20;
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
  const scrollRef = useRef<ScrollView>(null);

  // Typing the name, or a text scale so large the preview would crowd the form: the panel
  // gives up its card and keeps only the logo, so the field and the button stay on screen.
  const collapsed = keyboardVisible || fontScale >= COLLAPSE_FONT_SCALE;

  // When the panel opens again (keyboard closed), start from the top: the form scrolled while the
  // panel was collapsed, and keeping that offset would leave the headline under the panel.
  useEffect(() => {
    if (!collapsed) {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [collapsed]);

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
        <View
          style={[
            styles.panel,
            { paddingTop: insets.top + spacing.lg },
            !collapsed && { minHeight: windowHeight * PANEL_HEIGHT_SHARE },
          ]}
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
          {collapsed ? null : (
            <View style={styles.previewRegion}>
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
            </View>
          )}
        </View>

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
            country={model.country}
            currency={model.currency}
            timeZone={model.timeZone}
            disabled={model.disabled}
            onCountryChange={model.onCountryChange}
            onCurrencyChange={model.onCurrencyChange}
            onTimeZoneChange={model.onTimeZoneChange}
          />
        </ScrollView>

        <View
          style={[
            styles.footer,
            {
              paddingBottom: keyboardVisible
                ? spacing.md
                : Math.max(insets.bottom, spacing.lg),
            },
          ]}
        >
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
        </View>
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
    paddingHorizontal: spacing.xl,
    paddingBottom: PANEL_BOTTOM_PADDING,
    backgroundColor: colors.accentTint,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
  },
  wordmark: {
    width: WORDMARK_WIDTH,
    height: WORDMARK_WIDTH / SPLASH_WORDMARK_ASPECT,
  },
  previewRegion: {
    flex: 1,
    justifyContent: "center",
    gap: spacing.sm,
    paddingTop: spacing.md,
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
