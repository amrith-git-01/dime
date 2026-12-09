import { getDeviceIanaTimezone } from "@/utils/deviceTimezone";

import { getCountry } from "./countries";
import {
  canonicalLocale,
  getDeviceLocale,
  normalizeLocale,
  regionOfLocale,
} from "./locale";
import { canonicalTimeZone } from "./timeZones";

export type DetectedRegion = {
  /** BCP 47 tag the server stores, e.g. "en-GB". */
  locale: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  /** ISO 4217 default of the country. */
  currency: string;
  /** IANA zone id. */
  timeZone: string;
};

const LAST_RESORT_COUNTRY = "US";

/**
 * Zones that name one country without doubt, for a locale with no region ("en", "es"). Zones shared
 * by several countries are left out on purpose: a wrong guess is worse than the fallback.
 */
const ZONE_COUNTRY: Readonly<Record<string, string>> = {
  "Asia/Kolkata": "IN",
  "Asia/Colombo": "LK",
  "Asia/Dhaka": "BD",
  "Asia/Kathmandu": "NP",
  "Asia/Karachi": "PK",
  "Asia/Dubai": "AE",
  "Asia/Riyadh": "SA",
  "Asia/Singapore": "SG",
  "Asia/Kuala_Lumpur": "MY",
  "Asia/Jakarta": "ID",
  "Asia/Manila": "PH",
  "Asia/Bangkok": "TH",
  "Asia/Ho_Chi_Minh": "VN",
  "Asia/Hong_Kong": "HK",
  "Asia/Shanghai": "CN",
  "Asia/Taipei": "TW",
  "Asia/Seoul": "KR",
  "Asia/Tokyo": "JP",
  "Asia/Jerusalem": "IL",
  "Europe/London": "GB",
  "Europe/Dublin": "IE",
  "Europe/Paris": "FR",
  "Europe/Berlin": "DE",
  "Europe/Madrid": "ES",
  "Europe/Rome": "IT",
  "Europe/Amsterdam": "NL",
  "Europe/Brussels": "BE",
  "Europe/Lisbon": "PT",
  "Europe/Zurich": "CH",
  "Europe/Vienna": "AT",
  "Europe/Stockholm": "SE",
  "Europe/Oslo": "NO",
  "Europe/Copenhagen": "DK",
  "Europe/Helsinki": "FI",
  "Europe/Warsaw": "PL",
  "Europe/Prague": "CZ",
  "Europe/Athens": "GR",
  "Europe/Istanbul": "TR",
  "Europe/Kyiv": "UA",
  "Europe/Moscow": "RU",
  "Africa/Lagos": "NG",
  "Africa/Nairobi": "KE",
  "Africa/Johannesburg": "ZA",
  "Africa/Cairo": "EG",
  "America/New_York": "US",
  "America/Chicago": "US",
  "America/Denver": "US",
  "America/Los_Angeles": "US",
  "America/Toronto": "CA",
  "America/Vancouver": "CA",
  "America/Mexico_City": "MX",
  "America/Sao_Paulo": "BR",
  "America/Argentina/Buenos_Aires": "AR",
  "America/Bogota": "CO",
  "America/Santiago": "CL",
  "America/Lima": "PE",
  "Australia/Sydney": "AU",
  "Australia/Melbourne": "AU",
  "Australia/Perth": "AU",
  "Pacific/Auckland": "NZ",
};

/** A country we list: the locale's region when known, else the one the time zone names, else the US. */
export function detectCountry(locale: string, timeZone: string): string {
  const fromLocale = regionOfLocale(locale);
  if (fromLocale && getCountry(fromLocale)) {
    return fromLocale;
  }
  return ZONE_COUNTRY[canonicalTimeZone(timeZone)] ?? LAST_RESORT_COUNTRY;
}

/**
 * What to prefill on the Setup screen. The locale and zone come from the device (pass them in tests);
 * the country follows the locale, then the zone; the currency is the country's default.
 */
export function detectRegion(
  input: { locale?: string | null; timeZone?: string | null } = {},
): DetectedRegion {
  const rawLocale = normalizeLocale(input.locale) || getDeviceLocale();
  const timeZone = canonicalTimeZone(input.timeZone) || canonicalTimeZone(getDeviceIanaTimezone());
  const country = detectCountry(rawLocale, timeZone);
  return {
    locale: canonicalLocale(rawLocale) ?? "en-US",
    country,
    currency: getCountry(country)?.currency ?? "USD",
    timeZone,
  };
}
