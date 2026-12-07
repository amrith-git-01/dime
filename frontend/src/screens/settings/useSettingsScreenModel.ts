import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback } from "react";

import { toursProgressLabel, useTourProgress } from "@/features/appTour";
import { useConfirmSignOut } from "@/features/auth/hooks/useConfirmSignOut";
import { useUserProfile } from "@/hooks/useUserProfile";
import { getLegalLinks, openLegalPage } from "@/lib/legal";
import type { MainStackParamList } from "@/navigation/types";
import { THEME_PREFERENCE_LABELS, useThemePreference } from "@/theme";

type SettingsHubDestination =
  | "SettingsAccount"
  | "SettingsHaptic"
  | "SettingsAppearance"
  | "SettingsNotifications"
  | "SettingsEmail"
  | "SettingsBrokeReports"
  | "SettingsGlossary"
  | "SettingsPermissions"
  | "SettingsTours"
  | "SettingsFeedback"
  | "ReminderSettings";

export function useSettingsScreenModel() {
  const navigation =
    useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const { displayName, email, avatarUrl } = useUserProfile();
  const { preference } = useThemePreference();
  const { confirmSignOut, signOutLoading, signOutConfirmModalProps } =
    useConfirmSignOut();

  const openDestination = useCallback(
    (destination: SettingsHubDestination) => navigation.navigate(destination),
    [navigation],
  );

  // The Legal rows exist only once the Terms and Privacy Policy pages do (both URLs configured).
  const legal = getLegalLinks();
  const openTerms = useCallback(() => {
    if (legal) {
      void openLegalPage(legal.termsUrl);
    }
  }, [legal]);
  const openPrivacy = useCallback(() => {
    if (legal) {
      void openLegalPage(legal.privacyUrl);
    }
  }, [legal]);

  const { seenCount, total } = useTourProgress();
  const toursSubtitle = `${toursProgressLabel(seenCount, total)}. Quick walkthroughs of every screen`;

  return {
    displayName,
    email,
    avatarUrl,
    appearanceLabel: THEME_PREFERENCE_LABELS[preference],
    signOutLoading,
    signOutConfirmModalProps,
    openDestination,
    showLegal: legal !== null,
    openTerms,
    openPrivacy,
    toursSubtitle,
    onSignOut: confirmSignOut,
  };
}
