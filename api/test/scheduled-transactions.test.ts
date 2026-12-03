import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addMonths, lastSchedulableDate } from '../src/core/timezone';
import { runGuardedSql } from '../src/features/agent/sql-guard';
import { addPayment } from '../src/features/reminders/repository';
import { MATURING_USER_CAP, matureScheduled } from '../src/features/transactions/maturing';
import { updateForUser } from '../src/features/transactions/repository';
import { createTransaction } from '../src/features/transactions/service';
import type { TxContext } from '../src/features/transactions/service';
import { USER_ID, call as callApi, makeCtx, makeEnv } from './helpers';
import { oneRow, rowsOf, seedBudget, seedReminder, seedSettings, seedTransaction, seedUser, testDb } from './db';
import type { SeedTransaction } from './db';

/**
 * Scheduled transactions: a row dated after the user's local today counts NOWHERE until its day (lists, totals, budgets, alerts,
 * insights, agent, paybacks, reminder matches, duplicates), cannot be linked, and may be dated at most 2 calendar months ahead.
 */

const noLimit = () => makeEnv({ WRITE_LIMITER: undefined });
const call: typeof callApi = (path, opts = {}, ctx) => callApi(path, { ...opts, env: opts.env ?? noLimit() }, ctx);
const TZ = 'timezone=Asia%2FKolkata';
/** 13:30 IST on Tue 20 Oct 2026. */
const NOW = '2026-10-20T08:00:00Z';
const TOMORROW = '2026-10-21T10:00:00+05:30';

const setNow = (iso: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
};
beforeEach(() => setNow(NOW));
afterEach(() => vi.useRealTimers());

type Json = Record<string, unknown>;
interface Created {
  id: string;
  transaction?: { scheduled: boolean; local_date: string };
  possible_duplicate_of?: string;
}
const post = (json: Json) => call(`/api/v1/transactions?${TZ}`, { method: 'POST', json: { type: 'debit', counterparty_name: 'Gift Shop', amount: '500', transaction_at: TOMORROW, ...json } });
const get = async (id: string): Promise<Json> => (await call(`/api/v1/transactions/${id}`)).json<Json>();
const patch = (id: string, json: Json) => call(`/api/v1/transactions/${id}`, { method: 'PATCH', json });
const list = async (query = ''): Promise<{ id: string }[]> => (await (await call(`/api/v1/transactions?${TZ}${query}`)).json<{ items: { id: string }[] }>()).items;
const scheduledList = async (): Promise<{ id: string; local_date: string; scheduled: boolean }[]> =>
  (await (await call('/api/v1/transactions/scheduled')).json<{ items: { id: string; local_date: string; scheduled: boolean }[] }>()).items;
const summary = async (): Promise<Json> => (await call(`/api/v1/transactions/month-summary?year=2026&month=10&${TZ}`)).json<Json>();
const home = async (): Promise<{ spent_this_month: string; recent_transactions: { id: string }[]; budget_spent: string }> => (await call(`/api/v1/transactions/home?${TZ}`)).json();
const insights = async (): Promise<{ summary: { debit_total: string } }> => (await call(`/api/v1/transactions/month-insights?year=2026&month=10&${TZ}`)).json();
const link = (credit_id: string, debit_id: string, amount: string) => call('/api/v1/transactions/offsets', { method: 'POST', json: { credit_id, debit_id, amount } });
const alertKeys = async () => (await rowsOf<{ dedupe_key: string }>('notifications', "dedupe_key LIKE 'budget:%'")).map((n) => n.dedupe_key).sort();

describe('the 2-month horizon', () => {
  it('is today plus 2 calendar months, clamped to the end of the month', () => {
    expect(lastSchedulableDate('2026-10-20')).toBe('2026-12-20');
    expect(lastSchedulableDate('2026-11-30')).toBe('2027-01-30');
    expect(lastSchedulableDate('2026-12-31')).toBe('2027-02-28');
    expect(lastSchedulableDate('2027-12-31')).toBe('2028-02-29');
    expect(lastSchedulableDate('2026-08-31')).toBe('2026-10-31');
    expect(addMonths({ year: 2026, month: 12, day: 31 }, 2)).toEqual({ year: 2027, month: 2, day: 28 });
  });

  it('create: the last allowed day is a 201, the next one a 422 with the owner\'s message', async () => {
    expect((await post({ transaction_at: '2026-12-20T23:00:00+05:30' })).status).toBe(201);
    const res = await post({ transaction_at: '2026-12-21T00:30:00+05:30' });
    expect(res.status).toBe(422);
    expect(JSON.stringify(await res.json())).toContain('A transaction can be dated at most 2 months ahead.');
  });

  it('PATCH: moving into the far future is a 422, other fields of a scheduled row save, an echoed-back time is never refused', async () => {
    const created = await (await post({})).json<Created>();
    expect((await patch(created.id, { note: 'birthday' })).status).toBe(200);
    expect((await patch(created.id, { transaction_at: new Date('2026-10-21T04:30:00Z').toISOString() })).status).toBe(200); // echoed back
    expect((await patch(created.id, { transaction_at: '2027-01-15T10:00:00+05:30' })).status).toBe(422);
    expect((await patch(created.id, { transaction_at: '2026-11-25T10:00:00+05:30' })).status).toBe(200);
    expect(await get(created.id)).toMatchObject({ note: 'birthday', scheduled: true, local_date: '2026-11-25' });
  });

  it('PATCH: a row from before 2000 is still refused', async () => {
    const id = await seedTransaction({ transaction_at: '2026-10-04T10:00:00.000Z' });
    expect((await patch(id, { transaction_at: '1999-12-31T10:00:00Z' })).status).toBe(422);
  });

  it('PATCH: a past row moves into the future (and counts nowhere); a linked one may not', async () => {
    const spend = await seedTransaction({ amount: '400', transaction_at: '2026-10-10T10:00:00.000Z' });
    const money = await seedTransaction({ type: 'credit', amount: '100', transaction_at: '2026-10-11T10:00:00.000Z' });
    expect((await link(money, spend, '100')).status).toBe(201);
    expect((await patch(spend, { transaction_at: TOMORROW })).status).toBe(422);
    const free = await seedTransaction({ amount: '250', transaction_at: '2026-10-12T10:00:00.000Z' });
    expect(await summary()).toMatchObject({ debit_total: '550.00' });
    expect((await patch(free, { transaction_at: TOMORROW })).status).toBe(200);
    expect(await summary()).toMatchObject({ debit_total: '300.00' });
  });
});

describe('a scheduled row counts nowhere until its day', () => {
  beforeEach(() => seedBudget({ monthly: '1000' }));

  it('201 with scheduled: true, in /transactions/scheduled and in no list, total, budget, insight or home figure', async () => {
    await seedTransaction({ amount: '100', transaction_at: '2026-10-05T10:00:00.000Z', counterparty_name: 'Gift Shop' });
    const res = await post({});
    expect(res.status).toBe(201);
    const created = await res.json<Created>();
    expect(created.transaction).toMatchObject({ scheduled: true, local_date: '2026-10-21' });
    expect(await get(created.id)).toMatchObject({ scheduled: true, local_date: '2026-10-21' });

    expect((await list()).map((t) => t.id)).not.toContain(created.id);
    expect((await list('&payee=gift')).map((t) => t.id)).not.toContain(created.id);
    expect(await summary()).toMatchObject({ debit_total: '100.00', budget_spent: '100.00', budget_left: '900.00' });
    const h = await home();
    expect(h).toMatchObject({ spent_this_month: '100.00', budget_spent: '100.00' });
    expect(h.recent_transactions.map((t) => t.id)).not.toContain(created.id);
    expect((await insights()).summary.debit_total).toBe('100.00');

    const scheduled = await scheduledList();
    expect(scheduled.map((t) => t.id)).toEqual([created.id]);
    expect(scheduled[0]).toMatchObject({ scheduled: true, local_date: '2026-10-21' });
  });

  it('no budget alert is raised by a scheduled row, even one that would cross the cap', async () => {
    const { ctx, flush } = makeCtx();
    expect((await call(`/api/v1/transactions?${TZ}`, { method: 'POST', json: { type: 'debit', counterparty_name: 'Trip', amount: '900', transaction_at: TOMORROW } }, ctx)).status).toBe(201);
    await flush();
    expect(await alertKeys()).toEqual([]);
  });

  it('on its day it counts once, in its own month, and leaves the scheduled list', async () => {
    const created = await (await post({ amount: '500' })).json<Created>();
    expect(await summary()).toMatchObject({ debit_total: '0.00' });

    setNow('2026-10-21T08:00:00Z'); // 13:30 IST on the 21st
    expect(await get(created.id)).toMatchObject({ scheduled: false, local_date: '2026-10-21' });
    expect((await list()).map((t) => t.id)).toEqual([created.id]);
    expect(await summary()).toMatchObject({ debit_total: '500.00', budget_spent: '500.00' });
    expect((await home()).recent_transactions.map((t) => t.id)).toEqual([created.id]);
    expect(await scheduledList()).toEqual([]);
  });

  it('the scheduled list is soonest first (day, then time) and only holds live scheduled rows', async () => {
    const later = await seedTransaction({ transaction_at: '2026-11-05T10:00:00.000Z' });
    const sameDayLate = await seedTransaction({ transaction_at: '2026-10-25T14:00:00.000Z' });
    const sameDayEarly = await seedTransaction({ transaction_at: '2026-10-25T06:00:00.000Z' });
    await seedTransaction({ transaction_at: '2026-10-26T10:00:00.000Z', deleted_at: '2026-10-20T00:00:00.000Z' });
    await seedTransaction({ transaction_at: '2026-10-19T10:00:00.000Z' });
    expect((await scheduledList()).map((t) => t.id)).toEqual([sameDayEarly, sameDayLate, later]);
  });

  it('the agent\'s SQL view leaves it out', async () => {
    await seedTransaction({ amount: '100', transaction_at: '2026-10-05T10:00:00.000Z' });
    await seedTransaction({ amount: '700', transaction_at: '2026-10-25T10:00:00.000Z' });
    const out = await runGuardedSql(testDb(), USER_ID, 'SELECT ROUND(SUM(spend_amount), 2), COUNT(*) FROM transactions', { tzOffsetMinutes: 330 });
    if (!out.ok) throw new Error(out.error);
    expect(out.rows[0]).toEqual([100, 1]);
  });
});

describe('a scheduled row is not a candidate, a match or a duplicate, and cannot be linked', () => {
  it('payback: not offered as a candidate, and linking is a 422 naming its day', async () => {
    const spend = await seedTransaction({ amount: '300', transaction_at: '2026-10-18T10:00:00.000Z' });
    const money = await seedTransaction({ type: 'credit', amount: '300', transaction_at: '2026-10-19T10:00:00.000Z' });
    const futureCredit = await seedTransaction({ type: 'credit', amount: '300', transaction_at: '2026-10-22T10:00:00.000Z' });
    const futureSpend = await seedTransaction({ amount: '300', transaction_at: '2026-10-23T10:00:00.000Z' });

    const forCredit = await (await call(`/api/v1/transactions/${money}/payback-candidates`)).json<{ items: { transaction: { id: string } }[] }>();
    expect(forCredit.items.map((i) => i.transaction.id)).toEqual([spend]);
    const forDebit = await (await call(`/api/v1/transactions/${spend}/payback-candidates`)).json<{ items: { transaction: { id: string } }[] }>();
    expect(forDebit.items.map((i) => i.transaction.id)).toEqual([money]);
    expect(await (await call(`/api/v1/transactions/${futureSpend}/payback-candidates`)).json()).toEqual({ items: [] });

    const res = await link(money, futureSpend, '100');
    expect(res.status).toBe(422);
    expect(JSON.stringify(await res.json())).toContain('That transaction is scheduled for 23 Oct; link it once it happens.');
    expect((await link(futureCredit, spend, '100')).status).toBe(422);
    expect(await rowsOf('transaction_offsets')).toHaveLength(0);
  });

  it('reminder: a scheduled transaction is not the looks-paid match, and settling with it is a 422', async () => {
    const rid = await seedReminder({ direction: 'pay', title: 'Rent', amount: '500', counterparty_name: 'Landlord', due_date: '2026-10-22' });
    const future = await seedTransaction({ amount: '500', counterparty_name: 'Landlord', transaction_at: '2026-10-22T10:00:00.000Z' });
    const reminders = async () => (await (await call('/api/v1/reminders')).json<{ items: { suggested_match: { transaction_id: string } | null }[] }>()).items;
    expect((await reminders())[0]?.suggested_match).toBeNull();

    const res = await call(`/api/v1/reminders/${rid}/complete`, { method: 'POST', json: { transaction_id: future } });
    expect(res.status).toBe(422);
    expect(JSON.stringify(await res.json())).toContain('scheduled for 22 Oct');
    expect(await rowsOf('reminder_payments')).toHaveLength(0);

    // Once the day arrives it is a normal match.
    setNow('2026-10-22T08:00:00Z');
    expect((await reminders())[0]?.suggested_match).toMatchObject({ transaction_id: future });
  });

  it('duplicate: a scheduled twin is nobody\'s duplicate', async () => {
    await seedTransaction({ amount: '500', counterparty_name: 'Gift Shop', transaction_at: '2026-10-21T04:30:00.000Z' }); // scheduled twin
    const created = await (await post({ transaction_at: '2026-10-21T05:00:00+05:30' })).json<Created>();
    expect(created.possible_duplicate_of).toBeUndefined();

    setNow('2026-10-21T08:00:00Z');
    const again = await (await post({ transaction_at: '2026-10-21T11:00:00+05:30' })).json<Created>();
    expect(again.possible_duplicate_of).toBeDefined();
  });
});

describe('captures dated ahead', () => {
  it('a receipt or voice note with a future date is saved as parsed, dated as parsed, and put in review', async () => {
    const ctx = { db: testDb(), userId: USER_ID, storage: {}, media: { expiresIn: 60 }, timezone: 'Asia/Kolkata' } as unknown as TxContext;
    const at = Date.parse('2026-10-28T06:30:00Z');
    const result = await createTransaction(ctx, {
      amount: '250.00',
      type: 'debit',
      counterpartyName: 'Cafe',
      transactionAt: { ms: at, iso: new Date(at).toISOString() },
      timezone: 'Asia/Kolkata',
      detectedVia: 'scan',
    });
    expect(result.kind).toBe('created');
    expect(await oneRow('transactions', 'id = ?', (result as { id: string }).id)).toMatchObject({ needs_review: 1, local_date: '2026-10-28', transaction_at: '2026-10-28T06:30:00.000Z' });
  });

  it('a capture dated beyond the 2-month horizon (an OCR read of 2099) is dated now instead and put in review', async () => {
    const ctx = { db: testDb(), userId: USER_ID, storage: {}, media: { expiresIn: 60 }, timezone: 'Asia/Kolkata' } as unknown as TxContext;
    const at = Date.parse('2099-03-02T06:30:00Z');
    const result = await createTransaction(ctx, { amount: '250.00', type: 'debit', counterpartyName: 'Cafe', transactionAt: { ms: at, iso: new Date(at).toISOString() }, timezone: 'Asia/Kolkata', detectedVia: 'scan' });
    const row = await oneRow('transactions', 'id = ?', (result as { id: string }).id);
    expect(row).toMatchObject({ needs_review: 1, local_date: '2026-10-20', month_key: '2026-10', transaction_at: '2026-10-20T08:00:00.000Z', matures_pending: 0 });
    expect(await scheduledList()).toEqual([]);
  });

  it('a past capture is not put in review for its date', async () => {
    const ctx = { db: testDb(), userId: USER_ID, storage: {}, media: { expiresIn: 60 }, timezone: 'Asia/Kolkata' } as unknown as TxContext;
    const at = Date.parse('2026-10-19T06:30:00Z');
    const result = await createTransaction(ctx, { amount: '250.00', type: 'debit', counterpartyName: 'Cafe', transactionAt: { ms: at, iso: new Date(at).toISOString() }, timezone: 'Asia/Kolkata', detectedVia: 'voice' });
    expect(await oneRow('transactions', 'id = ?', (result as { id: string }).id)).toMatchObject({ needs_review: 0 });
  });
});

describe('the maturing sweep', () => {
  beforeEach(() => seedBudget({ monthly: '1000' }));

  /** A row written on the 19th for the 21st: it was scheduled when written, so it waits for the sweep. */
  const scheduledFor21st = (amount: string, over: SeedTransaction = {}) =>
    seedTransaction({ amount, transaction_at: '2026-10-21T04:30:00.000Z', created_at: '2026-10-19T08:00:00.000Z', matures_pending: true, ...over });
  const pending = async (id: string) => (await oneRow<{ matures_pending: number }>('transactions', 'id = ?', id))?.matures_pending;
  const DAY = '2026-10-21T08:00:00Z'; // the 21st, 13:30 IST

  it('raises the alert when a row crosses the cap on its day, once, however often it runs, and clears the flag', async () => {
    await seedTransaction({ amount: '100', transaction_at: '2026-10-05T10:00:00.000Z' });
    const id = await scheduledFor21st('800');
    expect(await matureScheduled(testDb(), Date.parse('2026-10-20T08:00:00Z'))).toEqual({ users: 0, rows: 0 }); // not its day yet
    expect(await alertKeys()).toEqual([]);
    expect(await pending(id)).toBe(1);

    const updatedAt = (await oneRow<{ updated_at: string }>('transactions', 'id = ?', id))?.updated_at;
    setNow(DAY);
    expect(await matureScheduled(testDb(), Date.parse(DAY))).toEqual({ users: 1, rows: 1 });
    expect(await alertKeys()).toEqual(['budget:monthly:80:2026-10']);
    expect(await pending(id)).toBe(0);
    expect((await oneRow<{ updated_at: string }>('transactions', 'id = ?', id))?.updated_at).toBe(updatedAt); // bookkeeping, not an edit

    const before = await rowsOf('notifications', "dedupe_key LIKE 'budget:%'");
    expect(await matureScheduled(testDb(), Date.parse(DAY) + 3_600_000)).toEqual({ users: 0, rows: 0 }); // nothing left pending
    expect(await rowsOf('notifications', "dedupe_key LIKE 'budget:%'")).toEqual(before);
  });

  it('a row created through the API is picked up on its day (the write set the flag)', async () => {
    const created = await (await post({ amount: '900' })).json<Created>();
    expect(await pending(created.id)).toBe(1);
    setNow(DAY);
    expect(await matureScheduled(testDb(), Date.parse(DAY))).toEqual({ users: 1, rows: 1 });
    expect((await alertKeys()).length).toBeGreaterThan(0);
  });

  it('ignores a row written on its own day and one that is deleted', async () => {
    await seedTransaction({ amount: '900', transaction_at: '2026-10-21T04:30:00.000Z', created_at: '2026-10-21T03:00:00.000Z' }); // written on the day: never flagged
    const gone = await scheduledFor21st('900', { deleted_at: '2026-10-20T00:00:00.000Z' });
    setNow(DAY);
    expect(await matureScheduled(testDb(), Date.parse(DAY))).toEqual({ users: 0, rows: 0 });
    expect(await pending(gone)).toBe(1); // a deleted row is outside the sweep; restoring it recomputes the flag
  });

  it('one run re-checks every user whose rows matured', async () => {
    await scheduledFor21st('900');
    const other = '33333333-3333-4333-8333-333333333333';
    await seedUser(other);
    await seedTransaction({ user_id: other, amount: '900', transaction_at: '2026-10-21T04:30:00.000Z', created_at: '2026-10-19T08:00:00.000Z', matures_pending: true });
    setNow(DAY);
    expect(await matureScheduled(testDb(), Date.parse(DAY))).toEqual({ users: 2, rows: 2 });
  });

  it("keeps a row pending until its day has arrived in its owner's own timezone", async () => {
    const la = '44444444-4444-4444-8444-444444444444';
    await seedUser(la);
    await seedSettings({ timezone: 'America/Los_Angeles' }, la);
    // The 21st starts at 18:30 UTC on the 20th for an IST user and at 07:00 UTC on the 21st for a Los Angeles user.
    const mine = await scheduledFor21st('100');
    const theirs = await seedTransaction({ user_id: la, amount: '100', transaction_at: '2026-10-21T20:00:00.000Z', local_date: '2026-10-21', created_at: '2026-10-19T08:00:00.000Z', matures_pending: true });
    const early = Date.parse('2026-10-21T01:00:00Z'); // 06:30 IST on the 21st, 18:00 on the 20th in Los Angeles
    expect(await matureScheduled(testDb(), early)).toEqual({ users: 1, rows: 1 });
    expect(await pending(mine)).toBe(0);
    expect(await pending(theirs)).toBe(1);
    const later = Date.parse('2026-10-21T08:00:00Z'); // 01:00 on the 21st in Los Angeles
    expect(await matureScheduled(testDb(), later)).toEqual({ users: 1, rows: 1 });
    expect(await pending(theirs)).toBe(0);
  });

  it('more users than one run can re-check are all processed across runs, none starved', async () => {
    const total = MATURING_USER_CAP + 30;
    for (let i = 0; i < total; i += 1) {
      const user = `55555555-5555-4555-8555-${String(i).padStart(12, '0')}`;
      await seedUser(user);
      await seedTransaction({ user_id: user, amount: '100', transaction_at: '2026-10-21T04:30:00.000Z', created_at: '2026-10-19T08:00:00.000Z', matures_pending: true });
    }
    setNow(DAY);
    const now = Date.parse(DAY);
    expect(await matureScheduled(testDb(), now)).toEqual({ users: MATURING_USER_CAP, rows: MATURING_USER_CAP });
    expect(await rowsOf('transactions', 'matures_pending = 1')).toHaveLength(30);
    // The users handled already no longer take a place: the next run reaches exactly the rest.
    expect(await matureScheduled(testDb(), now + 3_600_000)).toEqual({ users: 30, rows: 30 });
    expect(await rowsOf('transactions', 'matures_pending = 1')).toHaveLength(0);
    expect(await matureScheduled(testDb(), now + 7_200_000)).toEqual({ users: 0, rows: 0 });
  }, 60_000);

  it('reads the pending rows through the partial index, never scanning the table', async () => {
    const rows = await testDb()
      .prepare(
        `EXPLAIN QUERY PLAN SELECT id, user_id, kind, local_date, month_key FROM transactions
         WHERE matures_pending = 1 AND deleted_at IS NULL AND local_date <= ?1 AND (local_date > ?2 OR (local_date = ?2 AND id > ?3)) ORDER BY local_date, id LIMIT ?4`,
      )
      .bind('2026-10-22', '', '', 500)
      .all<{ detail: string }>();
    const plan = rows.results.map((r) => r.detail).join(' | ');
    expect(plan).toContain('transactions_matures_pending_idx');
    expect(plan).not.toMatch(/SCAN transactions(?! USING)/);
  });

  it('income clears its flag without a re-check', async () => {
    const id = await scheduledFor21st('100', { type: 'credit' });
    setNow(DAY);
    expect(await matureScheduled(testDb(), Date.parse(DAY))).toEqual({ users: 0, rows: 1 });
    expect(await pending(id)).toBe(0);
  });

  it('the flag follows every write: set on a scheduled create or edit, cleared when it moves to today, recomputed on restore', async () => {
    const created = await (await post({})).json<Created>();
    expect(await pending(created.id)).toBe(1);
    expect((await patch(created.id, { transaction_at: '2026-10-19T10:00:00+05:30' })).status).toBe(200);
    expect(await pending(created.id)).toBe(0);
    expect((await patch(created.id, { transaction_at: '2026-10-25T10:00:00+05:30' })).status).toBe(200);
    expect(await pending(created.id)).toBe(1);

    expect((await call(`/api/v1/transactions/${created.id}`, { method: 'DELETE' })).status).toBe(204);
    setNow('2026-10-25T08:00:00Z'); // its day arrived while it was deleted
    expect((await call(`/api/v1/transactions/${created.id}/restore`, { method: 'POST' })).status).toBe(200);
    expect(await pending(created.id)).toBe(0);

    const past = await (await post({ transaction_at: '2026-10-24T10:00:00+05:30' })).json<Created>();
    expect(await pending(past.id)).toBe(0);
  });
});

describe('the scheduling checks are part of the writes', () => {
  const NEXT_WEEK = '2026-10-27T10:00:00+05:30';

  it('PATCH into the future is refused by the UPDATE itself when a payback or a reminder payment exists', async () => {
    const spend = await seedTransaction({ amount: '400', transaction_at: '2026-10-10T10:00:00.000Z' });
    const money = await seedTransaction({ type: 'credit', amount: '100', transaction_at: '2026-10-11T10:00:00.000Z' });
    expect((await link(money, spend, '100')).status).toBe(201);
    // As if the link landed after the service read the row: the guarded UPDATE must not move it.
    const moved = { transaction_at: '2026-10-27T04:30:00.000Z', local_date: '2026-10-27' };
    expect(await updateForUser(testDb(), USER_ID, spend, moved, undefined, { onlyIfUnlinked: true })).toBeNull();
    expect(await oneRow('transactions', 'id = ?', spend)).toMatchObject({ local_date: '2026-10-10' });
    expect((await patch(spend, { transaction_at: NEXT_WEEK })).status).toBe(422);

    const paid = await seedTransaction({ type: 'credit', amount: '100', transaction_at: '2026-10-12T10:00:00.000Z' });
    const rid = await seedReminder({ direction: 'receive', title: 'Rent', amount: '100', counterparty_name: 'Ravi', due_date: '2026-10-22' });
    expect((await call(`/api/v1/reminders/${rid}/complete`, { method: 'POST', json: { transaction_id: paid } })).status).toBe(200);
    expect(await updateForUser(testDb(), USER_ID, paid, moved, undefined, { onlyIfUnlinked: true })).toBeNull();
    const res = await patch(paid, { transaction_at: NEXT_WEEK });
    expect(res.status).toBe(422);
    expect(JSON.stringify(await res.json())).toContain('Unlink it before dating it in the future.');
  });

  it('a reminder payment or a recurring link is not written for a row that is scheduled at the moment of the write', async () => {
    const future = await seedTransaction({ type: 'credit', amount: '100', transaction_at: '2026-10-27T10:00:00.000Z' });
    const rid = await seedReminder({ direction: 'receive', title: 'Rent', amount: '100', counterparty_name: 'Ravi', due_date: '2026-10-22' });
    const row = { reminderId: rid, userId: USER_ID, txnId: future, amountCents: 5000, dueDate: '2026-10-22' };
    expect(await addPayment(testDb(), row, { today: '2026-10-20' })).toBe(false);
    expect(await addPayment(testDb(), row, { creditPool: true, today: '2026-10-20' })).toBe(false);
    expect(await rowsOf('reminder_payments')).toHaveLength(0);
    expect(await addPayment(testDb(), row, { today: '2026-10-27' })).toBe(true);

    const today = await seedTransaction({ amount: '300', transaction_at: '2026-10-18T10:00:00.000Z' });
    expect(await updateForUser(testDb(), USER_ID, future, { note: 'x' }, undefined, { onlyIfNotScheduledOn: '2026-10-20' })).toBeNull();
    expect(await updateForUser(testDb(), USER_ID, today, { note: 'x' }, undefined, { onlyIfNotScheduledOn: '2026-10-20' })).toMatchObject({ note: 'x' });
  });
});

describe('recurring items ignore scheduled rows', () => {
  const ITEM = '77777777-7777-4777-8777-777777777777';
  const insertItem = () =>
    testDb()
      .prepare(
        `INSERT INTO recurring_items (id, user_id, kind, name, amount, cadence, day_of_month, timezone, next_due_date, active, starts_on)
         VALUES (?, ?, 'subscription', 'Netflix', 10000, 'monthly', 25, 'Asia/Kolkata', '2026-10-25', 1, '2026-09-25')`,
      )
      .bind(ITEM, USER_ID)
      .run();

  it('a scheduled row cannot be linked to an occurrence (422), and a scheduled entry gets no possible_recurring hint', async () => {
    await insertItem();
    const future = await seedTransaction({ amount: '100', counterparty_name: 'Netflix', transaction_at: '2026-10-25T10:00:00.000Z' });
    const res = await call(`/api/v1/recurring/${ITEM}/link`, { method: 'POST', json: { transaction_id: future, occurrence: '2026-10-25' } });
    expect(res.status).toBe(422);
    expect(JSON.stringify(await res.json())).toContain('scheduled for 25 Oct');

    const created = await (await post({ amount: '100', counterparty_name: 'Netflix', transaction_at: '2026-10-25T10:00:00+05:30' })).json<Created & { possible_recurring?: unknown }>();
    expect(created.transaction?.scheduled).toBe(true);
    expect(created.possible_recurring).toBeUndefined();

    // Once dated today (here: the day arrives) the same entry can be linked.
    setNow('2026-10-25T08:00:00Z');
    expect((await call(`/api/v1/recurring/${ITEM}/link`, { method: 'POST', json: { transaction_id: future, occurrence: '2026-10-25' } })).status).toBe(200);
  });
});
