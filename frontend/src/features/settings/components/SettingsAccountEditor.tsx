import { memo } from "react";
import { StyleSheet, View } from "react-native";

import { ProfileAvatarEditor } from "@/components/profile/ProfileAvatarEditor";
import { TextField } from "@/components/ui";
import { RegionFields } from "@/features/profile/components";
import { NAME_MAX_LENGTH } from "@/features/profile/utils/validateName";

import {
  SETTINGS_ACCOUNT_AVATAR_SIZE,
  SETTINGS_ACCOUNT_REFRESH_FAB_SIZE,
  SETTINGS_ACCOUNT_REFRESH_ICON_SIZE,
} from "../constants/settingsTokens";
import { BentoEditorFooter } from "@/components/bento";
import { SettingsFormCard } from "./SettingsFormCard";

export type SettingsAccountEditorProps = {
  previewAvatarUrl: string;
  /** Whose avatar it is (the initials show when there is no picture). */
  avatarName: string;
  username: string;
  /** "Enter a name" while the edited name is not acceptable. */
  nameError?: string | null;
  email: string;
  onUsernameChange: (text: string) => void;
  /** ISO 3166-1 alpha-2. */
  country: string;
  /** ISO 4217. Shown read-only: it is chosen once, on the Setup screen. */
  currency: string;
  /** IANA zone id. */
  timeZone: string;
  onCountryChange: (code: string) => void;
  onTimeZoneChange: (id: string) => void;
  avatarBusy?: boolean;
  onRefreshRandomAvatar: () => void;
  saveLoading: boolean;
  saveDisabled: boolean;
  onClear: () => void;
  onSave: () => void;
};

export const SettingsAccountEditor = memo(function SettingsAccountEditor({
  previewAvatarUrl,
  avatarName,
  username,
  nameError = null,
  email,
  onUsernameChange,
  country,
  currency,
  timeZone,
  onCountryChange,
  onTimeZoneChange,
  avatarBusy = false,
  onRefreshRandomAvatar,
  saveLoading,
  saveDisabled,
  onClear,
  onSave,
}: SettingsAccountEditorProps) {
  return (
    <SettingsFormCard
      header={
        <View style={styles.headerInner}>
          <ProfileAvatarEditor
            avatarUrl={previewAvatarUrl}
            name={avatarName}
            avatarSize={SETTINGS_ACCOUNT_AVATAR_SIZE}
            refreshFabSize={SETTINGS_ACCOUNT_REFRESH_FAB_SIZE}
            refreshIconSize={SETTINGS_ACCOUNT_REFRESH_ICON_SIZE}
            disabled={avatarBusy || saveLoading}
            onRefreshRandom={onRefreshRandomAvatar}
          />
        </View>
      }
    >
      <TextField
        label="Name"
        placeholder="How you appear in the app"
        value={username}
        onChangeText={onUsernameChange}
        errorMessage={nameError}
        maxLength={NAME_MAX_LENGTH}
        autoCapitalize="words"
        autoCorrect={false}
        editable={!avatarBusy && !saveLoading}
      />

      <TextField label="Email" value={email} editable={false} />

      <RegionFields
        origin="SettingsAccount"
        country={country}
        currency={currency}
        timeZone={timeZone}
        disabled={avatarBusy || saveLoading}
        onCountryChange={onCountryChange}
        onTimeZoneChange={onTimeZoneChange}
        currencyLocked
      />

      <BentoEditorFooter
        onClear={onClear}
        onSave={onSave}
        saveTitle="Update"
        saveLoading={saveLoading}
        saveDisabled={saveDisabled}
        clearDisabled={avatarBusy || saveLoading}
      />
    </SettingsFormCard>
  );
});

const styles = StyleSheet.create({
  headerInner: {
    alignItems: "center",
    overflow: "visible",
  },
});
