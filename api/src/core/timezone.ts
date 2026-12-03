import { BadRequestError } from './errors';

/**
 * Calendar math in a named IANA timezone using only `Intl` (no date library, works in workerd).
 * Mirrors backend `features/transactions/time_bounds.py`, with one difference: ranges are returned
 * as UTC instants (`...Z`) instead of offset ISO strings; the instants are identical.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(tz, f);
  }
  return f;
}

/** Validated timezone name. Throws 400 (`Invalid timezone: 'x'`) like Python's `parse_tz` ValueError. */
export function parseTimezone(name: string): string {
  const stripped = name.trim();
  if (!stripped) throw new BadRequestError('Timezone is required');
  try {
    formatter(stripped);
  } catch {
    throw new BadRequestError(`Invalid timezone: '${name}'`);
  }
  return stripped;
}

export interface LocalDate {
  year: number;
  month: number; // 1-12
  day: number;
}

interface LocalParts extends LocalDate {
  hour: number;
  minute: number;
  second: number;
}

function partsAt(tz: string, utcMs: number): LocalParts {
  const out: Record<string, number> = {};
  for (const p of formatter(tz).formatToParts(new Date(utcMs))) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return {
    year: out['year'] ?? 1970,
    month: out['month'] ?? 1,
    day: out['day'] ?? 1,
    hour: (out['hour'] ?? 0) % 24,
    minute: out['minute'] ?? 0,
    second: out['second'] ?? 0,
  };
}

/** The calendar date (in `tz`) of an instant. */
export function localDate(tz: string, utcMs: number): LocalDate {
  const { year, month, day } = partsAt(tz, utcMs);
  return { year, month, day };
}

/** `tz` offset from UTC in ms at an instant (positive east of Greenwich). */
export function tzOffsetMs(tz: string, utcMs: number): number {
  const p = partsAt(tz, utcMs);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** `tz` offset from UTC in whole minutes at an instant (positive east of Greenwich), e.g. 330 for Asia/Kolkata. */
export function utcOffsetMinutes(tz: string, utcMs: number): number {
  return Math.round(tzOffsetMs(tz, utcMs) / 60_000);
}

const DAY_MS = 86_400_000;

/**
 * UTC instant of `00:00` local on a calendar date. In a DST gap the offset before the transition is
 * used and an ambiguous (repeated) midnight resolves to its first occurrence, like Python's
 * `zoneinfo` with `fold=0`.
 */
export function startOfLocalDay(tz: string, date: LocalDate): number {
  const guess = Date.UTC(date.year, date.month - 1, date.day);
  const before = tzOffsetMs(tz, guess - DAY_MS);
  const after = tzOffsetMs(tz, guess + DAY_MS);
  const valid = [guess - before, guess - after].filter((candidate) => tzOffsetMs(tz, candidate) === guess - candidate);
  return valid.length > 0 ? Math.min(...valid) : guess - before;
}

/** Calendar arithmetic on a date (no timezone involved). */
export function addDays(date: LocalDate, days: number): LocalDate {
  const d = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function dateKey(date: LocalDate): string {
  return `${String(date.year).padStart(4, '0')}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

/** The calendar day (`YYYY-MM-DD`) of an instant in `tz`: "today" for a user at `nowMs`. */
export const todayKey = (tz: string, utcMs: number): string => dateKey(localDate(tz, utcMs));

/** How far ahead a transaction may be dated: this many calendar months after the user's local today. */
export const SCHEDULE_AHEAD_MONTHS = 2;

/** `date` plus `months` calendar months; a day the target month does not have is clamped to its last day (30 Nov + 3 months = 28/29 Feb). */
export function addMonths(date: LocalDate, months: number): LocalDate {
  const target = shiftMonth({ year: date.year, month: date.month }, months);
  return { year: target.year, month: target.month, day: Math.min(date.day, daysInMonth(target.year, target.month)) };
}

/** The last day (`YYYY-MM-DD`) a transaction may be dated, for a user whose local today is `today` (a `YYYY-MM-DD` key). */
export function lastSchedulableDate(today: string): string {
  const [year, month, day] = today.split('-').map(Number) as [number, number, number];
  return dateKey(addMonths({ year, month, day }, SCHEDULE_AHEAD_MONTHS));
}

export interface IsoRange {
  /** Inclusive lower bound, ISO-8601 UTC. */
  from: string;
  /** Exclusive upper bound, ISO-8601 UTC. */
  to: string;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** Half-open `[month start, next month start)` in `tz`. */
export function monthRange(tz: string, year: number, month: number): IsoRange {
  const next = month === 12 ? { year: year + 1, month: 1, day: 1 } : { year, month: month + 1, day: 1 };
  return { from: iso(startOfLocalDay(tz, { year, month, day: 1 })), to: iso(startOfLocalDay(tz, next)) };
}

/** Half-open `[day 00:00, next day 00:00)` in `tz`. */
export function dayRange(tz: string, date: LocalDate): IsoRange {
  return { from: iso(startOfLocalDay(tz, date)), to: iso(startOfLocalDay(tz, addDays(date, 1))) };
}

/** Half-open range covering `n` calendar days that end with (and include) `endDate`. */
export function lastNDaysRange(tz: string, endDate: LocalDate, n: number): IsoRange {
  return {
    from: iso(startOfLocalDay(tz, addDays(endDate, -(n - 1)))),
    to: iso(startOfLocalDay(tz, addDays(endDate, 1))),
  };
}

/* ----------------------------------------------------------------------------------------------
 * Months (no timezone involved)
 * -------------------------------------------------------------------------------------------- */

export interface YearMonth {
  year: number;
  month: number; // 1-12
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** `delta` months from `ym` (negative = earlier). */
export function shiftMonth(ym: YearMonth, delta: number): YearMonth {
  const index = ym.year * 12 + (ym.month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** `YYYY-MM`, the key of a month in `transactions.month_key`, `budget_history` and report periods. */
export const monthKey = (year: number, month: number): string => `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;

/** The month a local date is in, as a `YYYY-MM` key. */
export const monthKeyOf = (date: LocalDate): string => monthKey(date.year, date.month);

/** `2026-09` -> `{ 2026, 9 }`; null for anything else. */
export function parseMonthKey(key: string): YearMonth | null {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  if (!m) return null;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? { year: Number(m[1]), month } : null;
}

/** First and last local date (inclusive, `YYYY-MM-DD`) of a month. */
export function monthDates(year: number, month: number): { from: string; to: string } {
  return { from: dateKey({ year, month, day: 1 }), to: dateKey({ year, month, day: daysInMonth(year, month) }) };
}

/** The zone every user was reported in before timezones were stored; still the default for a user with none. */
export const IST = 'Asia/Kolkata';
