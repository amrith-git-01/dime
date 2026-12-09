import {
  DEFAULT_MONEY_LOCALE,
  formatInrAmount,
  formatInrChartAxis,
  formatInrCompact,
  formatInrDebitCompact,
  formatMoney,
  formatNetDisplay,
  formatSpendMagnitude,
  getMoneyLocale,
  moneySymbol,
  setMoneyLocale,
} from "../currency";

const NARROW = " ";

afterEach(() => setMoneyLocale(null));

describe("money locale", () => {
  it("is INR / en-IN until something sets it, and goes back with null or blanks", () => {
    expect(getMoneyLocale()).toEqual(DEFAULT_MONEY_LOCALE);
    setMoneyLocale({ currency: "gbp", locale: "en-GB" });
    expect(getMoneyLocale()).toEqual({ currency: "GBP", locale: "en-GB" });
    setMoneyLocale({ currency: " ", locale: undefined });
    expect(getMoneyLocale()).toEqual(DEFAULT_MONEY_LOCALE);
    setMoneyLocale({ currency: "USD" });
    expect(getMoneyLocale()).toEqual({ currency: "USD", locale: "en-IN" });
  });
});

describe("INR output is unchanged for Indian users", () => {
  it("formatInrAmount: two decimals, Indian grouping, narrow gap after the sign", () => {
    expect(formatInrAmount(1234.5)).toBe(`₹${NARROW}1,234.50`);
    expect(formatInrAmount("1234567.891")).toBe(`₹${NARROW}12,34,567.89`);
    expect(formatInrAmount(0)).toBe(`₹${NARROW}0.00`);
    expect(formatInrAmount("abc")).toBe(`₹${NARROW}0.00`);
    expect(formatInrAmount(Number.NaN)).toBe(`₹${NARROW}0.00`);
  });

  it("formatInrAmount: signed", () => {
    expect(formatInrAmount(10, { signed: true, type: "credit" })).toBe(`+₹${NARROW}10.00`);
    expect(formatInrAmount(10, { signed: true, type: "debit" })).toBe(`-₹${NARROW}10.00`);
    expect(formatInrAmount(10, { signed: true })).toBe(`₹${NARROW}10.00`);
  });

  it("compact, debit, magnitude and net", () => {
    expect(formatInrCompact(1234.56)).toBe(`₹${NARROW}1,235`);
    expect(formatInrCompact("x")).toBe(`₹${NARROW}0`);
    expect(formatInrDebitCompact(800)).toBe(`-₹${NARROW}800`);
    expect(formatInrDebitCompact(-800)).toBe(`-₹${NARROW}800`);
    expect(formatInrDebitCompact(0)).toBe(`₹${NARROW}0`);
    expect(formatSpendMagnitude(-1500)).toBe(`₹${NARROW}1,500`);
    expect(formatNetDisplay(1200)).toBe(`+₹${NARROW}1,200`);
    expect(formatNetDisplay(-800)).toBe(`-₹${NARROW}800`);
    expect(formatNetDisplay(0)).toBe(`₹${NARROW}0`);
  });

  it("chart axis keeps k and the lakh L", () => {
    expect(formatInrChartAxis(0)).toBe("₹0");
    expect(formatInrChartAxis(Number.NaN)).toBe("₹0");
    expect(formatInrChartAxis(750)).toBe("₹750");
    expect(formatInrChartAxis(1200)).toBe("₹1.2k");
    expect(formatInrChartAxis(12000)).toBe("₹12k");
    expect(formatInrChartAxis(120000)).toBe("₹1.2L");
    expect(formatInrChartAxis(2500000)).toBe("₹25L");
    expect(formatInrChartAxis(-120000)).toBe("₹1.2L");
  });

  it("INR keeps the Indian way whatever the locale", () => {
    expect(formatMoney(1234567.5, { currency: "INR", locale: "en-US" })).toBe(`₹${NARROW}12,34,567.50`);
  });
});

describe("formatMoney in other currencies", () => {
  it("GBP: two decimals", () => {
    const text = formatMoney(1234.56, { currency: "GBP", locale: "en-GB" });
    expect(text).toContain("1,234.56");
    expect(text).toContain("£");
  });

  it("JPY: no decimals", () => {
    const text = formatMoney(1234.56, { currency: "JPY", locale: "ja-JP" });
    expect(text).toMatch(/1,235$/);
    expect(text).not.toContain(".");
  });

  it("KWD: three decimals", () => {
    const text = formatMoney(1234.5, { currency: "KWD", locale: "en-US" });
    expect(text).toContain("1,234.500");
  });

  it("whole drops the minor units, even for KWD", () => {
    expect(formatMoney(1234.56, { currency: "GBP", locale: "en-GB", whole: true })).toContain("1,235");
    expect(formatMoney(1234.567, { currency: "KWD", locale: "en-US", whole: true })).not.toContain(".");
  });

  it("uses the active money locale when none is given", () => {
    setMoneyLocale({ currency: "GBP", locale: "en-GB" });
    expect(formatMoney(5)).toContain("£");
    expect(formatInrAmount(5)).toContain("£");
    expect(formatInrAmount(5, { signed: true, type: "debit" })).toMatch(/^-.*£/);
    expect(formatInrCompact(1234)).toContain("1,234");
    expect(formatInrDebitCompact(10)).toMatch(/^-.*£/);
    expect(formatNetDisplay(10)).toMatch(/^\+.*£/);
  });

  it("an amount that is not a number reads as zero", () => {
    expect(formatMoney("nope", { currency: "USD", locale: "en-US" })).toContain("0.00");
  });

  it("an unknown currency code still formats", () => {
    expect(formatMoney(10, { currency: "XXX", locale: "en-US" })).toContain("10.00");
  });
});

describe("chart axis outside India", () => {
  it("uses k and M, never the lakh", () => {
    setMoneyLocale({ currency: "GBP", locale: "en-GB" });
    expect(formatInrChartAxis(0)).toBe("£0");
    expect(formatInrChartAxis(999)).toBe("£999");
    expect(formatInrChartAxis(12000)).toBe("£12k");
    expect(formatInrChartAxis(120000)).toBe("£120k");
    expect(formatInrChartAxis(1200000)).toBe("£1.2M");
    expect(formatInrChartAxis(25000000)).toBe("£25M");
  });

  it("moneySymbol gives the sign", () => {
    expect(moneySymbol()).toBe("₹");
    expect(moneySymbol({ currency: "GBP", locale: "en-GB" })).toBe("£");
    expect(moneySymbol({ currency: "JPY", locale: "ja-JP" })).toMatch(/[¥￥]/);
  });
});

describe("moneySymbol cache", () => {
  it("builds the formatter once per currency and locale", () => {
    const spy = jest.spyOn(Intl, "NumberFormat");
    try {
      const first = moneySymbol({ currency: "CHF", locale: "de-CH" });
      const calls = spy.mock.calls.length;
      expect(moneySymbol({ currency: "CHF", locale: "de-CH" })).toBe(first);
      expect(spy.mock.calls.length).toBe(calls);
    } finally {
      spy.mockRestore();
    }
  });
});
