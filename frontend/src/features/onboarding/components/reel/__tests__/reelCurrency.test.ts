import {
  currencyForRegion,
  formatReelAmount,
  normalizeLocale,
  regionOfLocale,
  resolveReelMoney,
  scaleReelAmount,
} from "../reelCurrency";
import { buildReelStory } from "../reelStory";

const money = (locale: string) => resolveReelMoney(locale);
const format = (amount: number, locale: string, whole = false) =>
  formatReelAmount(amount, money(locale), { whole });

describe("locale parsing", () => {
  it("turns underscores into dashes and drops POSIX suffixes", () => {
    expect(normalizeLocale("en_GB")).toBe("en-GB");
    expect(normalizeLocale("en_US@calendar=gregorian")).toBe("en-US");
    expect(normalizeLocale("sr_RS_#Latn")).toBe("sr-RS");
    expect(normalizeLocale("de_DE.UTF-8")).toBe("de-DE");
    expect(normalizeLocale(undefined)).toBe("");
    expect(normalizeLocale(null)).toBe("");
  });

  it("finds the region subtag", () => {
    expect(regionOfLocale("en-GB")).toBe("GB");
    expect(regionOfLocale("zh-Hans-CN")).toBe("CN");
    expect(regionOfLocale("en")).toBeUndefined();
  });
});

describe("region to currency", () => {
  it.each([
    ["en-IN", "INR"],
    ["en_US", "USD"],
    ["en-GB", "GBP"],
    ["ja-JP", "JPY"],
    ["de-DE", "EUR"],
    ["fr-FR", "EUR"],
    ["es_ES", "EUR"],
    ["pt-PT", "EUR"],
  ])("%s uses %s", (locale, currency) => {
    expect(money(locale).currency).toBe(currency);
  });

  it("falls back to USD for any other region, or none", () => {
    expect(currencyForRegion("BR")).toBe("USD");
    expect(money("pt-BR").currency).toBe("USD");
    expect(money("zh-Hans-CN").currency).toBe("USD");
    expect(money("en").currency).toBe("USD");
  });

  it("falls back to en-IN (rupees) when there is no locale at all", () => {
    expect(resolveReelMoney("")).toEqual({ locale: "en-IN", currency: "INR" });
    expect(resolveReelMoney(null)).toEqual({ locale: "en-IN", currency: "INR" });
  });
});

describe("scaling", () => {
  it("applies the per-currency factor and rounds to the decimals asked", () => {
    expect(scaleReelAmount(250, "INR")).toBe(250);
    expect(scaleReelAmount(250, "USD")).toBe(12.5);
    expect(scaleReelAmount(45, "GBP")).toBe(1.8);
    expect(scaleReelAmount(250, "JPY")).toBe(500);
    expect(scaleReelAmount(7076, "USD", 0)).toBe(354);
  });
});

describe("formatting", () => {
  it("en-IN gives rupees with the current numbers", () => {
    const story = buildReelStory("INR");
    expect(format(story.MONTH_TOTAL, "en-IN", true)).toBe("₹18,620");
    expect(format(story.REEL_PAYEES.groceries.amount, "en-IN")).toBe("₹860");
    expect(format(story.MONTH_BUDGET, "en-IN", true)).toBe("₹30,000");
  });

  it("en-GB gives pounds with scaled numbers", () => {
    const story = buildReelStory(money("en-GB").currency);
    expect(format(story.REEL_PAYEES.taxi.amount, "en-GB")).toBe("£1.80");
    expect(format(story.MONTH_TOTAL, "en-GB", true)).toBe("£745");
    expect(format(story.MONTH_BUDGET, "en-GB", true)).toBe("£1,200");
  });

  it("ja-JP gives yen with no decimals", () => {
    const story = buildReelStory(money("ja-JP").currency);
    expect(format(story.REEL_PAYEES.taxi.amount, "ja-JP")).toMatch(
      /^[¥￥]90$/,
    );
    expect(format(story.MONTH_TOTAL, "ja-JP", true)).toMatch(
      /^[¥￥]37,240$/,
    );
  });

  it("an unknown region formats in dollars", () => {
    const story = buildReelStory(money("pt-BR").currency);
    expect(story.REEL_PAYEES.lunch.amount).toBe(12.5);
    expect(format(story.REEL_PAYEES.lunch.amount, "pt-BR")).toContain("$");
  });

  it("falls back to symbol plus digits when Intl fails", () => {
    const original = Intl.NumberFormat;
    const broken = jest.fn(() => {
      throw new RangeError("unsupported");
    });
    Object.defineProperty(Intl, "NumberFormat", {
      value: broken,
      configurable: true,
    });
    try {
      // A locale and currency no other test formats, so the formatter cache is cold.
      const euro = { locale: "xx-FALLBACK", currency: "EUR" } as const;
      expect(formatReelAmount(1234.5, euro)).toBe("€1,234.50");
      expect(formatReelAmount(1234.5, euro, { whole: true })).toBe("€1,235");
      expect(formatReelAmount(Number.NaN, euro, { whole: true })).toBe("€0");
    } finally {
      Object.defineProperty(Intl, "NumberFormat", {
        value: original,
        configurable: true,
      });
    }
  });
});
