import { ChevronRight } from "lucide-react-native";
import { useEffect } from "react";
import { InteractionManager, Pressable, StyleSheet, Text, View } from "react-native";

import { radius, spacing } from "@/constants";
import { fontFamilies } from "@/constants/fonts";
import { useRegionPicker } from "@/features/profile/hooks/useRegionPicker";
import { triggerHaptic } from "@/lib/haptics/nativeHaptics";
import {
  currencyLabel,
  describeTimeZone,
  getCountry,
  getCurrency,
  prewarmTimeZoneOffsets,
} from "@/lib/region";
import type { RegionPickerOrigin } from "@/navigation/types";
import { createThemedStyles, useTheme } from "@/theme";

/** Setup: the currency is picked here, once. */
export const CURRENCY_NOTE = "Pick carefully: your currency can't be changed later.";
/** Settings: the currency is shown, not editable. */
export const CURRENCY_LOCKED_NOTE = "Set when you joined. It can't be changed.";

export type RegionFieldsProps = {
  /** The screen the fields sit on; a picker page returns to it. */
  origin: RegionPickerOrigin;
  /** ISO 3166-1 alpha-2. */
  country: string;
  /** ISO 4217. */
  currency: string;
  /** IANA zone id. */
  timeZone: string;
  disabled?: boolean;
  onCountryChange: (code: string) => void;
  /** Not needed (and ignored) when `currencyLocked`. */
  onCurrencyChange?: (code: string) => void;
  onTimeZoneChange: (id: string) => void;
  /**
   * Settings: the currency row is a plain read-only row (no chevron, no list) with a note that it
   * cannot be changed. Setup leaves it off: the currency is chosen there, once.
   */
  currencyLocked?: boolean;
};

type RowProps = {
  label: string;
  value: string;
  disabled: boolean;
  showSeparator: boolean;
  /** Absent = a read-only row. */
  onPress?: () => void;
};

function RegionRow({ label, value, disabled, showSeparator, onPress }: RowProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  if (!onPress) {
    return (
      <View>
        <View accessible accessibilityLabel={`${label}, ${value}`} style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>{label}</Text>
            <Text style={styles.rowValue}>{value}</Text>
          </View>
        </View>
        {showSeparator ? <View style={styles.separator} /> : null}
      </View>
    );
  }
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${value}`}
        accessibilityHint="Opens a page to search and choose from"
        disabled={disabled}
        onPress={() => {
          void triggerHaptic();
          onPress();
        }}
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      >
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>{label}</Text>
          <Text style={styles.rowValue}>{value}</Text>
        </View>
        <ChevronRight size={20} color={colors.inkFaint} strokeWidth={2} />
      </Pressable>
      {showSeparator ? <View style={styles.separator} /> : null}
    </View>
  );
}

/**
 * One grouped card with Country, Currency and Time zone: each row shows the current value, opens a
 * searchable picker page (a screen of the same stack) and takes the choice back when it returns. Used by profile setup and Settings -> Account, so the host must be a stack screen. In
 * Settings the currency row is read-only (`currencyLocked`): it is chosen once, on Setup. The note
 * under the card says so.
 */
export function RegionFields({
  origin,
  country,
  currency,
  timeZone,
  disabled = false,
  onCountryChange,
  onCurrencyChange,
  onTimeZoneChange,
  currencyLocked = false,
}: RegionFieldsProps) {
  const styles = useStyles();
  const openPicker = useRegionPicker({
    origin,
    country,
    currency,
    timeZone,
    onCountryChange,
    // Settings never changes the currency, whatever comes back.
    onCurrencyChange: currencyLocked ? undefined : onCurrencyChange,
    onTimeZoneChange,
  });

  // ~400 zone offsets are slow to work out on a phone: do it once the screen has settled, so the
  // time-zone page opens at once (the offsets are cached for the hour).
  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => prewarmTimeZoneOffsets());
    return () => task.cancel();
  }, []);

  const countryValue = getCountry(country)?.name ?? country;
  const currencyInfo = getCurrency(currency);
  const currencyValue = currencyInfo ? currencyLabel(currencyInfo) : currency;
  const timeZoneValue = describeTimeZone(timeZone).label;

  return (
    <View style={styles.wrap}>
      <View style={styles.group}>
        <RegionRow
          label="Country"
          value={countryValue}
          disabled={disabled}
          showSeparator
          onPress={() => openPicker("country")}
        />
        <RegionRow
          label="Currency"
          value={currencyValue}
          disabled={disabled}
          showSeparator
          onPress={currencyLocked ? undefined : () => openPicker("currency")}
        />
        <RegionRow
          label="Time zone"
          value={timeZoneValue}
          disabled={disabled}
          showSeparator={false}
          onPress={() => openPicker("timeZone")}
        />
      </View>
      <Text style={styles.note}>
        {currencyLocked ? CURRENCY_LOCKED_NOTE : CURRENCY_NOTE}
      </Text>
    </View>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  wrap: {
    gap: spacing.sm,
  },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 60,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  rowPressed: {
    backgroundColor: colors.surfaceSunken,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowLabel: {
    fontFamily: fontFamilies.regular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkSoft,
  },
  rowValue: {
    fontFamily: fontFamilies.medium,
    fontSize: 16,
    lineHeight: 22,
    color: colors.ink,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
    marginLeft: spacing.lg,
  },
  note: {
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
    paddingHorizontal: spacing.xs,
  },
}));
