import type { PendingTransactionRow } from "@/features/outbox/utils/pendingMerge";
import type { TransactionRow } from "@/features/transactions/types";
import { DEFAULT_LIST_CRITERIA } from "@/features/transactions/utils/monthListFilter";
import { renderHookWithClient } from "@/test-utils/renderHookWithClient";
import { createTestQueryClient } from "@/test-utils/testQueryClient";

import { useTransactionsMonthListModel } from "../useTransactionsMonthListModel";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));

jest.mock("@/features/categories/hooks/useCategories", () => ({
  useCategories: () => ({ categories: [], isLoading: false }),
}));

let mockPending: PendingTransactionRow[] = [];
jest.mock("@/features/outbox/hooks/usePendingTransactions", () => ({
  usePendingTransactions: () => ({ pendingRows: mockPending }),
}));

let mockMonthRows: TransactionRow[] = [];
let mockMonthSummary: unknown;
jest.mock("@/features/transactions/hooks/useTransactionsOverviewQueries", () => ({
  useTransactionsMonthInfiniteQuery: () => ({
    data: { pages: [{ items: mockMonthRows, has_more: false }], pageParams: [0] },
    fetchNextPage: jest.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    isPending: false,
    isError: false,
    isFetchNextPageError: false,
    isRefetching: false,
    refetch: jest.fn(),
  }),
  useMonthSummaryQuery: () => ({ data: mockMonthSummary }),
}));

let mockScheduled: TransactionRow[] = [];
const mockScheduledQuery = jest.fn((_options?: { enabled?: boolean }) => ({ data: { items: mockScheduled } }));
jest.mock("@/features/transactions/hooks/useScheduledTransactionsQuery", () => ({
  useScheduledTransactionsQuery: (options?: { enabled?: boolean }) => mockScheduledQuery(options),
}));

function row(id: string, over: Partial<TransactionRow> = {}): TransactionRow {
  return {
    id,
    user_id: "u1",
    amount: "100.00",
    type: "debit",
    kind: "spend",
    counterparty_name: id,
    counterparty_type: "merchant",
    counterparty_normalized: null,
    merchant: id,
    category: null,
    category_id: null,
    category_icon_name: null,
    category_color: null,
    note: null,
    detected_via: "manual",
    transaction_at: "2026-12-01T05:00:00.000Z",
    created_at: "2026-12-01T05:00:00.000Z",
    updated_at: "2026-12-01T05:00:00.000Z",
    deleted_at: null,
    receipt_url: null,
    voice_url: null,
    ...over,
  };
}

const noop = () => undefined;
function render(month: { year: number; monthIndex0: number }, criteria = DEFAULT_LIST_CRITERIA) {
  return renderHookWithClient(createTestQueryClient(), () =>
    useTransactionsMonthListModel({
      month,
      canGoPrevMonth: true,
      canGoNextMonth: true,
      onPrevMonth: noop,
      onNextMonth: noop,
      criteria,
      onCriteriaChange: noop,
    }),
  );
}

const DEC = { year: 2026, monthIndex0: 11 };

beforeEach(() => {
  // Only the clock is faked: the hook harness waits on real timers.
  jest.useFakeTimers({
    now: new Date(2026, 11, 1, 12, 0, 0),
    doNotFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "nextTick", "queueMicrotask"],
  });
  mockMonthRows = [row("today", { local_date: "2026-12-01" })];
  mockScheduled = [
    row("later", { local_date: "2026-12-20", scheduled: true, transaction_at: "2026-12-20T05:00:00.000Z" }),
    row("soon", { local_date: "2026-12-05", scheduled: true, transaction_at: "2026-12-05T05:00:00.000Z" }),
  ];
  mockPending = [];
  mockMonthSummary = undefined;
  mockScheduledQuery.mockClear();
});
afterEach(() => jest.useRealTimers());

describe("the Transactions tab's Scheduled section", () => {
  it("comes first in the current month, soonest day first, with its count", () => {
    const hook = render(DEC);
    const items = hook.current.listItems;
    expect(items[0]).toMatchObject({ kind: "header", title: "Scheduled", scheduledCount: 2 });
    expect(items.slice(1, 3).map((i) => i.id)).toEqual(["soon", "later"]);
    expect(items[3]).toMatchObject({ kind: "header", title: "Today" });
    expect(hook.current.transactionCount).toBe(1); // the totals line and count are of what counts
  });

  it("shows a waiting offline entry dated ahead in it, among the saved ones by day", () => {
    mockPending = [
      row("offline", { local_date: "2026-12-10", scheduled: true, transaction_at: "2026-12-10T05:00:00.000Z", pending: true, outboxId: "o1" } as Partial<TransactionRow>) as PendingTransactionRow,
    ];
    const hook = render(DEC);
    expect(hook.current.listItems.filter((i) => i.kind === "row").map((i) => i.id)).toEqual(["soon", "offline", "later", "today"]);
  });

  it("does not fetch or show it when another month is open", () => {
    const hook = render({ year: 2026, monthIndex0: 10 });
    expect(mockScheduledQuery).toHaveBeenCalledWith({ enabled: false });
    expect(hook.current.listItems.some((i) => i.id === "header:scheduled")).toBe(false);
  });

  it("is hidden when nothing is scheduled, and an empty month still shows it", () => {
    mockScheduled = [];
    expect(render(DEC).current.listItems.some((i) => i.id === "header:scheduled")).toBe(false);

    mockScheduled = [row("soon", { local_date: "2026-12-05", scheduled: true })];
    mockMonthRows = [];
    const hook = render(DEC);
    expect(hook.current.isEmpty).toBe(false);
    expect(hook.current.listItems[0]).toMatchObject({ title: "Scheduled", scheduledCount: 1 });
  });

  it("leaves out a row whose day has come since it was cached", () => {
    mockScheduled = [row("matured", { local_date: "2026-12-01", scheduled: true })];
    expect(render(DEC).current.listItems.some((i) => i.id === "header:scheduled")).toBe(false);
  });

  it("follows the search and filters like the rest of the list", () => {
    const hook = render(DEC, { ...DEFAULT_LIST_CRITERIA, search: "soon" });
    expect(hook.current.listItems.filter((i) => i.kind === "row").map((i) => i.id)).toEqual(["soon"]);
  });
});
