/**
 * Currency of the Welcome reel's story, taken from the device locale. Scoped to the reel on purpose:
 * it only knows five currencies and scales its rupee story to them. The locale helpers are shared
 * with profile setup (`@/lib/region`).
 */
import {
  FALLBACK_LOCALE,
  getDeviceLocale,
  normalizeLocale,
  regionOfLocale,
} from "@/lib/region";

export type ReelCurrency = "INR" | "USD" | "EUR" | "GBP" | "JPY";

export type ReelMoney = {
  /** BCP 47 tag, e.g. "en-GB". */
  locale: string;
  currency: ReelCurrency;
};

const FALLBACK_CURRENCY: ReelCurrency = "USD";

/** The story is written in rupees; each currency scales it to a believable local size. */
export const REEL_SCALE: Record<ReelCurrency, number> = {
  INR: 1,
  USD: 0.05,
  EUR: 0.05,
  GBP: 0.04,
  JPY: 2,
};

/** Decimals shown on individual payees (totals and the budget are always whole units). */
export const REEL_DECIMALS: Record<ReelCurrency, number> = {
  INR: 0,
  USD: 2,
  EUR: 2,
  GBP: 2,
  JPY: 0,
};

const SYMBOLS: Record<ReelCurrency, string> = {
  INR: "₹",
  USD: "$",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
};

/** Euro-area members plus the microstates that use the euro. */
const EURO_REGIONS: ReadonlySet<string> = new Set([
  "AT", "BE", "BG", "HR", "CY", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV", "LT", "LU",
  "MT", "NL", "PT", "SK", "SI", "ES", "AD", "MC", "SM", "VA",
]);

export function currencyForRegion(region: string | undefined): ReelCurrency {
  switch (region) {
    case "IN":
      return "INR";
    case "US":
      return "USD";
    case "GB":
      return "GBP";
    case "JP":
      return "JPY";
    default:
      return region && EURO_REGIONS.has(region) ? "EUR" : FALLBACK_CURRENCY;
  }
}

/** Locale and currency for a locale tag (any of "en_GB", "en-GB"); empty input uses the fallback locale. */
export function resolveReelMoney(rawLocale: string | null | undefined): ReelMoney {
  const locale = normalizeLocale(rawLocale) || FALLBACK_LOCALE;
  return { locale, currency: currencyForRegion(regionOfLocale(locale)) };
}

export function getDeviceReelMoney(): ReelMoney {
  return resolveReelMoney(getDeviceLocale());
}

/** Bare currency sign, for the empty amount field. */
export function reelCurrencySymbol(currency: ReelCurrency): string {
  return SYMBOLS[currency];
}

/** Scales a rupee amount to the currency and rounds it to `decimals` places. */
export function scaleReelAmount(
  rupees: number,
  currency: ReelCurrency,
  decimals: number = REEL_DECIMALS[currency],
): number {
  const factor = 10 ** decimals;
  return Math.round(rupees * REEL_SCALE[currency] * factor) / factor;
}

const formatters = new Map<string, Intl.NumberFormat>();

function getFormatter({ locale, currency }: ReelMoney, digits: number) {
  const key = `${locale}|${currency}|${digits}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    formatters.set(key, formatter);
  }
  return formatter;
}

function fallbackFormat(amount: number, currency: ReelCurrency, digits: number) {
  const fixed = Math.abs(amount).toFixed(digits);
  const [whole, fraction] = fixed.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const sign = amount < 0 ? "-" : "";
  return `${sign}${SYMBOLS[currency]}${grouped}${fraction ? `.${fraction}` : ""}`;
}

/**
 * Formats a story amount in the locale's currency. `whole` drops the decimals (hero numbers, totals
 * and the budget); otherwise the currency's payee decimals are shown. Hermes' `Intl` support on
 * low-end Android is not verified, so any failure falls back to symbol plus digits.
 */
export function formatReelAmount(
  amount: number,
  money: ReelMoney,
  options: { whole?: boolean } = {},
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const digits = options.whole ? 0 : REEL_DECIMALS[money.currency];
  try {
    return getFormatter(money, digits).format(safe);
  } catch {
    return fallbackFormat(safe, money.currency, digits);
  }
}
