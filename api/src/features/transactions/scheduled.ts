/**
 * Scheduled transactions: a row whose local date (the user's timezone) is after the user's local today. It counts nowhere (no list,
 * total, budget, alert, insight, digest, agent answer, payback candidate or reminder match) until its day arrives, and cannot be
 * linked or used to settle a reminder. `ledger.ts` is where the aggregates apply the rule; this file holds the shared SQL.
 */

/** SQLite offset modifier for rows the local-date backfill has not reached yet: they are placed in IST. */
export const IST_OFFSET_SQL = "'+330 minutes'";

/**
 * SQL: the row's day is today or earlier, i.e. it is NOT scheduled. `todaySql` is an SQL expression for the user's local today
 * (`YYYY-MM-DD`, usually a bound `?`), `alias` the transactions table alias.
 */
export const notScheduledSql = (todaySql: string, off: string = IST_OFFSET_SQL, alias = 't'): string =>
  `COALESCE(${alias}.local_date, date(${alias}.transaction_at, ${off})) <= ${todaySql}`;

/** The same rule in TypeScript for a row already read: `localDate` after `today` (both `YYYY-MM-DD`). */
export const isScheduled = (localDate: string | null | undefined, today: string): boolean => Boolean(localDate) && (localDate as string) > today;

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** `YYYY-MM-DD` as "5 Dec" (the day the app shows for a scheduled row). */
export function shortDateLabel(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  return `${d ?? 0} ${MONTHS_SHORT[(m ?? 1) - 1] ?? ''}`;
}

/** The 422 message for linking a scheduled row (to a payback, a reminder or a recurring item). */
export const scheduledLinkMessage = (day: string): string => `That transaction is scheduled for ${shortDateLabel(day)}; link it once it happens.`;
