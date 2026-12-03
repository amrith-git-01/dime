import { format, parse, startOfDay } from "date-fns";

import { getDeviceIanaTimezone } from "./deviceTimezone";

/**
 * The timezone "today" is read in. The server decides what is scheduled, and how far ahead a transaction may be dated, in the
 * user's STORED timezone (the one the device reported at its last sync), so the app reads today the same way. Until the settings
 * are known (and for a stored name this runtime cannot use) it falls back to the device's own zone.
 */

let storedZone: string | null = null;

function usable(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Remembers the user's stored timezone (from settings); `null` or an unknown name goes back to the device's zone. */
export function setStoredTimezone(zone: string | null | undefined): void {
  storedZone = typeof zone === "string" && zone.trim() !== "" && usable(zone) ? zone : null;
}

/** The IANA zone "today" is read in. */
export function clockTimezone(): string {
  return storedZone ?? getDeviceIanaTimezone();
}

interface ZoneParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function zoneParts(zone: string, at: Date): ZoneParts {
  const out: Record<string, number> = {};
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  for (const p of parts) {
    if (p.type !== "literal") {
      out[p.type] = Number(p.value);
    }
  }
  return {
    year: out.year ?? 1970,
    month: out.month ?? 1,
    day: out.day ?? 1,
    hour: (out.hour ?? 0) % 24,
    minute: out.minute ?? 0,
    second: out.second ?? 0,
  };
}

/** Whether the clock zone is the device's own (then plain local-time formatting is exact and cheaper). */
function isDeviceZone(zone: string): boolean {
  return zone === getDeviceIanaTimezone();
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** The calendar day (`yyyy-MM-dd`) of an instant in the clock zone: the server's `local_date` rule. With no argument, today. */
export function clockDayKey(at: Date = new Date()): string {
  const zone = clockTimezone();
  if (isDeviceZone(zone)) {
    return format(at, "yyyy-MM-dd");
  }
  try {
    const p = zoneParts(zone, at);
    return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
  } catch {
    return format(at, "yyyy-MM-dd");
  }
}

/** The clock zone's today as a device-local date at 00:00 (what date arithmetic and the pickers work on). */
export function clockToday(now: Date = new Date()): Date {
  return startOfDay(parse(clockDayKey(now), "yyyy-MM-dd", new Date()));
}

/** Milliseconds until the next midnight in the clock zone (at least one second). */
export function msUntilClockMidnight(now: Date = new Date()): number {
  const zone = clockTimezone();
  let sinceMidnight: number;
  try {
    const p = isDeviceZone(zone)
      ? { hour: now.getHours(), minute: now.getMinutes(), second: now.getSeconds() }
      : zoneParts(zone, now);
    sinceMidnight = ((p.hour * 60 + p.minute) * 60 + p.second) * 1000 + now.getMilliseconds();
  } catch {
    sinceMidnight = 0;
  }
  return Math.max(1000, 86_400_000 - sinceMidnight);
}
