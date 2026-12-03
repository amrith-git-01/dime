import { all, chunks, placeholders, run } from '../../core/db';
import type { Db } from '../../core/db';
import { log } from '../../core/logging';
import { IST, parseTimezone, todayKey } from '../../core/timezone';
import { reconcileUserBudgetAlerts } from '../notifications/budget-alerts';
import type { PushSender } from '../notifications/emitter';

/** Cron expression of the maturing sweep (keep in sync with `triggers.crons` in wrangler.jsonc). */
export const MATURING_CRON = '0 * * * *';

/**
 * A scheduled transaction (dated after the user's local today) counts nowhere until its day. Nothing is written when that day
 * arrives, so nothing would tell the budget alerts that a month's spend just moved. Every write that leaves a row scheduled sets
 * `transactions.matures_pending = 1` (and every write that leaves it dated today or earlier sets 0; see `repository.ts`). This hourly
 * sweep reads the pending rows whose date could be a user's today somewhere in the world (a partial index, so it never scans live
 * rows), keeps the ones whose date has arrived in their owner's timezone, re-checks the budget alerts of their months, and clears the
 * flag of exactly the rows it handled. `reconcileUserBudgetAlerts` is idempotent (its alerts are keyed per threshold and cap, see
 * `budget-alerts.ts`). Work per run is bounded; whatever is left stays pending for the next run, and rows already handled no longer
 * take a place, so no user is starved.
 */

/** Pending rows read per page and pages per run: the sweep never reads an unbounded set. */
const PAGE_SIZE = 500;
const MAX_PAGES = 8;
/** Users re-checked per run. Each reconcile is a handful of D1 queries; 100 stays well inside the Workers subrequest limit, and the rest are caught by the next hour's run. */
export const MATURING_USER_CAP = 100;

interface Pending {
  id: string;
  user_id: string;
  kind: string;
  local_date: string;
  month_key: string | null;
}

export interface MaturingResult {
  /** Users whose alerts were re-checked. */
  users: number;
  /** Rows that matured (and were taken off the pending list). */
  rows: number;
}

/**
 * Pending live rows that could be due: dated up to the day after the current UTC date (the furthest ahead a local day can be is
 * UTC+14). Ordered by (local_date, id) and keyset paged, so the rows that are due for every timezone come first. Returns whether
 * the page bound cut the read short.
 */
async function pendingRows(db: Db, nowMs: number): Promise<{ rows: Pending[]; truncated: boolean }> {
  const through = new Date(Date.parse(`${new Date(nowMs).toISOString().slice(0, 10)}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const rows: Pending[] = [];
  let afterDate = '';
  let afterId = '';
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const got = await all<Pending>(
      db,
      `SELECT id, user_id, kind, local_date, month_key FROM transactions
       WHERE matures_pending = 1 AND deleted_at IS NULL AND local_date <= ?1 AND (local_date > ?2 OR (local_date = ?2 AND id > ?3))
       ORDER BY local_date, id LIMIT ?4`,
      [through, afterDate, afterId, PAGE_SIZE],
    );
    rows.push(...got);
    if (got.length < PAGE_SIZE) return { rows, truncated: false };
    const last = got[got.length - 1] as Pending;
    afterDate = last.local_date;
    afterId = last.id;
  }
  return { rows, truncated: true };
}

/** The stored timezone of each user (a name that no longer parses, or none, is IST like everywhere else). */
async function timezones(db: Db, userIds: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const part of chunks(userIds, 80)) {
    const rows = await all<{ user_id: string; timezone: string | null }>(db, `SELECT user_id, timezone FROM user_settings WHERE user_id IN (${placeholders(part.length)})`, [...part]);
    for (const r of rows) {
      try {
        if (r.timezone) out.set(r.user_id, parseTimezone(r.timezone));
      } catch {
        // an unknown name stays IST
      }
    }
  }
  return out;
}

/**
 * Take exactly these rows off the pending list. A row rewritten since it was read (moved to another date) no longer matches its
 * (id, local_date) pair and keeps its flag. `updated_at` is left alone: this is bookkeeping, not an edit.
 */
async function clearPending(db: Db, rows: readonly Pick<Pending, 'id' | 'local_date'>[]): Promise<void> {
  for (const part of chunks(rows, 40)) {
    await run(
      db,
      `UPDATE transactions SET matures_pending = 0 WHERE matures_pending = 1 AND (${part.map(() => '(id = ? AND local_date = ?)').join(' OR ')})`,
      part.flatMap((r) => [r.id, r.local_date]),
    );
  }
}

/**
 * Re-check the budget alerts of the months of every pending row whose day has arrived in its owner's timezone, then clear their
 * flags. One user failing never stops the others; a failed user's rows stay pending and are retried by the next run.
 */
export async function matureScheduled(db: Db, nowMs: number = Date.now(), opts: { pushSend?: PushSender | undefined } = {}): Promise<MaturingResult> {
  const { rows, truncated } = await pendingRows(db, nowMs);
  if (truncated) log.warn('maturing_page_bound', { read: rows.length });
  if (rows.length === 0) return { users: 0, rows: 0 };
  const tzOf = await timezones(db, [...new Set(rows.map((r) => r.user_id))]);

  // The rows whose date has arrived for their owner, grouped by user in the order the user's first due row came.
  const dueByUser = new Map<string, Pending[]>();
  const todays = new Map<string, string>();
  for (const row of rows) {
    const tz = tzOf.get(row.user_id) ?? IST;
    const today = todays.get(tz) ?? todayKey(tz, nowMs);
    todays.set(tz, today);
    if (row.local_date > today) continue;
    const due = dueByUser.get(row.user_id) ?? [];
    due.push(row);
    dueByUser.set(row.user_id, due);
  }

  const handled: Pending[] = [];
  let users = 0;
  let deferred = 0;
  for (const [userId, due] of dueByUser) {
    // Income and transfers never move spend: nothing to re-check, the flag just clears.
    const moving = due.filter((r) => r.kind === 'spend' || r.kind === 'payback');
    if (moving.length > 0) {
      if (users >= MATURING_USER_CAP) {
        deferred += 1;
        continue;
      }
      users += 1;
      const months = [...new Set(moving.map((r) => r.month_key ?? r.local_date.slice(0, 7)))];
      try {
        await reconcileUserBudgetAlerts(db, userId, months, { nowMs, ...(opts.pushSend ? { pushSend: opts.pushSend } : {}) });
      } catch (err) {
        log.error('maturing_reconcile_failed', { userId, err });
        continue;
      }
    }
    handled.push(...due);
  }
  if (deferred > 0) log.warn('maturing_user_cap', { deferred });
  await clearPending(db, handled);
  if (handled.length > 0) log.info('scheduled_matured', { users, rows: handled.length });
  return { users, rows: handled.length };
}
