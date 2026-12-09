import {
  useNavigation,
  useRoute,
  type ParamListBase,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef } from "react";
import { Keyboard } from "react-native";

import type {
  RegionPickerKind,
  RegionPickerOrigin,
  RegionReturnParams,
} from "@/navigation/types";

export type UseRegionPickerOptions = {
  /** The screen that hosts the fields: the picker page returns to it. */
  origin: RegionPickerOrigin;
  country: string;
  currency: string;
  timeZone: string;
  onCountryChange: (code: string) => void;
  /** Absent: a currency choice is not taken (Settings never changes the currency). */
  onCurrencyChange?: (code: string) => void;
  onTimeZoneChange: (id: string) => void;
};

/**
 * Opens the Country / Currency / Time zone picker pages from a form screen, and applies the choice
 * the page hands back. The form is the screen that hosts it (profile setup, Settings -> Account):
 * the page returns with `popTo(form, { regionPick }, { merge: true })`, and this hook applies that
 * param once and clears it.
 */
export function useRegionPicker({
  origin,
  country,
  currency,
  timeZone,
  onCountryChange,
  onCurrencyChange,
  onTimeZoneChange,
}: UseRegionPickerOptions): (kind: RegionPickerKind) => void {
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  const route = useRoute();
  const pick = (route.params as RegionReturnParams)?.regionPick;
  const appliedNonce = useRef<number | null>(null);

  useEffect(() => {
    if (!pick || appliedNonce.current === pick.nonce) {
      return;
    }
    appliedNonce.current = pick.nonce;
    if (pick.kind === "country") {
      onCountryChange(pick.value);
    } else if (pick.kind === "currency") {
      onCurrencyChange?.(pick.value);
    } else {
      onTimeZoneChange(pick.value);
    }
    navigation.setParams({ regionPick: undefined });
  }, [pick, navigation, onCountryChange, onCurrencyChange, onTimeZoneChange]);

  return useCallback(
    (kind: RegionPickerKind) => {
      // A focused Name field keeps the keyboard up over the page it hands over to.
      Keyboard.dismiss();
      const selected =
        kind === "country" ? country : kind === "currency" ? currency : timeZone;
      navigation.navigate("RegionPicker", {
        kind,
        selected,
        origin,
      });
    },
    [country, currency, timeZone, navigation, origin],
  );
}
