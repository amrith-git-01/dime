import { useCallback, useState } from "react";

import { getCountry } from "@/lib/region";

export type RegionValues = {
  /** ISO 3166-1 alpha-2. */
  country: string;
  /** ISO 4217. */
  currency: string;
  /** IANA zone id. */
  timeZone: string;
};

export type UseRegionDraftOptions = {
  /**
   * True when the currency should follow the country until it is picked by hand (profile setup).
   * False when the currency is already a stored choice (Settings): changing the country then
   * leaves it alone.
   */
  followCountry: boolean;
};

/**
 * The three region choices of profile setup and Settings -> Account, edited together. Picking a
 * country moves the currency to that country's default, unless the currency was picked by hand
 * (or `followCountry` is off).
 */
export function useRegionDraft(
  initial: RegionValues,
  { followCountry }: UseRegionDraftOptions,
) {
  const [values, setValues] = useState<RegionValues>(initial);
  const [currencyPicked, setCurrencyPicked] = useState(!followCountry);

  const setCountry = useCallback(
    (code: string) => {
      setValues((current) => ({
        ...current,
        country: code,
        currency: currencyPicked
          ? current.currency
          : (getCountry(code)?.currency ?? current.currency),
      }));
    },
    [currencyPicked],
  );

  const setCurrency = useCallback((code: string) => {
    setCurrencyPicked(true);
    setValues((current) => ({ ...current, currency: code }));
  }, []);

  const setTimeZone = useCallback((id: string) => {
    setValues((current) => ({ ...current, timeZone: id }));
  }, []);

  /** Back to `next` (a saved profile, or "Clear" in Settings); the currency counts as chosen when `followCountry` is off. */
  const reset = useCallback(
    (next: RegionValues) => {
      setValues(next);
      setCurrencyPicked(!followCountry);
    },
    [followCountry],
  );

  return { ...values, setCountry, setCurrency, setTimeZone, reset };
}
