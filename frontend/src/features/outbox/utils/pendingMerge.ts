import { parseISO } from "date-fns";

import { transactionInCalendarMonth } from "@/features/transactions/cache/transactionListCache";
import type {
  DayTransactionSummary,
  TransactionRow,
} from "@/features/transactions/types";
import { transactionCalendarDayKey } from "@/features/transactions/utils/buildTransactionFlashListData";
import { compareScheduledRows, isScheduledRow } from "@/features/transactions/utils/scheduled";
import { todayDayKey } from "@/features/transactions/utils/transactionsCalendar";
import { defaultKindFor, kindOf } from "@/features/transactions/utils/transactionKind";
import type { OutboxItem } from "@/lib/outbox/outboxTypes";
import { toPaise } from "@/utils/paise";

/**
 * A manual entry still waiting in the outbox, shaped like a server row so list rows can draw it.
 * UI only: these are merged in at view-model level and never written into the query cache.
 */
export type PendingTransactionRow = TransactionRow & {
  pending: true;
  /** The outbox item behind it (same as `id`). */
  outboxId: string;
};

export function isPendingTransactionRow(
  tx: TransactionRow,
): tx is PendingTransactionRow {
  return (tx as Partial<PendingTransactionRow>).pending === true;
}

/** Integer paise as a signed decimal string (`-0.50`, `1250.00`); `paiseToAmountString` drops the sign below one rupee. */
function paiseToSignedAmount(paise: number): string {
  const abs = Math.abs(paise);
  return `${paise < 0 ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function pendingRowFromItem(
  item: OutboxItem,
  userId: string,
): PendingTransactionRow | null {
  if (item.kind !== "manual" || !item.preview) {
    return null;
  }
  const { preview } = item;
  const createdAt = new Date(item.createdAt).toISOString();
  // The device's day stands in for the server's `local_date` until the entry syncs.
  const localDay = transactionCalendarDayKey(preview.transaction_at);
  return {
    id: item.id,
    user_id: userId,
    amount: preview.amount,
    type: preview.type,
    counterparty_name: preview.counterparty_name,
    counterparty_type: preview.counterparty_type,
    counterparty_normalized: null,
    kind: preview.kind ?? defaultKindFor(preview.type, preview.counterparty_type),
    offset_total: "0.00",
    effective_amount: preview.amount,
    merchant: preview.counterparty_name,
    category: preview.category,
    category_id: preview.category_id,
    category_icon_name: preview.category_icon_name,
    category_color: preview.category_color,
    recurring_item_id: null,
    brand_id: item.body?.brand_id ?? null,
    note: preview.note,
    detected_via: "manual",
    transaction_at: preview.transaction_at,
    created_at: createdAt,
    updated_at: createdAt,
    deleted_at: null,
    receipt_url: null,
    voice_url: null,
    local_date: localDay,
    scheduled: localDay > todayDayKey(),
    pending: true,
    outboxId: item.id,
  };
}

/** Pending manual entries of the user, in outbox order. */
export function pendingRowsFromItems(
  items: readonly OutboxItem[],
  userId: string | null | undefined,
): PendingTransactionRow[] {
  if (!userId) {
    return [];
  }
  const rows: PendingTransactionRow[] = [];
  for (const item of items) {
    const row = pendingRowFromItem(item, userId);
    if (row) {
      rows.push(row);
    }
  }
  return rows;
}

function newestFirst(a: TransactionRow, b: TransactionRow): number {
  return parseISO(b.transaction_at).getTime() - parseISO(a.transaction_at).getTime();
}

/**
 * A waiting entry dated after today is scheduled: like a saved one it counts nowhere until its day, so every overlay
 * below leaves it out (totals, recent, day and month lists) and `pendingScheduled` hands it to the Scheduled section.
 */
function counting(
  pending: readonly PendingTransactionRow[],
  now: Date,
): readonly PendingTransactionRow[] {
  return pending.some((row) => isScheduledRow(row, now))
    ? pending.filter((row) => !isScheduledRow(row, now))
    : pending;
}

/** The waiting entries dated after today, soonest first: the Scheduled section's share of the outbox. */
export function pendingScheduled(
  pending: readonly PendingTransactionRow[],
  now: Date = new Date(),
): PendingTransactionRow[] {
  return pending.filter((row) => isScheduledRow(row, now)).sort(compareScheduledRows);
}

/** Home "Recent": the server's rows plus the waiting ones, newest first, cut to `limit`. */
export function mergePendingRecent(
  serverRows: readonly TransactionRow[],
  pending: readonly PendingTransactionRow[],
  limit: number,
  now: Date = new Date(),
): TransactionRow[] {
  const counted = counting(pending, now);
  if (counted.length === 0) {
    return serverRows.slice(0, limit);
  }
  return [...counted, ...serverRows].sort(newestFirst).slice(0, limit);
}

export function pendingInMonth(
  pending: readonly PendingTransactionRow[],
  year: number,
  monthIndex0: number,
  now: Date = new Date(),
): PendingTransactionRow[] {
  return counting(pending, now).filter((row) =>
    transactionInCalendarMonth(row, year, monthIndex0 + 1),
  );
}

export function pendingOnDay(
  pending: readonly PendingTransactionRow[],
  dayKey: string,
  now: Date = new Date(),
): PendingTransactionRow[] {
  return counting(pending, now).filter(
    (row) => transactionCalendarDayKey(row.transaction_at) === dayKey,
  );
}

export type PendingTotals = {
  /** Spend waiting to sync (a transfer is in neither total, like on the server). */
  debitPaise: number;
  /** Income waiting to sync. */
  creditPaise: number;
  count: number;
};

/**
 * What the waiting entries add to the month's totals, by the server's rule: a spend is a debit that is not a
 * transfer, income is a credit that is not a transfer. One definition, used by every overlay below.
 */
export function pendingTotals(
  pending: readonly PendingTransactionRow[],
  now: Date = new Date(),
): PendingTotals {
  const counted = counting(pending, now);
  let debitPaise = 0;
  let creditPaise = 0;
  for (const row of counted) {
    if (kindOf(row) === "transfer") {
      continue;
    }
    if (row.type === "credit") {
      creditPaise += toPaise(row.amount);
    } else {
      debitPaise += toPaise(row.amount);
    }
  }
  return { debitPaise, creditPaise, count: counted.length };
}

/** `"1200.00"` + paise -> `"1250.50"`; the API's decimal strings stay exact. */
export function addPaiseToAmount(amount: string | undefined, paise: number): string {
  return paiseToSignedAmount(toPaise(amount) + paise);
}

/** Month stats (home hero, month summary): the server's totals plus what is waiting. */
export function addPendingToMonthTotals(
  totals: { debit_total: string; credit_total: string; net: string; transaction_count: number },
  pending: PendingTotals,
): { debit_total: string; credit_total: string; net: string; transaction_count: number } {
  if (pending.count === 0) {
    return totals;
  }
  return {
    debit_total: addPaiseToAmount(totals.debit_total, pending.debitPaise),
    credit_total: addPaiseToAmount(totals.credit_total, pending.creditPaise),
    net: addPaiseToAmount(totals.net, pending.creditPaise - pending.debitPaise),
    transaction_count: totals.transaction_count + pending.count,
  };
}

/** Per-day totals with the waiting entries added to their days (a new day is created when needed). */
export function addPendingToDaySummaries(
  summaries: Record<string, DayTransactionSummary>,
  pending: readonly PendingTransactionRow[],
  now: Date = new Date(),
): Record<string, DayTransactionSummary> {
  const counted = counting(pending, now);
  if (counted.length === 0) {
    return summaries;
  }
  const next = { ...summaries };
  for (const row of counted) {
    const date = transactionCalendarDayKey(row.transaction_at);
    const current = next[date];
    const { debitPaise, creditPaise } = pendingTotals([row], now);
    const credit = toPaise(current?.credit_total) + creditPaise;
    const debit = toPaise(current?.debit_total) + debitPaise;
    next[date] = {
      ...current,
      date,
      credit_total: paiseToSignedAmount(credit),
      debit_total: paiseToSignedAmount(debit),
      net: paiseToSignedAmount(credit - debit),
      transaction_count: (current?.transaction_count ?? 0) + 1,
    };
  }
  return next;
}
