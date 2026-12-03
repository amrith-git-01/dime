import { setStoredTimezone } from "@/utils/clockZone";

import type { TransactionRow } from "../../types";
import { SCHEDULED_SECTION_KEY, flattenTransactionListSections } from "../buildTransactionFlashListData";
import { buildListSections, buildScheduledSection } from "../monthListFilter";
import {
  compareScheduledRows,
  formatScheduledDay,
  isScheduledRow,
  rowLocalDay,
  scheduledDayOfInstant,
  scheduledHint,
  scheduledToastMessage,
} from "../scheduled";

/** Tue 1 Dec 2026, local midday. */
const NOW = new Date(2026, 11, 1, 12, 0, 0);

function row(over: Partial<TransactionRow>): TransactionRow {
  return {
    id: "t1",
    amount: "100.00",
    type: "debit",
    transaction_at: "2026-11-15T10:00:00.000Z",
    ...over,
  } as TransactionRow;
}

describe("scheduled in the stored timezone", () => {
  afterEach(() => setStoredTimezone(null));

  it("reads today the way the server does (the stored timezone), not the device's", () => {
    const at = new Date("2026-12-01T12:00:00Z"); // 1 Dec in Pago Pago (UTC-11), already 2 Dec in Kiritimati (UTC+14)
    const tomorrow = row({ local_date: "2026-12-02" });
    setStoredTimezone("Pacific/Pago_Pago");
    expect(isScheduledRow(tomorrow, at)).toBe(true);
    expect(scheduledDayOfInstant("2026-12-02T20:00:00Z", at)).toBe("2026-12-02");
    setStoredTimezone("Pacific/Kiritimati");
    expect(isScheduledRow(tomorrow, at)).toBe(false);
    expect(scheduledDayOfInstant("2026-12-01T20:00:00Z", at)).toBeNull();
  });
});

describe("isScheduledRow", () => {
  it("is true only when the row's day is after today (read against the clock)", () => {
    expect(isScheduledRow(row({ local_date: "2026-12-02" }), NOW)).toBe(true);
    expect(isScheduledRow(row({ local_date: "2026-12-01" }), NOW)).toBe(false);
    expect(isScheduledRow(row({ local_date: "2026-11-30" }), NOW)).toBe(false);
  });

  it("does not trust a stale flag once its day has come (a row cached before midnight)", () => {
    expect(isScheduledRow(row({ local_date: "2026-12-01", scheduled: true }), NOW)).toBe(false);
    expect(isScheduledRow(row({ local_date: "2026-12-05", scheduled: false }), NOW)).toBe(true);
  });

  it("falls back to the flag for a row with no day, and to not scheduled when it has neither", () => {
    expect(isScheduledRow(row({ scheduled: true }), NOW)).toBe(true);
    expect(isScheduledRow(row({ scheduled: false }), NOW)).toBe(false);
    expect(isScheduledRow(row({ transaction_at: "2027-03-01T10:00:00.000Z" }), NOW)).toBe(false);
  });
});

describe("labels", () => {
  it("formats the day like the list shows it", () => {
    expect(formatScheduledDay("2026-12-05")).toBe("Sat, 5 Dec");
  });

  it("builds the hint under the date field and the save toast", () => {
    expect(scheduledHint("2026-12-05")).toBe("Scheduled · counts from Sat, 5 Dec");
    expect(scheduledToastMessage("2026-12-05")).toBe("Scheduled for 5 Dec");
  });

  it("reads a row's day: the server's, else the device's day of its instant", () => {
    expect(rowLocalDay(row({ local_date: "2026-12-05" }))).toBe("2026-12-05");
    expect(rowLocalDay(row({ transaction_at: new Date(2026, 11, 7, 9, 0).toISOString() }))).toBe("2026-12-07");
  });

  it("names the day of an instant only when it is after today", () => {
    expect(scheduledDayOfInstant(new Date(2026, 11, 5, 9, 0).toISOString(), NOW)).toBe("2026-12-05");
    expect(scheduledDayOfInstant(new Date(2026, 11, 1, 23, 0).toISOString(), NOW)).toBeNull();
  });
});

describe("the Scheduled section", () => {
  const a = row({ id: "a", local_date: "2026-12-10", transaction_at: "2026-12-10T09:00:00.000Z" });
  const b = row({ id: "b", local_date: "2026-12-03", transaction_at: "2026-12-03T14:00:00.000Z" });
  const c = row({ id: "c", local_date: "2026-12-03", transaction_at: "2026-12-03T06:00:00.000Z" });
  const past = row({ id: "p", local_date: "2026-11-20", transaction_at: "2026-11-20T09:00:00.000Z" });

  it("orders by day, then time, soonest first", () => {
    expect([a, b, c].sort(compareScheduledRows).map((r) => r.id)).toEqual(["c", "b", "a"]);
    expect(buildScheduledSection([a, b, c])?.data.map((r) => r.id)).toEqual(["c", "b", "a"]);
  });

  it("is hidden when empty", () => {
    expect(buildScheduledSection([])).toBeNull();
    expect(buildListSections([past], "newest").map((s) => s.key)).not.toContain(SCHEDULED_SECTION_KEY);
  });

  it("comes first whatever the sort", () => {
    for (const sort of ["newest", "oldest", "amount"] as const) {
      const keys = buildListSections([past], sort, [a]).map((s) => s.key);
      expect(keys[0]).toBe(SCHEDULED_SECTION_KEY);
      expect(keys.length).toBeGreaterThan(1);
    }
    // Nothing else this month: the Scheduled section is still shown.
    expect(buildListSections([], "amount", [a]).map((s) => s.key)).toEqual([SCHEDULED_SECTION_KEY]);
  });

  it("flattens to a counted header and rows that show their date", () => {
    const items = flattenTransactionListSections(buildListSections([past], "newest", [a, b]), {});
    expect(items[0]).toMatchObject({ kind: "header", title: "Scheduled", scheduledCount: 2 });
    expect(items[1]).toMatchObject({ kind: "row", id: "b", showDate: true });
    expect(items[2]).toMatchObject({ kind: "row", id: "a", showDate: true });
    // The day sections below carry neither.
    const dayHeader = items.find((i) => i.kind === "header" && i.id !== "header:scheduled");
    expect(dayHeader).toMatchObject({ kind: "header" });
    expect(dayHeader && "scheduledCount" in dayHeader).toBe(false);
    const pastRow = items.find((i) => i.kind === "row" && i.id === "p");
    expect(pastRow && "showDate" in pastRow).toBe(false);
  });
});
