import { COUNTRIES, getCountry } from "../countries";
import { CURRENCIES, currencyExponent, getCurrency } from "../currencies";
import { detectCountry, detectRegion } from "../detectRegion";
import { canonicalLocale, normalizeLocale, regionOfLocale } from "../locale";
import {
  canonicalTimeZone,
  describeTimeZone,
  isUsableTimeZone,
  prewarmTimeZoneOffsets,
  splitTimeZoneId,
  TIME_ZONE_IDS,
  timeZoneOffsetLabel,
  timeZoneOptions,
} from "../timeZones";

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

  it("gives the canonical tag the server stores, or null for a bad one", () => {
    expect(canonicalLocale("en_gb")).toBe("en-GB");
    expect(canonicalLocale("ja-JP")).toBe("ja-JP");
    expect(canonicalLocale("")).toBeNull();
    expect(canonicalLocale("not a locale")).toBeNull();
  });

  describe("when Intl.getCanonicalLocales is missing or throws", () => {
    const original = Intl.getCanonicalLocales;
    afterEach(() => {
      Intl.getCanonicalLocales = original;
    });

    it.each([
      ["is missing", undefined],
      [
        "throws",
        () => {
          throw new Error("not supported");
        },
      ],
    ])("keeps a tag of an ordinary shape as it is when the function %s", (_name, replacement) => {
      Intl.getCanonicalLocales = replacement as typeof Intl.getCanonicalLocales;
      expect(canonicalLocale("en_GB")).toBe("en-GB");
      expect(canonicalLocale("zh-Hans-CN")).toBe("zh-Hans-CN");
      expect(canonicalLocale("fil")).toBe("fil");
    });

    it("rejects anything that is not an ordinary tag (callers fall back to en-US)", () => {
      Intl.getCanonicalLocales = undefined as unknown as typeof Intl.getCanonicalLocales;
      expect(canonicalLocale("not a locale")).toBeNull();
      expect(canonicalLocale("e")).toBeNull();
      expect(canonicalLocale("en-")).toBeNull();
      expect(canonicalLocale("en-waytoolongsubtag")).toBeNull();
      expect(canonicalLocale("")).toBeNull();
    });
  });
});

describe("the reference lists", () => {
  it("every country's currency is a currency we list", () => {
    for (const country of COUNTRIES) {
      expect(getCurrency(country.currency)).toBeDefined();
    }
  });

  it("codes are unique and upper case", () => {
    expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(COUNTRIES.length);
    expect(new Set(CURRENCIES.map((c) => c.code)).size).toBe(CURRENCIES.length);
    for (const country of COUNTRIES) expect(country.code).toMatch(/^[A-Z]{2}$/);
    for (const currency of CURRENCIES) expect(currency.code).toMatch(/^[A-Z]{3}$/);
  });

  it("countries are sorted by name and found by code in any case", () => {
    const names = COUNTRIES.map((c) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
    expect(getCountry("gb")?.name).toBe("United Kingdom");
    expect(getCountry("ZZ")).toBeUndefined();
    expect(getCountry(null)).toBeUndefined();
  });

  it("knows the minor units (JPY 0, KWD 3, most 2) and defaults to 2", () => {
    expect(currencyExponent("JPY")).toBe(0);
    expect(currencyExponent("KRW")).toBe(0);
    expect(currencyExponent("KWD")).toBe(3);
    expect(currencyExponent("BHD")).toBe(3);
    expect(currencyExponent("INR")).toBe(2);
    expect(currencyExponent("GBP")).toBe(2);
    expect(currencyExponent("ZZZ")).toBe(2);
    expect(currencyExponent(null)).toBe(2);
  });

  it("the euro area uses the euro, and the big ones their own", () => {
    expect(getCountry("DE")?.currency).toBe("EUR");
    expect(getCountry("FR")?.currency).toBe("EUR");
    expect(getCountry("IN")?.currency).toBe("INR");
    expect(getCountry("US")?.currency).toBe("USD");
    expect(getCountry("JP")?.currency).toBe("JPY");
    expect(getCountry("AE")?.currency).toBe("AED");
  });
});

describe("time zones", () => {
  it("lists canonical ids that this runtime accepts", () => {
    expect(TIME_ZONE_IDS).toContain("Asia/Kolkata");
    expect(TIME_ZONE_IDS).toContain("Europe/London");
    expect(TIME_ZONE_IDS).toContain("UTC");
    expect(new Set(TIME_ZONE_IDS).size).toBe(TIME_ZONE_IDS.length);
    for (const id of ["Asia/Kolkata", "Europe/London", "America/New_York", "Pacific/Auckland"]) {
      expect(isUsableTimeZone(id)).toBe(true);
    }
    expect(isUsableTimeZone("Mars/Olympus")).toBe(false);
  });

  it("maps the names devices still report to the canonical id", () => {
    expect(canonicalTimeZone("Asia/Calcutta")).toBe("Asia/Kolkata");
    expect(canonicalTimeZone("Asia/Saigon")).toBe("Asia/Ho_Chi_Minh");
    expect(canonicalTimeZone("Europe/London")).toBe("Europe/London");
    expect(canonicalTimeZone("Somewhere/Else")).toBe("Somewhere/Else");
    expect(canonicalTimeZone(null)).toBe("");
  });

  it("reads a city and an area from the id", () => {
    expect(splitTimeZoneId("Asia/Kolkata")).toEqual({ city: "Kolkata", area: "Asia" });
    expect(splitTimeZoneId("America/Argentina/Buenos_Aires")).toEqual({
      city: "Buenos Aires",
      area: "America/Argentina",
    });
    expect(splitTimeZoneId("UTC")).toEqual({ city: "UTC", area: "" });
  });

  it("labels a zone with its current UTC offset when this runtime can say", () => {
    const winter = new Date("2026-01-15T12:00:00Z");
    const summer = new Date("2026-07-15T12:00:00Z");
    const label = describeTimeZone("Asia/Kolkata", winter).label;
    // Hermes on a device may not support `shortOffset`; then the label is the city alone.
    expect(["Kolkata", "Kolkata (UTC+5:30)"]).toContain(label);
    if (timeZoneOffsetLabel("Europe/London", summer)) {
      expect(describeTimeZone("Europe/London", winter).label).toBe("London (UTC)");
      expect(describeTimeZone("Europe/London", summer).label).toBe("London (UTC+1)");
      expect(describeTimeZone("UTC", winter).label).toBe("UTC");
    }
  });

  it("adds the zone in use to the options when it is not in the list", () => {
    const options = timeZoneOptions("Antarctica/Troll");
    expect(options.map((o) => o.id)).toContain("Antarctica/Troll");
    expect(timeZoneOptions().map((o) => o.id)).not.toContain("Antarctica/Troll");
  });
});

describe("detectRegion", () => {
  it("a UK device: GB, GBP, Europe/London, en-GB", () => {
    expect(detectRegion({ locale: "en-GB", timeZone: "Europe/London" })).toEqual({
      locale: "en-GB",
      country: "GB",
      currency: "GBP",
      timeZone: "Europe/London",
    });
  });

  it("a Japanese device: JPY", () => {
    const region = detectRegion({ locale: "ja_JP", timeZone: "Asia/Tokyo" });
    expect(region).toMatchObject({ locale: "ja-JP", country: "JP", currency: "JPY" });
  });

  it("an Indian device with an old zone name", () => {
    expect(detectRegion({ locale: "en-IN", timeZone: "Asia/Calcutta" })).toEqual({
      locale: "en-IN",
      country: "IN",
      currency: "INR",
      timeZone: "Asia/Kolkata",
    });
  });

  it("the locale's region wins over the zone (a Brit in Dubai)", () => {
    expect(detectRegion({ locale: "en-GB", timeZone: "Asia/Dubai" }).country).toBe("GB");
  });

  it("no region in the locale: the zone names the country when it is obvious", () => {
    expect(detectRegion({ locale: "en", timeZone: "Asia/Kolkata" })).toMatchObject({
      locale: "en",
      country: "IN",
      currency: "INR",
    });
    expect(detectRegion({ locale: "es", timeZone: "Europe/Madrid" }).country).toBe("ES");
  });

  it("no region and no obvious zone: the United States", () => {
    expect(detectRegion({ locale: "en", timeZone: "Atlantic/Azores" })).toMatchObject({
      country: "US",
      currency: "USD",
    });
    expect(detectCountry("en", "UTC")).toBe("US");
  });

  it("a region we do not list falls back through the zone", () => {
    expect(detectCountry("en-ZZ", "Europe/London")).toBe("GB");
  });

  it("with nothing given it asks the device and still answers with listed values", () => {
    const region = detectRegion();
    expect(getCountry(region.country)).toBeDefined();
    expect(getCurrency(region.currency)).toBeDefined();
    expect(canonicalLocale(region.locale)).toBe(region.locale);
    expect(region.timeZone.length).toBeGreaterThan(0);
  });
});

describe("time-zone offset cache", () => {
  it("works out each zone's offset once per hour", () => {
    const at = new Date("2031-03-01T10:15:00Z");
    const spy = jest.spyOn(Intl, "DateTimeFormat");
    try {
      prewarmTimeZoneOffsets(at);
      const afterPrewarm = spy.mock.calls.length;
      expect(afterPrewarm).toBeGreaterThan(100);
      timeZoneOffsetLabel("Asia/Kolkata", at);
      timeZoneOptions(null, at);
      expect(spy.mock.calls.length).toBe(afterPrewarm);
      // A new hour asks again.
      timeZoneOffsetLabel("Asia/Kolkata", new Date("2031-03-01T11:00:00Z"));
      expect(spy.mock.calls.length).toBe(afterPrewarm + 1);
    } finally {
      spy.mockRestore();
    }
  });
});
