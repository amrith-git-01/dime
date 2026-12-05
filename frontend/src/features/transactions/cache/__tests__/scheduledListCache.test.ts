import type { InfiniteData } from "@tanstack/react-query";

import { createTestQueryClient } from "@/test-utils/testQueryClient";

import { transactionsQueryKeys } from "../../queryKeys";
import type { ScheduledTransactionsResponse, TransactionListPage, TransactionRow } from "../../types";
import { invalidateTransactionAggregates } from "../invalidateTransactionQueries";
import {
  applyTransactionInsertToListCaches,
  applyTransactionRemoveFromListCaches,
  applyTransactionUpdateToListCaches,
} from "../transactionListCache";

const TZ = "Asia/Kolkata";
const KEYS = {
  home: transactionsQueryKeys.home("u1", TZ),
  month: transactionsQueryKeys.monthPages("u1", 2026, 12, TZ),
  scheduled: transactionsQueryKeys.scheduled("u1"),
};

function row(over: Partial<TransactionRow>): TransactionRow {
  return {
    id: "t1",
    user_id: "u1",
    amount: "10.00",
    type: "debit",
    counterparty_name: "Swiggy",
    counterparty_type: "merchant",
    counterparty_normalized: null,
    merchant: "Swiggy",
    category: null,
    category_id: null,
    category_icon_name: null,
    category_color: null,
    note: null,
    detected_via: "manual",
    transaction_at: "2026-12-01T08:00:00.000Z",
    created_at: "2026-12-01T08:00:00.000Z",
    updated_at: "2026-12-01T08:00:00.000Z",
    deleted_at: null,
    receipt_url: null,
    voice_url: null,
    local_date: "2026-12-01",
    ...over,
  };
}

const ahead = (id: string, day: string) => row({ id, local_date: day, scheduled: true, transaction_at: `${day}T08:00:00.000Z` });

function seed() {
  const qc = createTestQueryClient();
  const month: InfiniteData<TransactionListPage> = { pages: [{ items: [row({ id: "old" })], has_more: false }], pageParams: [0] };
  qc.setQueryData(KEYS.month, month);
  qc.setQueryData(KEYS.home, { recent_transactions: [row({ id: "old" })] });
  qc.setQueryData<ScheduledTransactionsResponse>(KEYS.scheduled, { items: [ahead("later", "2026-12-20")] });
  return qc;
}
type Client = ReturnType<typeof seed>;
const monthIds = (qc: Client) => qc.getQueryData<InfiniteData<TransactionListPage>>(KEYS.month)?.pages[0]?.items.map((r) => r.id);
const recentIds = (qc: Client) => qc.getQueryData<{ recent_transactions: TransactionRow[] }>(KEYS.home)?.recent_transactions.map((r) => r.id);
const scheduledIds = (qc: Client) => qc.getQueryData<ScheduledTransactionsResponse>(KEYS.scheduled)?.items.map((r) => r.id);

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 11, 1, 12, 0, 0) });
});
afterEach(() => jest.useRealTimers());

describe("scheduled rows in the list caches", () => {
  it("an inserted scheduled row goes to the scheduled list (by day), never to the month or home recent", () => {
    const qc = seed();
    applyTransactionInsertToListCaches(qc, { userId: "u1", timezone: TZ, row: ahead("soon", "2026-12-05") });
    expect(scheduledIds(qc)).toEqual(["soon", "later"]);
    expect(monthIds(qc)).toEqual(["old"]);
    expect(recentIds(qc)).toEqual(["old"]);
  });

  it("an inserted row that counts still goes to the month and home recent, not the scheduled list", () => {
    const qc = seed();
    applyTransactionInsertToListCaches(qc, { userId: "u1", timezone: TZ, row: row({ id: "new" }) });
    expect(monthIds(qc)).toEqual(["new", "old"]);
    expect(recentIds(qc)).toEqual(["new", "old"]);
    expect(scheduledIds(qc)).toEqual(["later"]);
  });

  it("an edit that moves a row into the future takes it out of the month and recent and into the scheduled list", () => {
    const qc = seed();
    applyTransactionUpdateToListCaches(qc, { userId: "u1", timezone: TZ, row: ahead("old", "2026-12-08") });
    expect(monthIds(qc)).toEqual([]);
    expect(recentIds(qc)).toEqual([]);
    expect(scheduledIds(qc)).toEqual(["old", "later"]);
  });

  it("an edit that moves a scheduled row to a day that counts takes it out of the scheduled list", () => {
    const qc = seed();
    applyTransactionUpdateToListCaches(qc, { userId: "u1", timezone: TZ, row: row({ id: "later", transaction_at: "2026-12-01T09:00:00.000Z" }) });
    expect(scheduledIds(qc)).toEqual([]);
    expect(monthIds(qc)).toEqual(["later", "old"]);
  });

  it("an edit that keeps a row scheduled re-sorts the list", () => {
    const qc = seed();
    applyTransactionInsertToListCaches(qc, { userId: "u1", timezone: TZ, row: ahead("soon", "2026-12-05") });
    applyTransactionUpdateToListCaches(qc, { userId: "u1", timezone: TZ, row: ahead("soon", "2026-12-28") });
    expect(scheduledIds(qc)).toEqual(["later", "soon"]);
  });

  it("deleting a scheduled row removes it from the scheduled list", () => {
    const qc = seed();
    applyTransactionRemoveFromListCaches(qc, { userId: "u1", timezone: TZ, transactionId: "later" });
    expect(scheduledIds(qc)).toEqual([]);
  });

  it("the scheduled list is refetched with the other aggregates after a write", () => {
    const qc = seed();
    invalidateTransactionAggregates(qc);
    expect(qc.getQueryState(KEYS.scheduled)?.isInvalidated).toBe(true);
    expect(qc.getQueryState(KEYS.month)?.isInvalidated).toBe(false);
  });
});
