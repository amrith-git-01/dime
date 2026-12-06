import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useState } from "react";
import {
  Image,
  ScrollView,
  Text,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useSplashReveal } from "@/components/app/SplashRevealContext";
import { StackScreenShell } from "@/components/layout/StackScreenShell";
import { Button, FormError } from "@/components/ui";
import { radius, spacing } from "@/constants";
import { fontFamilies } from "@/constants/fonts";
import { SPLASH_WORDMARK_ASPECT } from "@/constants/splash";
import { FeatureReel } from "@/features/onboarding/components";
import { getLegalLinks, openLegalPage } from "@/lib/legal";

import { useAuthScreenModel } from "./useAuthScreenModel";
import { createThemedStyles, useTheme } from "@/theme";

const wordmark = require("../../../assets/images/splash-wordmark.png");

/** Wordmark width; its height follows the PNG's aspect so the mark sits flush with the text edge. */
const WORDMARK_WIDTH = 84;
const PANEL_BOTTOM_PADDING = 20;
/** Space between the wordmark and the reel, inside the reel region (not available to the reel). */
const REEL_REGION_TOP_GAP = spacing.lg;
/** Extra room under the sign-in button; the panel above flexes, so this also shortens it. */
const BOTTOM_BREATHING_ROOM = 72;

export default function AuthScreen() {
  const { colors, scheme } = useTheme();
  const styles = useStyles();
  const model = useAuthScreenModel();
  const insets = useSafeAreaInsets();
  // The reel waits for the splash to lift, so people join it at its first scene and nothing is
  // animated behind the cover.
  const { splashRevealed } = useSplashReveal();
  const legal = getLegalLinks();
  const [reelRegion, setReelRegion] = useState({ width: 0, height: 0 });

  const onReelLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setReelRegion({ width, height });
  };

  return (
    <StackScreenShell
      scrollEnabled={false}
      contentContainerStyle={styles.shellContent}
    >
      <View style={styles.screen}>
        <View
          style={[styles.panel, { paddingTop: insets.top + spacing.lg }]}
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

          <View style={styles.reelRegion} onLayout={onReelLayout}>
            <FeatureReel
              frameless
              availableWidth={reelRegion.width}
              availableHeight={reelRegion.height - REEL_REGION_TOP_GAP}
              paused={model.busy || !splashRevealed}
            />
          </View>
        </View>

        {/* Shrinks only when the text is so large that it no longer fits: then it scrolls. */}
        <ScrollView
          style={styles.bottomScroll}
          contentContainerStyle={[
            styles.bottom,
            {
              paddingBottom:
                Math.max(insets.bottom, spacing.lg) + BOTTOM_BREATHING_ROOM,
            },
          ]}
          bounces={false}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View>
            <Text
              accessibilityRole="header"
              textBreakStrategy="balanced"
              maxFontSizeMultiplier={1.5}
              style={styles.headline}
            >
              Know where your money goes
            </Text>
            <Text style={styles.subhead}>
              Log it in seconds. Watch your month take shape.
            </Text>
          </View>

          <View style={styles.actions}>
            <FormError message={model.googleError} style={styles.errorText} />

            <Button
              title="Continue with Google"
              busyLabel="Signing in"
              accessibilityLabel="Continue with Google"
              loading={model.googleLoading}
              disabled={model.busy}
              leadingIcon={
                <MaterialCommunityIcons
                  name="google"
                  size={22}
                  color={colors.onAccent}
                />
              }
              onPress={() => model.submitGoogle()}
            />

            {legal ? (
              <Text style={styles.terms}>
                {"By continuing you agree to the "}
                <Text
                  accessibilityRole="link"
                  style={styles.termsLink}
                  onPress={() => void openLegalPage(legal.termsUrl)}
                >
                  Terms
                </Text>
                {" and confirm you've read the "}
                <Text
                  accessibilityRole="link"
                  style={styles.termsLink}
                  onPress={() => void openLegalPage(legal.privacyUrl)}
                >
                  Privacy Policy
                </Text>
                {". You must be 18 or older."}
              </Text>
            ) : null}
          </View>
        </ScrollView>
      </View>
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
  // Soft accent-tinted panel that runs under the status bar; holds the wordmark and the reel.
  panel: {
    flex: 1,
    minHeight: 0,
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
  reelRegion: {
    flex: 1,
    minHeight: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: REEL_REGION_TOP_GAP,
  },
  bottomScroll: {
    // Content height while it fits (the panel above takes the rest), scrolls once it cannot.
    flexGrow: 0,
    flexShrink: 1,
  },
  bottom: {
    gap: spacing.xl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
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
  actions: {
    gap: spacing.lg,
  },
  errorText: {
    fontFamily: fontFamilies.regular,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 0,
    textAlign: "center",
  },
  terms: {
    fontFamily: fontFamilies.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.inkSoft,
    textAlign: "center",
  },
  termsLink: {
    fontFamily: fontFamilies.medium,
    color: colors.accentText,
    textDecorationLine: "underline",
  },
}));
