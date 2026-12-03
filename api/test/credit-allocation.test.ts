import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runGuardedSql } from '../src/features/agent/sql-guard';
import { addPayment } from '../src/features/reminders/repository';
import { USER_ID, call as callApi, makeEnv } from './helpers';
import { rowsOf, seedReminder, seedTransaction, testDb } from './db';

/**
 * One pool per credit: money received is split into the paybacks linked to it, what it paid of a reminder you are owed, and the
 * unallocated rest, which alone follows the credit's kind. Neither side may take what the other holds.
 */

const noLimit = () => makeEnv({ WRITE_LIMITER: undefined });
const call: typeof callApi = (path, opts = {}, ctx) => callApi(path, { ...opts, env: opts.env ?? noLimit() }, ctx);
const TZ = 'timezone=Asia%2FKolkata';
/** 09:30 IST on Sat 31 Oct 2026. */
const NOW = Date.parse('2026-10-31T04:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

type Json = Record<string, unknown>;
interface Reminder {
  id: string;
  status: string;
  paid_total: string;
  remaining: string | null;
  suggested_match: { transaction_id: string; amount: string } | null;
}

const get = async (id: string): Promise<Json> => (await call(`/api/v1/transactions/${id}`)).json<Json>();
const summary = async (): Promise<Json> => (await call(`/api/v1/transactions/month-summary?year=2026&month=10&${TZ}`)).json<Json>();
const link = (credit_id: string, debit_id: string, amount: string) => call('/api/v1/transactions/offsets', { method: 'POST', json: { credit_id, debit_id, amount } });
const complete = (id: string, json: Json) => call(`/api/v1/reminders/${id}/complete`, { method: 'POST', json });
const reminders = async (): Promise<Reminder[]> => (await (await call('/api/v1/reminders')).json<{ items: Reminder[] }>()).items;
const candidates = async (id: string) => (await (await call(`/api/v1/transactions/${id}/payback-candidates`)).json<{ items: { transaction: { id: string } }[] }>()).items.map((i) => i.transaction.id);
const offsetsOf = async (id: string) => (await call(`/api/v1/transactions/${id}/offsets`)).json<{ offset_total: string; reminder_total: string; effective_amount: string; items: { id: string }[] }>();

const debit = (over: Parameters<typeof seedTransaction>[0] = {}) => seedTransaction({ type: 'debit', amount: '100', ...over });
const credit = (over: Parameters<typeof seedTransaction>[0] = {}) => seedTransaction({ type: 'credit', amount: '100', ...over });
/** "Ahalya owes me": a receive reminder for `amount`. */
const owed = (amount: string | null = '700', over: Parameters<typeof seedReminder>[0] = {}) =>
  seedReminder({ direction: 'receive', title: 'Ahalya owes me', amount, counterparty_name: 'Ahalya', due_date: '2026-11-03', ...over });

/** The Ahalya case: a 400 dinner and 200 from Ahalya (not linked yet). */
async function ahalya() {
  const spend = await debit({ amount: '400', counterparty_name: 'Dinner', transaction_at: '2026-10-30T10:00:00.000Z' });
  const money = await credit({ amount: '200', counterparty_name: 'Ahalya', transaction_at: '2026-10-31T01:00:00.000Z' });
  return { spend, money };
}

/** What the agent's SQL view says for October: it must equal the ledger the app's own aggregates read. */
async function agentTotals(): Promise<{ spent: number; income: number }> {
  const out = await runGuardedSql(testDb(), USER_ID, "SELECT ROUND(SUM(spend_amount), 2), ROUND(SUM(income_amount), 2) FROM transactions WHERE substr(local_date, 1, 7) = '2026-10'", { tzOffsetMinutes: 330 });
  if (!out.ok) throw new Error(out.error);
  return { spent: Number(out.rows[0]?.[0] ?? 0), income: Number(out.rows[0]?.[1] ?? 0) };
}

describe('a credit linked to a spend cannot also settle a reminder', () => {
  it('the Ahalya case: the linked 200 is not suggested for the 700 reminder and completing with it is a 409', async () => {
    const rid = await owed();
    const { spend, money } = await ahalya();
    // Before linking, it does look like her payment.
    expect((await reminders())[0]?.suggested_match).toMatchObject({ transaction_id: money, amount: '200.00' });

    expect((await link(money, spend, '200')).status).toBe(201);
    expect((await reminders())[0]?.suggested_match).toBeNull();

    const res = await complete(rid, { transaction_id: money });
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toContain('already used to pay back a spend');
    expect(await rowsOf('reminder_payments')).toHaveLength(0);
    expect((await reminders())[0]).toMatchObject({ status: 'open', paid_total: '0.00', remaining: '700.00' });

    // The dinner cost 200 net, and nothing counts as income.
    expect(await summary()).toMatchObject({ debit_total: '200.00', credit_total: '0.00' });
    expect(await agentTotals()).toEqual({ spent: 200, income: 0 });
  });

  it('a link of part of the credit leaves the rest to the reminder: the suggestion and the payment use the unallocated amount', async () => {
    const rid = await owed();
    const { spend, money } = await ahalya();
    expect((await link(money, spend, '50')).status).toBe(201);
    expect((await reminders())[0]?.suggested_match).toMatchObject({ transaction_id: money, amount: '150.00' });
    expect(await (await complete(rid, { transaction_id: money })).json()).toMatchObject({ status: 'open', paid_total: '150.00', remaining: '550.00' });
    expect(await rowsOf('reminder_payments')).toMatchObject([{ txn_id: money, amount_cents: 15000 }]);
    // Asking for more than is free is refused with the free amount.
    const other = await owed('700', { title: 'Another' });
    const again = await credit({ amount: '200', counterparty_name: 'Ahalya', transaction_at: '2026-10-31T02:00:00.000Z' });
    await link(again, spend, '100');
    const over = await complete(other, { transaction_id: again, amount: '150' });
    expect(over.status).toBe(409);
    expect(JSON.stringify(await over.json())).toContain('₹100.00');
  });
});

describe('a credit that settled a reminder cannot also pay back a spend', () => {
  it('reverse order: once the 200 paid the reminder it cannot be linked, is not a candidate, and is not income', async () => {
    const rid = await owed();
    const { spend, money } = await ahalya();
    expect(await (await complete(rid, { transaction_id: money })).json()).toMatchObject({ status: 'open', paid_total: '200.00', remaining: '500.00' });

    expect((await link(money, spend, '200')).status).toBe(422);
    expect((await link(money, spend, '1')).status).toBe(422);
    expect(await rowsOf('transaction_offsets')).toHaveLength(0);
    expect(await candidates(spend)).not.toContain(money);
    expect(await candidates(money)).toEqual([]);

    expect(await offsetsOf(money)).toMatchObject({ offset_total: '0.00', reminder_total: '200.00', effective_amount: '0.00' });
    expect(await get(money)).toMatchObject({ offset_total: '0.00', reminder_total: '200.00', effective_amount: '0.00' });
    expect(await summary()).toMatchObject({ debit_total: '400.00', credit_total: '0.00' });
    expect(await agentTotals()).toEqual({ spent: 400, income: 0 });
  });

  it('the credit can still be edited, but not below what it already settled', async () => {
    const rid = await owed();
    const { money } = await ahalya();
    await complete(rid, { transaction_id: money });
    const patch = (amount: string) =>
      call(`/api/v1/transactions/${money}`, { method: 'PATCH', json: { amount, type: 'credit', counterparty_name: 'Ahalya', transaction_at: '2026-10-31T01:00:00.000Z' } });
    expect((await patch('150')).status).toBe(422);
    expect((await patch('300')).status).toBe(200);
  });
});

describe('splitting one credit between a link and a reminder', () => {
  it('credit 1000, 300 linked: settling a 1500 reminder pays the 700 that is free; nothing is income', async () => {
    const rid = await owed('1500');
    const hotel = await debit({ amount: '1000', counterparty_name: 'Hotel', transaction_at: '2026-10-30T10:00:00.000Z' });
    const money = await credit({ amount: '1000', counterparty_name: 'Ahalya', transaction_at: '2026-10-31T01:00:00.000Z' });
    await link(money, hotel, '300');
    expect((await reminders())[0]?.suggested_match).toMatchObject({ transaction_id: money, amount: '700.00' });

    expect(await (await complete(rid, { transaction_id: money })).json()).toMatchObject({ status: 'open', paid_total: '700.00', remaining: '800.00' });
    expect(await offsetsOf(money)).toMatchObject({ offset_total: '300.00', reminder_total: '700.00', effective_amount: '0.00' });
    expect(await summary()).toMatchObject({ debit_total: '700.00', credit_total: '0.00' });
    expect(await agentTotals()).toEqual({ spent: 700, income: 0 });
  });

  it('a smaller reminder takes only what it is owed: the remainder of the credit is income', async () => {
    const rid = await owed('500');
    const hotel = await debit({ amount: '1000', counterparty_name: 'Hotel', transaction_at: '2026-10-30T10:00:00.000Z' });
    const money = await credit({ amount: '1000', counterparty_name: 'Ahalya', transaction_at: '2026-10-31T01:00:00.000Z' });
    await link(money, hotel, '300');

    expect(await (await complete(rid, { transaction_id: money })).json()).toMatchObject({ status: 'done', paid_total: '500.00', remaining: '0.00' });
    expect(await offsetsOf(money)).toMatchObject({ effective_amount: '200.00' });
    expect(await summary()).toMatchObject({ debit_total: '700.00', credit_total: '200.00' });
    expect(await agentTotals()).toEqual({ spent: 700, income: 200 });
    // The free 200 can still pay back more spend (another one: this pair is linked already).
    const taxi = await debit({ amount: '300', counterparty_name: 'Taxi', transaction_at: '2026-10-30T12:00:00.000Z' });
    expect((await link(money, taxi, '200')).status).toBe(201);
    expect((await link(money, taxi, '1')).status).toBe(409);
    const cab = await debit({ amount: '300', counterparty_name: 'Cab', transaction_at: '2026-10-30T13:00:00.000Z' });
    expect((await link(money, cab, '1')).status).toBe(422);
  });

  it('a payback-kind credit that settled a reminder lowers spend only by its unallocated part', async () => {
    const rid = await owed('300');
    await debit({ amount: '500', counterparty_name: 'Shop', transaction_at: '2026-10-30T10:00:00.000Z' });
    const refund = await credit({ amount: '400', kind: 'payback', counterparty_name: 'Ahalya', transaction_at: '2026-10-31T01:00:00.000Z' });
    await complete(rid, { transaction_id: refund });
    expect(await summary()).toMatchObject({ debit_total: '400.00', credit_total: '0.00' });
  });
});

describe('capacity comes back when an allocation goes away', () => {
  it('unlinking frees the credit for the reminder', async () => {
    const rid = await owed();
    const { spend, money } = await ahalya();
    await link(money, spend, '200');
    expect((await complete(rid, { transaction_id: money })).status).toBe(409);
    const { items } = await offsetsOf(money);
    expect((await call(`/api/v1/transactions/offsets/${items[0]?.id ?? ''}`, { method: 'DELETE' })).status).toBe(204);
    expect((await complete(rid, { transaction_id: money })).status).toBe(200);
    expect(await rowsOf('reminder_payments')).toMatchObject([{ txn_id: money, amount_cents: 20000 }]);
  });

  it('deleting the reminder removes its payments, so the credit can be linked again', async () => {
    const rid = await owed();
    const { spend, money } = await ahalya();
    await complete(rid, { transaction_id: money });
    expect((await link(money, spend, '200')).status).toBe(422);
    expect((await call(`/api/v1/reminders/${rid}`, { method: 'DELETE' })).status).toBe(204);
    expect(await rowsOf('reminder_payments')).toHaveLength(0);
    expect(await offsetsOf(money)).toMatchObject({ reminder_total: '0.00', effective_amount: '200.00' });
    expect((await link(money, spend, '200')).status).toBe(201);
  });

  it('deleting the credit withdraws its payment and the reminder reopens', async () => {
    const rid = await owed('200');
    const { money } = await ahalya();
    expect(await (await complete(rid, { transaction_id: money })).json()).toMatchObject({ status: 'done' });
    expect((await call(`/api/v1/transactions/${money}`, { method: 'DELETE' })).status).toBe(204);
    expect(await rowsOf('reminder_payments')).toHaveLength(0);
    expect((await reminders())[0]).toMatchObject({ id: rid, status: 'open', paid_total: '0.00' });
  });
});

describe('the credit pool is enforced in the write itself', () => {
  it('a payment that does not fit what is free is not written (a link took the money first)', async () => {
    const rid = await owed();
    const { spend, money } = await ahalya();
    await link(money, spend, '150');
    const row = { reminderId: rid, userId: USER_ID, txnId: money, amountCents: 5001, dueDate: '2026-11-03' };
    expect(await addPayment(testDb(), row, { creditPool: true, today: '2026-12-31' })).toBe(false);
    expect(await rowsOf('reminder_payments')).toHaveLength(0);
    expect(await addPayment(testDb(), { ...row, amountCents: 5000 }, { creditPool: true, today: '2026-12-31' })).toBe(true);
    expect(await rowsOf('reminder_payments')).toHaveLength(1);
  });

  it('retrying the same completion is still a no-op even though the pool is now full', async () => {
    const rid = await owed();
    const { money } = await ahalya();
    expect((await complete(rid, { transaction_id: money })).status).toBe(200);
    expect((await complete(rid, { transaction_id: money })).status).toBe(200);
    expect(await rowsOf('reminder_payments')).toHaveLength(1);
  });
});

describe('bills (pay reminders) are settled by debits and leave spend alone', () => {
  it('a debit that has a payback link and settles a pay reminder: the spend is unchanged by the reminder', async () => {
    const bill = await seedReminder({ direction: 'pay', title: 'Rent', amount: '1000', counterparty_name: 'Landlord', due_date: '2026-11-10' });
    const rent = await debit({ amount: '1000', counterparty_name: 'Landlord', transaction_at: '2026-10-31T01:00:00.000Z' });
    const share = await credit({ amount: '400', counterparty_name: 'Flatmate', transaction_at: '2026-10-31T02:00:00.000Z' });
    expect((await link(share, rent, '400')).status).toBe(201);
    expect(await (await complete(bill, { transaction_id: rent })).json()).toMatchObject({ status: 'done', paid_total: '1000.00' });

    expect(await get(rent)).toMatchObject({ offset_total: '400.00', reminder_total: '0.00', effective_amount: '600.00' });
    expect(await summary()).toMatchObject({ debit_total: '600.00', credit_total: '0.00' });
    expect(await agentTotals()).toEqual({ spent: 600, income: 0 });
    // The flatmate's money is still fully linked, and a debit takes no reminder allocation.
    expect(await offsetsOf(share)).toMatchObject({ offset_total: '400.00', reminder_total: '0.00', effective_amount: '0.00' });
  });
});
