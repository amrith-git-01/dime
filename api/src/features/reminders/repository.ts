import { all, chunks, first, newId, nowIso, placeholders, run, stmt } from '../../core/db';
import type { Db } from '../../core/db';
import { creditAllocatedSql } from '../transactions/ledger';
import { notScheduledSql } from '../transactions/scheduled';
import type { ReminderRow } from './schemas';

/** Every query is scoped by `user_id`, except the cron's `listDue` (it serves all users, then acts per reminder owner). */
const COLUMNS =
  'id,user_id,direction,title,amount,counterparty_name,payee_key,upi_id,due_date,cadence,anchor_day,lead_days,remind_time,timezone,status,completed_at,completed_txn_id,fired_through,next_fire_at,created_at,updated_at';

export const MAX_REMINDERS_PER_USER = 500;

export type ListStatus = 'open' | 'done' | 'all';

/** Open ones first by due date; finished ones newest first. */
export function listForUser(db: Db, userId: string, status: ListStatus, limit: number): Promise<ReminderRow[]> {
  const where = status === 'open' ? "AND status = 'open'" : status === 'done' ? "AND status != 'open'" : '';
  return all<ReminderRow>(
    db,
    `SELECT ${COLUMNS} FROM reminders WHERE user_id = ? ${where}
     ORDER BY status != 'open', CASE WHEN status = 'open' THEN due_date END, COALESCE(completed_at, updated_at) DESC, id LIMIT ?`,
    [userId, limit],
  );
}

export function fetchForUser(db: Db, userId: string, id: string): Promise<ReminderRow | null> {
  return first<ReminderRow>(db, `SELECT ${COLUMNS} FROM reminders WHERE user_id = ? AND id = ?`, [userId, id]);
}

export async function countForUser(db: Db, userId: string): Promise<number> {
  const row = await first<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM reminders WHERE user_id = ?', [userId]);
  return row?.n ?? 0;
}

export type NewReminder = Omit<ReminderRow, 'id' | 'created_at' | 'updated_at'>;

export async function insert(db: Db, row: NewReminder): Promise<ReminderRow> {
  const now = nowIso();
  const stored = await first<ReminderRow>(
    db,
    `INSERT INTO reminders
       (id, user_id, direction, title, amount, counterparty_name, payee_key, upi_id, due_date, cadence, anchor_day, lead_days, remind_time,
        timezone, status, completed_at, completed_txn_id, fired_through, next_fire_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${COLUMNS}`,
    [
      newId(), row.user_id, row.direction, row.title, row.amount, row.counterparty_name, row.payee_key, row.upi_id, row.due_date, row.cadence,
      row.anchor_day, row.lead_days, row.remind_time, row.timezone, row.status, row.completed_at, row.completed_txn_id,
      row.fired_through, row.next_fire_at, now, now,
    ],
  );
  if (!stored) throw new Error('reminder insert returned no row');
  return stored;
}

/** Overwrite every editable and state column of the user's reminder (the service merges the patch first). Null = not found. */
export function update(db: Db, userId: string, row: ReminderRow): Promise<ReminderRow | null> {
  return first<ReminderRow>(
    db,
    `UPDATE reminders SET direction = ?, title = ?, amount = ?, counterparty_name = ?, payee_key = ?, upi_id = ?, due_date = ?, cadence = ?,
       anchor_day = ?, lead_days = ?, remind_time = ?, timezone = ?, status = ?, completed_at = ?, completed_txn_id = ?,
       fired_through = ?, next_fire_at = ?, updated_at = ?
     WHERE user_id = ? AND id = ? RETURNING ${COLUMNS}`,
    [
      row.direction, row.title, row.amount, row.counterparty_name, row.payee_key, row.upi_id, row.due_date, row.cadence, row.anchor_day,
      row.lead_days, row.remind_time, row.timezone, row.status, row.completed_at, row.completed_txn_id, row.fired_through,
      row.next_fire_at, nowIso(), userId, row.id,
    ],
  );
}

export async function remove(db: Db, userId: string, id: string): Promise<boolean> {
  return (await run(db, 'DELETE FROM reminders WHERE user_id = ? AND id = ?', [userId, id])) > 0;
}

/** Open reminders whose next instant has arrived, oldest first. */
export function listDue(db: Db, nowIsoText: string, limit: number): Promise<ReminderRow[]> {
  return all<ReminderRow>(
    db,
    `SELECT ${COLUMNS} FROM reminders WHERE status = 'open' AND next_fire_at IS NOT NULL AND next_fire_at <= ? ORDER BY next_fire_at, id LIMIT ?`,
    [nowIsoText, limit],
  );
}

/** Every open reminder of the user (at most `MAX_REMINDERS_PER_USER`), for re-planning after a settings change. */
export function listOpenForUser(db: Db, userId: string): Promise<ReminderRow[]> {
  return all<ReminderRow>(db, `SELECT ${COLUMNS} FROM reminders WHERE user_id = ? AND status = 'open'`, [userId]);
}

/** A statement for `db.batch` that re-plans one open reminder's next instant. */
export function setNextFireStatement(db: Db, userId: string, id: string, nextFireAt: string | null): D1PreparedStatement {
  return stmt(db, "UPDATE reminders SET next_fire_at = ?, updated_at = ? WHERE user_id = ? AND id = ? AND status = 'open'", [nextFireAt, nowIso(), userId, id]);
}

/** How many open reminders are due (the cron logs what its per-tick cap left for the next run). */
export async function countDue(db: Db, nowIsoText: string): Promise<number> {
  const row = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM reminders WHERE status = 'open' AND next_fire_at IS NOT NULL AND next_fire_at <= ?", [nowIsoText]);
  return row?.n ?? 0;
}

export interface FireState {
  due_date: string;
  fired_through: string | null;
  next_fire_at: string | null;
}

/** Record what the cron just did, only if the reminder is still open and on the instant it picked (an edit or another run wins). */
export async function advance(db: Db, id: string, expected: { due_date: string; next_fire_at: string }, next: FireState): Promise<boolean> {
  return (
    (await run(
      db,
      `UPDATE reminders SET due_date = ?, fired_through = ?, next_fire_at = ?, updated_at = ?
       WHERE id = ? AND status = 'open' AND due_date = ? AND next_fire_at = ?`,
      [next.due_date, next.fired_through, next.next_fire_at, nowIso(), id, expected.due_date, expected.next_fire_at],
    )) > 0
  );
}

/** One reminder's search for a payment: its type, local-day window and the payee / amount it must equal (null = any). */
export interface MatchWindow {
  id: string;
  type: 'debit' | 'credit';
  from: string;
  to: string;
  /** The due day's start (ISO): the closest transaction to it wins. */
  at: string;
  key: string | null;
  /** What is still due (cents): with a payee a transaction of this amount or less can be the payment (a partial one included), without one only this exact amount. Null = any amount. */
  remaining: number | null;
}

export interface Match {
  rid: string;
  id: string;
  amount: number;
  counterparty_name: string | null;
  transaction_at: string;
}

/** Reminders per statement: each window is about 250 bytes of JSON, so a statement stays far below D1's limits. */
const MATCH_CHUNK = 100;

/**
 * The "looks paid" suggestions of a list: for EACH window, the one live transaction of its type inside its own window whose
 * payee equals the reminder's and whose amount is at most what is still due, closest to the due day (excluding transactions that
 * already settled a reminder).
 * The windows travel as one JSON parameter and join `transactions` through its (user, time) index, and a window function keeps
 * one row per reminder, so nothing can be cut off by a row limit, whatever the amounts and windows look like. Chunked by 100.
 * Scheduled transactions (dated after `today`, the user's local today) are never suggested: they count nowhere yet.
 */
export async function listMatches(db: Db, userId: string, windows: readonly MatchWindow[], today: string): Promise<Match[]> {
  const results = await Promise.all(
    chunks(windows, MATCH_CHUNK).map((chunk) =>
      all<Match>(
        db,
        `WITH w AS (
           SELECT json_extract(value, '$.id') AS rid, json_extract(value, '$.type') AS type, json_extract(value, '$.from') AS from_at,
                  json_extract(value, '$.to') AS to_at, json_extract(value, '$.at') AS at, json_extract(value, '$.key') AS key,
                  json_extract(value, '$.remaining') AS remaining
           FROM json_each(?)
         ),
         c AS (
           SELECT w.rid AS rid, w.at AS at, w.key AS key, w.remaining AS remaining, t.id AS id, t.counterparty_name AS counterparty_name,
                  t.transaction_at AS transaction_at,
                  CASE WHEN t.type = 'credit' THEN t.amount - ${creditAllocatedSql('t.id')} ELSE t.amount END AS avail
           FROM w JOIN transactions t
             ON t.user_id = ? AND t.deleted_at IS NULL AND ${notScheduledSql('?')} AND t.type = w.type AND t.transaction_at >= w.from_at AND t.transaction_at < w.to_at
            AND (w.key IS NULL OR t.payee_key = w.key)
           WHERE t.id NOT IN (SELECT txn_id FROM reminder_payments WHERE user_id = ? AND txn_id IS NOT NULL)
         )
         SELECT rid, id, avail AS amount, counterparty_name, transaction_at FROM (
           SELECT c.*, ROW_NUMBER() OVER (PARTITION BY c.rid ORDER BY ABS(julianday(c.transaction_at) - julianday(c.at)), c.transaction_at DESC) AS rn
           FROM c
           WHERE c.avail > 0 AND (c.remaining IS NULL OR c.avail = c.remaining OR (c.key IS NOT NULL AND c.avail < c.remaining))
         ) WHERE rn = 1`,
        [JSON.stringify(chunk), userId, today, userId],
      ),
    ),
  );
  return results.flat();
}

/**
 * The user's live transaction `id` (its amount in cents, its type and, for a credit, the part not yet allocated to paybacks or to
 * a reminder: `unallocated`), or null (to validate `complete`'s `transaction_id`).
 */
export function liveTransaction(
  db: Db,
  userId: string,
  id: string,
): Promise<{ amount: number; type: 'debit' | 'credit'; unallocated: number; local_date: string | null } | null> {
  return first<{ amount: number; type: 'debit' | 'credit'; unallocated: number; local_date: string | null }>(
    db,
    `SELECT t.amount AS amount, t.type AS type, MAX(0, t.amount - ${creditAllocatedSql('t.id')}) AS unallocated, t.local_date AS local_date
     FROM transactions t WHERE t.user_id = ? AND t.id = ? AND t.deleted_at IS NULL`,
    [userId, id.toLowerCase()],
  );
}

export interface PaymentRow {
  id: string;
  reminder_id: string;
  txn_id: string | null;
  amount_cents: number;
  /** The occurrence it paid (the reminder's due date then); '' for a payment migrated from before occurrences were recorded. */
  due_date: string;
}

const PAYMENT_COLUMNS = 'id,reminder_id,txn_id,amount_cents,due_date';

/** The payment a transaction made (it settles at most one reminder), or null. */
export function paymentForTxn(db: Db, userId: string, txnId: string): Promise<PaymentRow | null> {
  return first<PaymentRow>(db, `SELECT ${PAYMENT_COLUMNS} FROM reminder_payments WHERE user_id = ? AND txn_id = ?`, [userId, txnId.toLowerCase()]);
}

/**
 * Record a payment. A transaction that already settled a reminder is a unique violation. A payment with a transaction is written
 * only while that transaction is live and not scheduled (dated `today`, the user's local today, or earlier), checked inside the
 * INSERT so a concurrent reschedule cannot slip between a read and the write. With `creditPool` (a `receive` reminder paid with a
 * credit) the payment must also fit what is unallocated on the credit, in the same INSERT so a concurrent link and settle cannot
 * both take it. Returns false when nothing was written for one of those two reasons (the caller re-reads to say which).
 */
export async function addPayment(
  db: Db,
  row: { reminderId: string; userId: string; txnId: string | null; amountCents: number; dueDate: string },
  opts: { creditPool?: boolean; today: string },
): Promise<boolean> {
  const txnId = row.txnId?.toLowerCase() ?? null;
  const values = [newId(), row.reminderId, row.userId, txnId, row.amountCents, row.dueDate, nowIso()];
  if (txnId === null) {
    await run(db, 'INSERT INTO reminder_payments (id, reminder_id, user_id, txn_id, amount_cents, due_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', values);
    return true;
  }
  const inserted = await all<{ id: string }>(
    db,
    `INSERT INTO reminder_payments (id, reminder_id, user_id, txn_id, amount_cents, due_date, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
     WHERE EXISTS (SELECT 1 FROM transactions x WHERE x.id = ?4 AND x.deleted_at IS NULL AND ${notScheduledSql('?8', undefined, 'x')})${
       opts.creditPool ? `
       AND ?5 + ${creditAllocatedSql('?4')} <= (SELECT amount FROM transactions WHERE id = ?4)` : ''
     }
     RETURNING id`,
    [...values, opts.today],
  );
  return inserted.length > 0;
}

export async function deletePayment(db: Db, id: string): Promise<void> {
  await run(db, 'DELETE FROM reminder_payments WHERE id = ?', [id]);
}

/** Cents paid toward one occurrence of a reminder. */
export async function paidFor(db: Db, reminderId: string, dueDate: string): Promise<number> {
  const row = await first<{ total: number | null }>(db, 'SELECT SUM(amount_cents) AS total FROM reminder_payments WHERE reminder_id = ? AND due_date = ?', [reminderId, dueDate]);
  return row?.total ?? 0;
}

/** Cents paid toward the CURRENT occurrence (the reminder's own due date) of each given reminder; reminders with none are absent. */
export async function paidTotals(db: Db, userId: string, rows: readonly Pick<ReminderRow, 'id'>[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const part of chunks(rows, 80)) {
    const found = await all<{ id: string; total: number }>(
      db,
      `SELECT r.id AS id, SUM(p.amount_cents) AS total FROM reminders r JOIN reminder_payments p ON p.reminder_id = r.id AND p.due_date = r.due_date
       WHERE r.user_id = ? AND r.id IN (${placeholders(part.length)}) GROUP BY r.id`,
      [userId, ...part.map((r) => r.id)],
    );
    for (const r of found) out.set(r.id, r.total);
  }
  return out;
}
