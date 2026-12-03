import { format } from "date-fns";

import {
  clockDayKey,
  clockTimezone,
  clockToday,
  msUntilClockMidnight,
  setStoredTimezone,
} from "../clockZone";
import { getDeviceIanaTimezone } from "../deviceTimezone";

/** 05:00 UTC on 1 Dec 2026: 18:00 on 30 Nov in Pago Pago (UTC-11), 19:00 on 1 Dec in Kiritimati (UTC+14). */
const INSTANT = new Date("2026-12-01T05:00:00Z");

afterEach(() => setStoredTimezone(null));

describe("clockZone", () => {
  it("reads the device day until a timezone is stored", () => {
    expect(clockTimezone()).toBe(getDeviceIanaTimezone());
    expect(clockDayKey(INSTANT)).toBe(format(INSTANT, "yyyy-MM-dd"));
  });

  it("reads the day in the stored timezone, the way the server does", () => {
    setStoredTimezone("Pacific/Pago_Pago");
    expect(clockTimezone()).toBe("Pacific/Pago_Pago");
    expect(clockDayKey(INSTANT)).toBe("2026-11-30");
    setStoredTimezone("Pacific/Kiritimati");
    expect(clockDayKey(INSTANT)).toBe("2026-12-01");
    expect(clockDayKey(new Date("2026-12-01T10:30:00Z"))).toBe("2026-12-02");
  });

  it("ignores a name this runtime does not know, and clears on null", () => {
    setStoredTimezone("Mars/Olympus_Mons");
    expect(clockTimezone()).toBe(getDeviceIanaTimezone());
    setStoredTimezone("Pacific/Pago_Pago");
    setStoredTimezone(null);
    expect(clockTimezone()).toBe(getDeviceIanaTimezone());
  });

  it("clockToday is that day at local midnight, for date arithmetic", () => {
    setStoredTimezone("Pacific/Pago_Pago");
    expect(format(clockToday(INSTANT), "yyyy-MM-dd HH:mm")).toBe("2026-11-30 00:00");
  });

  it("counts the time to the next midnight in the stored timezone", () => {
    setStoredTimezone("Pacific/Pago_Pago");
    expect(msUntilClockMidnight(INSTANT)).toBe(6 * 3_600_000);
  });
});
