import type { Reminder } from "@/features/reminders/types";
import { renderHookWithClient } from "@/test-utils/renderHookWithClient";
import { createTestQueryClient } from "@/test-utils/testQueryClient";

import { useBudgetRecurringModel } from "../useBudgetRecurringModel";

const mockNav = { navigate: jest.fn() };
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => mockNav,
}));
jest.mock("@/hooks/useCurrentDay", () => ({ useCurrentDay: () => new Date(2026, 9, 31) }));
jest.mock("@/lib/haptics/nativeHaptics", () => ({
  triggerHaptic: jest.fn(() => Promise.resolve()),
}));
jest.mock("@/lib/tour/tourEvents", () => ({
  emitTourEvent: jest.fn(),
  tourEventNames: { recurringOpened: "recurringOpened" },
}));
jest.mock("@/features/recurring/hooks/useRecurringQuery", () => ({
  useRecurringQuery: () => ({ data: undefined, isPending: false, isError: false, refetch: jest.fn() }),
}));

const mockOpen = { value: {} as Record<string, unknown> };
const mockDone = { value: {} as Record<string, unknown> };
jest.mock("@/features/reminders/hooks/useRemindersQuery", () => ({
  useRemindersQuery: (status: string) => (status === "open" ? mockOpen.value : mockDone.value),
}));

function reminder(id: string, over: Partial<Reminder> = {}): Reminder {
  return {
    id,
    direction: "pay",
    title: `Item ${id}`,
    amount: null,
    counterparty_name: null,
    upi_id: null,
    due_date: "2026-11-05",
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

const query = (over: Record<string, unknown>) => ({
  data: undefined,
  isPending: false,
  isError: false,
  refetch: jest.fn(),
  ...over,
});

function render() {
  return renderHookWithClient(createTestQueryClient(), () => useBudgetRecurringModel());
}

beforeEach(() => {
  jest.clearAllMocks();
  mockOpen.value = query({ data: [] });
  mockDone.value = query({ data: [] });
});

describe("useBudgetRecurringModel reminders", () => {
  it("lists the open reminders soonest due first, overdue ones leading", () => {
    mockOpen.value = query({
      data: [
        reminder("later", { due_date: "2026-12-20" }),
        reminder("soon", { due_date: "2026-11-02" }),
        reminder("late", { due_date: "2026-10-20" }),
      ],
    });
    expect(render().current.reminders.open.map((r) => r.id)).toEqual(["late", "soon", "later"]);
  });

  it("keeps the done reminders, most recently closed first, collapsed until toggled", async () => {
    mockDone.value = query({
      data: [
        reminder("old", { status: "done", completed_at: "2026-09-01T10:00:00Z" }),
        reminder("new", { status: "dismissed", completed_at: "2026-10-20T10:00:00Z" }),
      ],
    });
    const hook = render();
    expect(hook.current.reminders.done.map((r) => r.id)).toEqual(["new", "old"]);
    expect(hook.current.reminders.doneExpanded).toBe(false);
    await hook.act(async () => {
      hook.current.reminders.onToggleDone();
    });
    expect(hook.current.reminders.doneExpanded).toBe(true);
  });

  it("reports loading, and an error only when there is nothing to show", () => {
    mockOpen.value = query({ data: undefined, isPending: true });
    expect(render().current.reminders.isLoading).toBe(true);
    mockOpen.value = query({ data: undefined, isError: true });
    expect(render().current.reminders.isError).toBe(true);
    mockOpen.value = query({ data: [reminder("a")], isError: true });
    expect(render().current.reminders.isError).toBe(false);
  });

  it("opens the reminder's detail on a row tap and the editor on Add", () => {
    const hook = render();
    hook.current.onReminderPress(reminder("a"));
    expect(mockNav.navigate).toHaveBeenLastCalledWith("ReminderDetail", { reminderId: "a" });
    hook.current.onAddReminder();
    expect(mockNav.navigate).toHaveBeenLastCalledWith("ReminderEditor", {});
  });
});
