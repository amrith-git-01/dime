import {
  addDays,
  addMonths,
  endOfDay,
  formatISO,
  parse,
  startOfDay,
  startOfMonth,
} from "date-fns";

import { clockToday } from "./clockZone";

/** How far ahead a transaction may be dated: this many calendar months after today (the server's rule). */
export const SCHEDULE_AHEAD_MONTHS = 2;

/** Nothing is dated before this (the server refuses earlier). */
export const MIN_TRANSACTION_DATE = new Date(2000, 0, 1);

/**
 * The last moment a transaction may be dated: the end of today plus 2 calendar months, clamped to the end of
 * the month (30 Nov -> 30 Jan, 31 Dec -> 28/29 Feb), like the server. Today is the user's stored timezone's today
 * (the server's clock for this rule), else the device's. The one bound every date picker uses.
 */
export function maxTransactionDate(now: Date = new Date()): Date {
  return endOfDay(addMonths(clockToday(now), SCHEDULE_AHEAD_MONTHS));
}

/** ISO range for a calendar month: half-open `[from, to)` where `to` is the next month's start. */
export function monthRangeIso(year: number, monthIndex0: number) {
  const start = startOfMonth(new Date(year, monthIndex0, 1));
  const nextMonthStart = addMonths(start, 1);
  return {
    from: formatISO(start),
    to: formatISO(nextMonthStart),
  };
}

/** ISO range for a local calendar day (`yyyy-MM-dd`): half-open `[from, to)`. */
export function dayRangeIso(dayKey: string) {
  const start = startOfDay(parse(dayKey, "yyyy-MM-dd", new Date()));
  return {
    from: formatISO(start),
    to: formatISO(addDays(start, 1)),
  };
}
