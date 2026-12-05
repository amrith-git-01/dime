import type { TransactionRow } from "../../types";
import { creditSummary } from "../paybackSummary";
import { transactionBadges } from "../transactionDisplay";

// Jest hoists these above the imports.
jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({ setBackgroundColorAsync: jest.fn(() => Promise.resolve()) }));

function row(over: Partial<TransactionRow>): TransactionRow {
  return {
    id: "t1",
    amount: "1000.00",
    type: "debit",
    transaction_at: "2026-11-15T10:00:00.000Z",
    ...over,
  } as TransactionRow;
}

describe("transactionBadges", () => {
  it("gives everyday spend and income no badge", () => {
    expect(transactionBadges(row({ kind: "spend" }))).toEqual([]);
    expect(transactionBadges(row({ type: "credit", kind: "income" }))).toEqual([]);
  });

  it("marks a spend someone paid back and the money that paid it back", () => {
    expect(transactionBadges(row({ kind: "spend", offset_total: "1000.00" }))).toEqual(["paidBack"]);
    expect(transactionBadges(row({ type: "credit", kind: "income", offset_total: "500.00" }))).toEqual(["paysBack"]);
  });

  it("does not add a link badge when nothing is linked", () => {
    expect(transactionBadges(row({ kind: "spend", offset_total: "0.00" }))).toEqual([]);
  });

  it("shows a linked refund once, as Payback", () => {
    expect(transactionBadges(row({ type: "credit", kind: "payback", offset_total: "1000.00" }))).toEqual(["payback"]);
  });

  it("marks a row dated after today as scheduled, first, and stops once its day has come", () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 1, 12, 0, 0));
    try {
      expect(transactionBadges(row({ kind: "spend", local_date: "2026-12-05", scheduled: true }))).toEqual(["scheduled"]);
      expect(transactionBadges(row({ kind: "transfer", local_date: "2026-12-05", needs_review: true }))).toEqual([
        "scheduled",
        "transfer",
        "review",
      ]);
      expect(transactionBadges(row({ kind: "spend", local_date: "2026-12-01", scheduled: true }))).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("keeps transfer and review badges in order", () => {
    expect(transactionBadges(row({ kind: "transfer", needs_review: true }))).toEqual(["transfer", "review"]);
  });
});

describe("creditSummary", () => {
  it("says a fully linked credit is not income, with no ₹0 remainder", () => {
    const text = creditSummary("income", "1000.00", "0.00");
    expect(text).toContain("isn't income");
    expect(text).not.toContain("other");
  });

  it("says what is left of an income credit is income", () => {
    expect(creditSummary("income", "3000.00", "2000.00")).toContain("counts as income");
  });

  it("says what is left of a refund lowers spend", () => {
    expect(creditSummary("payback", "300.00", "200.00")).toContain("lowers your spend");
  });

  // The rupee formatter puts a (non-breaking) space after the sign.
  const plain = (text: string): string => text.replace(/\s+/g, " ");

  it("names the part that settled a reminder next to the part that paid back spends", () => {
    expect(plain(creditSummary("income", "200.00", "500.00", "300.00"))).toBe(
      "₹ 200.00 pays back spends · ₹ 300.00 settled a reminder · the other ₹ 500.00 counts as income",
    );
  });

  it("says a credit that only settled a reminder is not income, with no link wording", () => {
    const text = plain(creditSummary("income", "0.00", "0.00", "200.00"));
    expect(text).toBe("₹ 200.00 settled a reminder, so it isn't income");
    expect(text).not.toContain("pays back");
  });

  it("a refund that settled a reminder lowers spend only by what is left", () => {
    expect(plain(creditSummary("payback", "0.00", "100.00", "300.00"))).toBe(
      "₹ 300.00 settled a reminder · the other ₹ 100.00 lowers your spend",
    );
  });
});
