import { format, parseISO } from "date-fns";

import { clockDayKey } from "@/utils/clockZone";

import type { TransactionRow } from "../types";

import { todayDayKey } from "./transactionsCalendar";

/**
 * Scheduled transactions: a row dated after the user's today counts nowhere (no list, total, budget or insight)
 * until its day. The server marks them (`scheduled`, `local_date`); this is the one client-side reading of it.
 */

type DatedRow = Pick<TransactionRow, "transaction_at"> &
  Partial<Pick<TransactionRow, "local_date" | "scheduled">>;

/** The row's calendar day (`yyyy-MM-dd`): the server's `local_date`, else the day of its instant in the user's timezone. */
export function rowLocalDay(row: DatedRow): string {
  return row.local_date ?? clockDayKey(parseISO(row.transaction_at));
}

/**
 * True while the row's day is after today. Read against the clock, not the stored flag, so a row cached
 * before its day does not stay "scheduled" after midnight; the flag only decides for a row with no day to read.
 */
export function isScheduledRow(row: DatedRow, now: Date = new Date()): boolean {
  if (row.local_date) {
    return row.local_date > todayDayKey(now);
  }
  return row.scheduled === true;
}

/** Soonest day first, then the earlier time. */
export function compareScheduledRows(a: DatedRow, b: DatedRow): number {
  const byDay = rowLocalDay(a).localeCompare(rowLocalDay(b));
  return byDay !== 0
    ? byDay
    : parseISO(a.transaction_at).getTime() - parseISO(b.transaction_at).getTime();
}

/** The calendar day (`yyyy-MM-dd`, in the user's timezone) of an instant when it is after today (a row saved with it is scheduled), else null. */
export function scheduledDayOfInstant(iso: string, now: Date = new Date()): string | null {
  const day = clockDayKey(parseISO(iso));
  return day > todayDayKey(now) ? day : null;
}

function dayDate(day: string): Date {
  return parseISO(`${day}T12:00:00`);
}

/** "Fri, 5 Dec": the day a scheduled row counts from. */
export function formatScheduledDay(day: string): string {
  return format(dayDate(day), "EEE, d MMM");
}

/** The hint under the date field when the picked day is after today. */
export function scheduledHint(day: string): string {
  return `Scheduled · counts from ${formatScheduledDay(day)}`;
}

/** The toast after saving a row dated ahead: "Scheduled for 5 Dec". */
export function scheduledToastMessage(day: string): string {
  return `Scheduled for ${format(dayDate(day), "d MMM")}`;
}
