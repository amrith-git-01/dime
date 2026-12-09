import {
  useNavigation,
  useRoute,
  type ParamListBase,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useMemo } from "react";

import { SearchList } from "@/components/ui";
import {
  COUNTRIES,
  CURRENCIES,
  currencyLabel,
  timeZoneOptions,
  type Country,
  type Currency,
  type TimeZoneOption,
} from "@/lib/region";
import type {
  RegionPickerKind,
  RegionPickerParams,
  RegionReturnParams,
} from "@/navigation/types";

/** Header title of each picker page. */
export const REGION_PICKER_TITLES: Record<RegionPickerKind, string> = {
  country: "Country",
  currency: "Currency",
  timeZone: "Time zone",
};

const countryKey = (country: Country) => country.code;
const countryLabel = (country: Country) => country.name;
const countrySecondary = (country: Country) => country.code;

const currencyKey = (currency: Currency) => currency.code;
const currencySecondary = (currency: Currency) =>
  currency.symbol === currency.code ? undefined : currency.symbol;

const zoneKey = (zone: TimeZoneOption) => zone.id;
const zoneLabel = (zone: TimeZoneOption) => zone.label;
const zoneSecondary = (zone: TimeZoneOption) => zone.area || undefined;
const zoneSearch = (zone: TimeZoneOption) => `${zone.city} ${zone.id} ${zone.offset}`;

/**
 * A full page to choose a country, a currency or a time zone (the stack header carries the title
 * and Back). It is registered in the root stack for profile setup and in the Main stack for
 * Settings -> Account; choosing a row pops back to that form with the choice as a param.
 */
export default function RegionPickerScreen() {
  const route = useRoute<RouteProp<{ RegionPicker: RegionPickerParams }, "RegionPicker">>();
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  const { kind, selected, origin } = route.params;

  // The ~400 zone rows are built only for the time-zone page.
  const zones = useMemo(
    () => (kind === "timeZone" ? timeZoneOptions(selected) : []),
    [kind, selected],
  );

  const choose = (value: string) => {
    const params: RegionReturnParams = {
      regionPick: { kind, value, nonce: Date.now() },
    };
    navigation.popTo(origin, params, { merge: true });
  };

  if (kind === "country") {
    return (
      <SearchList<Country>
        searchPlaceholder="Search countries"
        items={COUNTRIES}
        getKey={countryKey}
        getLabel={countryLabel}
        getSecondary={countrySecondary}
        selectedKey={selected}
        onSelect={(item) => choose(item.code)}
      />
    );
  }
  if (kind === "currency") {
    return (
      <SearchList<Currency>
        searchPlaceholder="Search currencies"
        items={CURRENCIES}
        getKey={currencyKey}
        getLabel={currencyLabel}
        getSecondary={currencySecondary}
        selectedKey={selected}
        onSelect={(item) => choose(item.code)}
      />
    );
  }
  return (
    <SearchList<TimeZoneOption>
      searchPlaceholder="Search cities"
      items={zones}
      getKey={zoneKey}
      getLabel={zoneLabel}
      getSecondary={zoneSecondary}
      getSearchText={zoneSearch}
      selectedKey={selected}
      onSelect={(item) => choose(item.id)}
    />
  );
}
