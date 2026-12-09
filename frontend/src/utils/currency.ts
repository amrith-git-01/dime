import { currencyExponent, getCurrency } from "@/lib/region/currencies";

/**
 * Money formatting. The `formatInr*` functions keep their names and call sites but format in the
 * user's own currency and locale: a small module-level "money locale" is set from the profile
 * when it loads or changes (`setMoneyLocale`) and defaults to INR / en-IN, so an Indian user's
 * output is exactly what it always was. `formatMoney` is the explicit primitive.
 */

/** Narrow gap between ₹ and digits (tighter than a normal space). */
const INR_AMOUNT_SEPARATOR = " ";

export type MoneyLocale = {
  /** ISO 4217, e.g. "INR". */
  currency: string;
  /** BCP 47, e.g. "en-IN". */
  locale: string;
};

export const DEFAULT_MONEY_LOCALE: MoneyLocale = { currency: "INR", locale: "en-IN" };

let activeMoneyLocale: MoneyLocale = DEFAULT_MONEY_LOCALE;

/**
 * Sets the currency and locale every `formatInr*` call uses. Missing parts keep the defaults
 * (INR, en-IN), which is also what a user with no stored region gets.
 */
export function setMoneyLocale(next: Partial<MoneyLocale> | null | undefined): void {
  const currency = next?.currency?.trim().toUpperCase();
  const locale = next?.locale?.trim();
  activeMoneyLocale = {
    currency: currency || DEFAULT_MONEY_LOCALE.currency,
    locale: locale || DEFAULT_MONEY_LOCALE.locale,
  };
}

export function getMoneyLocale(): MoneyLocale {
  return activeMoneyLocale;
}

export type CurrencyTransactionType = "debit" | "credit";

export type FormatMoneyOptions = Partial<MoneyLocale> & {
  /** Drop the minor units ("£1,235"): hero numbers, chips, totals. */
  whole?: boolean;
};

const numberFormats = new Map<string, Intl.NumberFormat>();

function numberFormat(
  locale: string,
  digits: number,
  currency?: string,
): Intl.NumberFormat | null {
  const key = `${locale}|${currency ?? ""}|${digits}`;
  let format = numberFormats.get(key);
  if (!format) {
    try {
      format = new Intl.NumberFormat(locale, {
        ...(currency ? { style: "currency", currency } : {}),
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });
    } catch {
      return null;
    }
    numberFormats.set(key, format);
  }
  return format;
}

/** Digits with thousands separators and no locale data: the last resort when `Intl` cannot format. */
function plainNumber(n: number, digits: number): string {
  const fixed = Math.abs(n).toFixed(digits);
  const [whole = "0", fraction] = fixed.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${n < 0 ? "-" : ""}${grouped}${fraction ? `.${fraction}` : ""}`;
}

/**
 * An amount in a currency and locale: "£1,234.56", "¥1,235", "KWD 1,234.560". Minor units follow
 * the currency (JPY 0, KWD 3). INR is always shown the Indian way ("₹ 1,23,456.00") whatever the
 * locale, which is what the app has always done. `Intl` trouble falls back to symbol plus digits.
 */
export function formatMoney(
  amount: string | number,
  options: FormatMoneyOptions = {},
): string {
  const currency = (options.currency ?? activeMoneyLocale.currency).toUpperCase();
  const locale = options.locale ?? activeMoneyLocale.locale;
  const parsed = typeof amount === "string" ? Number.parseFloat(amount) : amount;
  const n = Number.isFinite(parsed) ? parsed : 0;
  const digits = options.whole ? 0 : currencyExponent(currency);

  if (currency === "INR") {
    const formatted = (numberFormat("en-IN", digits) ?? null)?.format(n) ?? plainNumber(n, digits);
    return `₹${INR_AMOUNT_SEPARATOR}${formatted}`;
  }
  const format = numberFormat(locale, digits, currency);
  if (format) {
    try {
      return format.format(n);
    } catch {
      // Fall through to the plain form.
    }
  }
  const symbol = getCurrency(currency)?.symbol ?? currency;
  const body = plainNumber(Math.abs(n), digits);
  return `${n < 0 ? "-" : ""}${symbol}${symbol.length > 1 ? INR_AMOUNT_SEPARATOR : ""}${body}`;
}

/** The bare sign of the active currency ("£", "₹"), for chart axes and empty amount fields. */
export function moneySymbol(options: Partial<MoneyLocale> = {}): string {
  const currency = (options.currency ?? activeMoneyLocale.currency).toUpperCase();
  const locale = options.locale ?? activeMoneyLocale.locale;
  if (currency === "INR") {
    return "₹";
  }
  const key = `${currency}|${locale}`;
  const cached = symbolCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const symbol = computeSymbol(currency, locale);
  symbolCache.set(key, symbol);
  return symbol;
}

/** One answer per currency and locale: chart axes ask for the symbol on every tick. */
const symbolCache = new Map<string, string>();

function computeSymbol(currency: string, locale: string): string {
  try {
    const part = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    })
      .formatToParts(0)
      .find((p) => p.type === "currency");
    if (part?.value) {
      return part.value;
    }
  } catch {
    // Use the table's hint.
  }
  return getCurrency(currency)?.symbol ?? currency;
}

export function formatInrAmount(
  amount: string | number,
  options?: { signed?: boolean; type?: CurrencyTransactionType },
): string {
  const base = formatMoney(amount);
  if (options?.signed && options.type === "credit") {
    return `+${base}`;
  }
  if (options?.signed && options.type === "debit") {
    return `-${base}`;
  }
  return base;
}

/** Whole units for hero / chips (no minor units). */
export function formatInrCompact(amount: string | number): string {
  return formatMoney(amount, { whole: true });
}

/** Rounds `value` to a whole number, or one decimal when it is not near one (and below 10). */
function axisNumber(value: number): string {
  return value >= 10 || Math.abs(value - Math.round(value)) < 0.05
    ? String(Math.round(value))
    : value.toFixed(1);
}

/** Short labels for narrow chart axes (e.g. ₹12k, ₹1.2L; £12k, £1.2M). The lakh "L" is only for INR. */
export function formatInrChartAxis(amount: number): string {
  const n = Math.abs(amount);
  const symbol = moneySymbol();
  if (!Number.isFinite(n) || n === 0) {
    return `${symbol}0`;
  }
  const lakh = activeMoneyLocale.currency === "INR";
  if (lakh && n >= 100_000) {
    return `${symbol}${axisNumber(n / 100_000)}L`;
  }
  if (!lakh && n >= 1_000_000) {
    return `${symbol}${axisNumber(n / 1_000_000)}M`;
  }
  if (n >= 1000) {
    return `${symbol}${axisNumber(n / 1000)}k`;
  }
  return `${symbol}${Math.round(n)}`;
}

/** Debit-style display: leading minus, whole units (for outflows on light surfaces). */
export function formatInrDebitCompact(amount: string | number): string {
  const n = typeof amount === "string" ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(n) || n === 0) {
    return formatMoney(0, { whole: true });
  }
  return `-${formatMoney(Math.abs(n), { whole: true })}`;
}

/**
 * Hero / tile amount: magnitude only (no leading minus), compact whole units.
 */
export function formatSpendMagnitude(amount: string | number): string {
  const n = typeof amount === "string" ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(n)) {
    return formatInrCompact(0);
  }
  return formatInrCompact(Math.abs(n));
}

/**
 * Net cash-flow display: signed compact ("+₹ 1,200" or "-₹ 800"); zero has no sign.
 */
export function formatNetDisplay(net: string | number): string {
  const n = typeof net === "string" ? Number.parseFloat(net) : net;
  if (!Number.isFinite(n)) {
    return formatInrCompact(0);
  }
  if (n === 0) {
    return formatInrCompact(0);
  }
  const sign = n > 0 ? "+" : "-";
  return `${sign}${formatInrCompact(Math.abs(n))}`;
}
