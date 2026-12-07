import {
  AlarmClock,
  Bell,
  BookOpen,
  Compass,
  FileText,
  Lock,
  Mail,
  MessageSquareText,
  Shield,
  Sparkles,
  SunMoon,
  Vibrate,
} from "lucide-react-native";
import * as Updates from "expo-updates";
import { Text, View } from "react-native";

import { ConfirmModal } from "@/components/shared";
import { Button } from "@/components/ui";
import { fontFamilies, spacing } from "@/constants";
import {
  SettingsHubHero,
  SettingsNavRow,
  SettingsSection,
} from "@/features/settings/components";
import { TodaysLimitsSection } from "@/features/limits/components";
import { SETTINGS_SECTION_GAP } from "@/features/settings/constants/settingsTokens";

import { useSettingsScreenModel } from "./useSettingsScreenModel";
import { createThemedStyles } from "@/theme";

/** "Dime 1.0.0 · update ab12cd34" (or "built-in"): shows which OTA update the app is running. */
const VERSION_LABEL = `Dime ${Updates.runtimeVersion ?? ""} · ${
  Updates.isEmbeddedLaunch || !Updates.updateId ? "built-in" : `update ${Updates.updateId.slice(0, 8)}`
}`;

export default function SettingsScreen() {
  const styles = useStyles();
  const model = useSettingsScreenModel();
  const { openDestination } = model;

  return (
    <View style={styles.root}>
      <SettingsSection title="Account">
        <View style={styles.accountInner}>
          <SettingsHubHero
            displayName={model.displayName}
            email={model.email}
            avatarUrl={model.avatarUrl}
            onPress={() => openDestination("SettingsAccount")}
          />
        </View>
      </SettingsSection>

      <SettingsSection title="Appearance & feel">
        <View style={styles.preferencesInner}>
          <SettingsNavRow
            icon={SunMoon}
            label="Appearance"
            subtitle={model.appearanceLabel}
            onPress={() => openDestination("SettingsAppearance")}
            showSeparator
          />
          <SettingsNavRow
            icon={Vibrate}
            label="Haptic feedback"
            subtitle="Tap feedback on buttons and actions"
            onPress={() => openDestination("SettingsHaptic")}
          />
        </View>
      </SettingsSection>

      <SettingsSection title="Notifications">
        <View style={styles.preferencesInner}>
          <SettingsNavRow
            icon={Bell}
            label="Notifications & alerts"
            subtitle="Device permission, daily reminder, and capture alerts"
            onPress={() => openDestination("SettingsNotifications")}
            showSeparator
          />
          <SettingsNavRow
            icon={Mail}
            label="Email summaries"
            subtitle="Weekly Monday and monthly 1st, 08:00 IST"
            onPress={() => openDestination("SettingsEmail")}
          />
        </View>
      </SettingsSection>

      <SettingsSection title="Reports & reminders">
        <View style={styles.preferencesInner}>
          <SettingsNavRow
            icon={Sparkles}
            label="Broke Reports"
            subtitle="Your monthly recaps, newest first"
            onPress={() => openDestination("SettingsBrokeReports")}
            showSeparator
          />
          <SettingsNavRow
            icon={AlarmClock}
            label="Reminders"
            subtitle="When they fire, quiet hours, and your UPI ID"
            onPress={() => openDestination("ReminderSettings")}
          />
        </View>
      </SettingsSection>

      <TodaysLimitsSection />

      <SettingsSection title="Help & support">
        <View style={styles.preferencesInner}>
          <SettingsNavRow
            icon={BookOpen}
            label="Glossary"
            subtitle="What Debit, Payee, and other labels mean"
            onPress={() => openDestination("SettingsGlossary")}
            showSeparator
          />
          <SettingsNavRow
            icon={Shield}
            label="Permissions"
            subtitle="What we ask for, how we use it, and why"
            onPress={() => openDestination("SettingsPermissions")}
            showSeparator
          />
          <SettingsNavRow
            icon={Compass}
            label="Tours"
            subtitle={model.toursSubtitle}
            onPress={() => openDestination("SettingsTours")}
            showSeparator
          />
          <SettingsNavRow
            icon={MessageSquareText}
            label="Send feedback"
            subtitle="Bugs, ideas, and enhancements"
            onPress={() => openDestination("SettingsFeedback")}
            showSeparator={model.showLegal}
          />
          {model.showLegal ? (
            <>
              <SettingsNavRow
                icon={FileText}
                label="Terms"
                subtitle="The rules for using Dime"
                onPress={model.openTerms}
                showSeparator
              />
              <SettingsNavRow
                icon={Lock}
                label="Privacy Policy"
                subtitle="What we collect and why"
                onPress={model.openPrivacy}
              />
            </>
          ) : null}
        </View>
      </SettingsSection>

      <View style={styles.signOutWrap}>
        <Button
          title="Sign out"
          variant="danger"
          loading={model.signOutLoading}
          disabled={model.signOutLoading}
          onPress={model.onSignOut}
        />
        <Text style={styles.versionLabel}>{VERSION_LABEL}</Text>
      </View>

      <ConfirmModal
        {...model.signOutConfirmModalProps}
        title="Sign out?"
        cancelLabel="Cancel"
        confirmLabel="Sign out"
        confirmTone="danger"
      />
    </View>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  root: {
    gap: SETTINGS_SECTION_GAP,
  },
  accountInner: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xs,
  },
  preferencesInner: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xs,
  },
  signOutWrap: {
    marginTop: spacing.sm,
    gap: spacing.md,
  },
  versionLabel: {
    textAlign: "center",
    fontFamily: fontFamilies.regular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkSoft,
  },
}));
