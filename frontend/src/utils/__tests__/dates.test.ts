import { format } from "date-fns";

import { setStoredTimezone } from "../clockZone";
import { MIN_TRANSACTION_DATE, dayRangeIso, maxTransactionDate, monthRangeIso } from "../dates";

describe("monthRangeIso", () => {
  it("returns a half-open range ending at the next month start", () => {
    const { from, to } = monthRangeIso(2026, 7);
    expect(new Date(from).getTime()).toBe(new Date(2026, 7, 1).getTime());
    expect(new Date(to).getTime()).toBe(new Date(2026, 8, 1).getTime());
  });

  it("rolls December into January of the next year", () => {
    const { to } = monthRangeIso(2026, 11);
    expect(new Date(to).getTime()).toBe(new Date(2027, 0, 1).getTime());
  });
});

describe("dayRangeIso", () => {
  it("covers exactly one local day as [from, to)", () => {
    const { from, to } = dayRangeIso("2026-08-15");
    expect(new Date(from).getTime()).toBe(new Date(2026, 7, 15).getTime());
    expect(new Date(to).getTime()).toBe(new Date(2026, 7, 16).getTime());
  });
});

describe("maxTransactionDate", () => {
  const lastDay = (now: Date) => format(maxTransactionDate(now), "yyyy-MM-dd");

  it("is today plus 2 calendar months", () => {
    expect(lastDay(new Date(2026, 9, 20, 13, 30))).toBe("2026-12-20");
  });

  it("clamps to the end of the month, like the server (30 Nov -> 30 Jan, 31 Dec -> 28/29 Feb, 31 Aug -> 31 Oct)", () => {
    expect(lastDay(new Date(2026, 10, 30))).toBe("2027-01-30");
    expect(lastDay(new Date(2026, 11, 31))).toBe("2027-02-28");
    expect(lastDay(new Date(2027, 11, 31))).toBe("2028-02-29");
    expect(lastDay(new Date(2026, 7, 31))).toBe("2026-10-31");
  });

  it("includes the whole last day, whatever the time of day now is", () => {
    const max = maxTransactionDate(new Date(2026, 9, 20, 23, 59));
    expect(max.getHours()).toBe(23);
    expect(max.getMinutes()).toBe(59);
  });

  it("the earliest date is 1 Jan 2000", () => {
    expect(format(MIN_TRANSACTION_DATE, "yyyy-MM-dd")).toBe("2000-01-01");
  });
});

describe("maxTransactionDate in the stored timezone", () => {
  afterEach(() => setStoredTimezone(null));
  const lastDay = (now: Date) => format(maxTransactionDate(now), "yyyy-MM-dd");

  it("counts from today in the stored timezone, not the device's", () => {
    // 11:00 UTC on 31 Dec 2026: still the 31st in Pago Pago (UTC-11), already 1 Jan in Kiritimati (UTC+14).
    const now = new Date("2026-12-31T11:00:00Z");
    setStoredTimezone("Pacific/Pago_Pago");
    expect(lastDay(now)).toBe("2027-02-28");
    setStoredTimezone("Pacific/Kiritimati");
    expect(lastDay(now)).toBe("2027-03-01");
  });
});
