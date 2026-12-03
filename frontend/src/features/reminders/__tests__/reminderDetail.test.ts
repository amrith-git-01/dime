import { formatInrAmount } from "@/utils/currency";

import type { Reminder } from "../types";
import { detailProgress, detailStatus, suggestionLine } from "../utils/reminderDetail";
import { payLimitHint } from "../utils/reminderLabels";

// 31 Oct 2026.
const TODAY = new Date(2026, 9, 31, 10, 0);

function reminder(over: Partial<Reminder> = {}): Reminder {
  return {
    id: "r1",
    direction: "receive",
    title: "Dinner split",
    amount: "700.00",
    counterparty_name: "Ahalya",
    upi_id: null,
    due_date: "2026-11-02",
    cadence: "none",
    lead_days: null,
    effective_lead_days: [],
    remind_time: null,
    timezone: "Asia/Kolkata",
    status: "open",
    completed_at: null,
    next_fire_at: null,
    suggested_match: null,
    ...over,
  };
}

describe("detailStatus", () => {
  it("says when an open reminder is due", () => {
    expect(detailStatus(reminder({ due_date: "2026-11-02" }), TODAY)).toEqual({
      text: "Due in 2 days",
      tone: "soon",
    });
    expect(detailStatus(reminder({ due_date: "2026-10-31" }), TODAY).text).toBe("Due today");
    expect(detailStatus(reminder({ due_date: "2026-11-01" }), TODAY).text).toBe("Due tomorrow");
  });

  it("says how late an overdue one is, in the danger tone", () => {
    expect(detailStatus(reminder({ due_date: "2026-10-28" }), TODAY)).toEqual({
      text: "Overdue by 3 days",
      tone: "overdue",
    });
    expect(detailStatus(reminder({ due_date: "2026-10-30" }), TODAY).text).toBe("Overdue by 1 day");
  });

  it("says when a closed one was settled", () => {
    expect(
      detailStatus(
        reminder({ status: "done", completed_at: "2026-11-28T10:00:00+05:30" }),
        TODAY,
      ),
    ).toEqual({ text: "Received on 28 Nov", tone: "closed" });
    expect(
      detailStatus(
        reminder({ direction: "pay", status: "done", completed_at: "2026-11-28T10:00:00+05:30" }),
        TODAY,
      ).text,
    ).toBe("Paid on 28 Nov");
    expect(detailStatus(reminder({ status: "dismissed" }), TODAY).text).toBe("Dismissed");
    expect(detailStatus(reminder({ status: "done" }), TODAY).text).toBe("Received");
  });
});

describe("detailProgress", () => {
  it("shows how much is covered and what is left", () => {
    const progress = detailProgress(reminder({ paid_total: "270.00", remaining: "430.00" }));
    expect(progress?.fraction).toBeCloseTo(270 / 700);
    expect(progress?.label).toBe(
      `${formatInrAmount(270)} of ${formatInrAmount(700)} received · ${formatInrAmount(430)} left`,
    );
  });

  it("says paid for money going out", () => {
    const progress = detailProgress(
      reminder({ direction: "pay", paid_total: "100.00", remaining: "600.00" }),
    );
    expect(progress?.label).toContain(`of ${formatInrAmount(700)} paid`);
  });

  it("is absent with nothing paid, no amount, or a closed reminder", () => {
    expect(detailProgress(reminder())).toBeNull();
    expect(detailProgress(reminder({ amount: null, paid_total: "10.00" }))).toBeNull();
    expect(
      detailProgress(reminder({ status: "done", paid_total: "270.00", remaining: "430.00" })),
    ).toBeNull();
  });
});

describe("suggestionLine", () => {
  it("names the amount, the other side and the day", () => {
    const line = suggestionLine(
      reminder(),
      { transaction_id: "t1", amount: "270.00", display_name: "Ahalya", date: "2026-10-28" },
      TODAY,
    );
    expect(line.startsWith(`${formatInrAmount("270.00")} from Ahalya on `)).toBe(true);
    expect(
      suggestionLine(
        reminder({ direction: "pay" }),
        { transaction_id: "t1", amount: "270.00", display_name: "Ravi", date: "" },
        TODAY,
      ),
    ).toBe(`${formatInrAmount("270.00")} to Ravi`);
  });
});

describe("payLimitHint", () => {
  it("explains a missing QR code or Pay now above the limit, only for open reminders", () => {
    const big = "9999999.00";
    expect(payLimitHint(reminder({ amount: big }))).toContain("no QR code");
    expect(payLimitHint(reminder({ direction: "pay", amount: big, upi_id: "a@b" }))).toContain(
      "Pay now works up to",
    );
    expect(payLimitHint(reminder({ direction: "pay", amount: big }))).toBeNull();
    expect(payLimitHint(reminder({ amount: big, status: "done" }))).toBeNull();
    expect(payLimitHint(reminder({ amount: "10.00" }))).toBeNull();
  });
});
