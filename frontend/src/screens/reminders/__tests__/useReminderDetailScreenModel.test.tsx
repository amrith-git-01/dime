import type { Reminder } from "@/features/reminders/types";
import { useToastUiStore } from "@/stores/toastUiStore";
import { renderHookWithClient } from "@/test-utils/renderHookWithClient";
import { createTestQueryClient } from "@/test-utils/testQueryClient";

import { useReminderDetailScreenModel } from "../useReminderDetailScreenModel";

const mockNav = { navigate: jest.fn(), goBack: jest.fn() };
const mockRoute = { params: { reminderId: "a" } };
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => mockNav,
  useRoute: () => mockRoute,
}));

const mockOpen = { value: {} as Record<string, unknown> };
const mockDone = { value: {} as Record<string, unknown> };
const mockDoneArgs = jest.fn();
jest.mock("@/features/reminders/hooks/useRemindersQuery", () => ({
  useRemindersQuery: (status: string, options?: { enabled?: boolean }) => {
    if (status === "open") {
      return mockOpen.value;
    }
    mockDoneArgs(options);
    return mockDone.value;
  },
}));

const mockComplete = jest.fn();
const mockRemove = jest.fn();
jest.mock("@/features/reminders/hooks/useReminderMutations", () => ({
  useCompleteReminderMutation: () => ({ mutateAsync: mockComplete }),
  useSkipReminderMutation: () => ({ mutateAsync: jest.fn() }),
  useUpdateReminderMutation: () => ({ mutateAsync: jest.fn() }),
  useDeleteReminderMutation: () => ({ mutateAsync: mockRemove }),
}));
jest.mock("@/features/settings/hooks/useUserSettingsQuery", () => ({
  useUserSettingsQuery: () => ({ data: { reportRoastLevel: "savage", upiId: "me@okbank" } }),
}));
jest.mock("@/features/profile/hooks/useCurrentUserProfileQuery", () => ({
  useCurrentUserProfileQuery: () => ({ data: { username: "Amrith" } }),
}));
jest.mock("@/hooks/useSessionUserId", () => ({ useSessionUserId: () => ({ userId: "u1" }) }));
jest.mock("@/lib/haptics/nativeHaptics", () => ({
  triggerHaptic: jest.fn(() => Promise.resolve()),
  triggerConfirmHaptic: jest.fn(() => Promise.resolve()),
}));

const MATCH = { transaction_id: "t1", amount: "270.00", display_name: "Ahalya", date: "2026-10-28" };

function reminder(id: string, over: Partial<Reminder> = {}): Reminder {
  return {
    id,
    direction: "receive",
    title: `Item ${id}`,
    amount: "700.00",
    counterparty_name: "Ahalya",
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

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const query = (over: Record<string, unknown>) => ({
  data: undefined,
  isPending: false,
  isFetching: false,
  isError: false,
  refetch: jest.fn(),
  ...over,
});

function render() {
  return renderHookWithClient(createTestQueryClient(), () => useReminderDetailScreenModel());
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRoute.params = { reminderId: "a" };
  mockOpen.value = query({ data: [reminder("a")] });
  mockDone.value = query({});
  useToastUiStore.setState({ current: null, queue: [] });
});

describe("useReminderDetailScreenModel", () => {
  it("finds the reminder on the open list without asking for the done list", () => {
    const hook = render();
    expect(hook.current.reminder?.id).toBe("a");
    expect(hook.current.isLoading).toBe(false);
    expect(hook.current.notFound).toBe(false);
    expect(mockDoneArgs).toHaveBeenLastCalledWith({ enabled: false });
  });

  it("looks on the done list for a closed reminder", () => {
    const closed = reminder("a", { status: "done" });
    mockOpen.value = query({ data: [reminder("b")] });
    mockDone.value = query({ data: [closed] });
    const hook = render();
    expect(mockDoneArgs).toHaveBeenLastCalledWith({ enabled: true });
    expect(hook.current.reminder).toBe(closed);
  });

  it("is loading until the lists answer, then reports a missing reminder", () => {
    mockOpen.value = query({ data: undefined, isPending: true, isFetching: true });
    expect(render().current.isLoading).toBe(true);

    mockOpen.value = query({ data: [reminder("b")] });
    mockDone.value = query({ data: undefined, isPending: true, isFetching: true });
    expect(render().current.isLoading).toBe(true);

    mockDone.value = query({ data: [] });
    const hook = render();
    expect(hook.current.reminder).toBeNull();
    expect(hook.current.notFound).toBe(true);
    expect(hook.current.isLoading).toBe(false);
  });

  it("reports an error only when nothing could be read", () => {
    mockOpen.value = query({ data: undefined, isError: true });
    const hook = render();
    expect(hook.current.isError).toBe(true);
    expect(hook.current.notFound).toBe(false);
  });

  it("offers the suggested match until Not this one hides it", async () => {
    mockOpen.value = query({ data: [reminder("a", { suggested_match: MATCH })] });
    const hook = render();
    expect(hook.current.match).toEqual(MATCH);
    await hook.act(async () => {
      hook.current.hideMatch();
      await settle();
    });
    expect(hook.current.match).toBeNull();
  });

  it("offers no match on a closed reminder", () => {
    mockOpen.value = query({ data: [] });
    mockDone.value = query({ data: [reminder("a", { status: "done", suggested_match: MATCH })] });
    expect(render().current.match).toBeNull();
  });

  it("completes with the matching transaction", async () => {
    mockComplete.mockResolvedValue(null);
    const hook = render();
    const r = hook.current.reminder as Reminder;
    await hook.act(async () => {
      hook.current.onMarkDone(r, "t1");
      await settle();
    });
    expect(mockComplete).toHaveBeenCalledWith({ reminder: r, transactionId: "t1" });
  });

  it("completes without a transaction", async () => {
    mockComplete.mockResolvedValue(null);
    const hook = render();
    const r = hook.current.reminder as Reminder;
    await hook.act(async () => {
      hook.current.onMarkDone(r);
      await settle();
    });
    expect(mockComplete).toHaveBeenCalledWith({ reminder: r, transactionId: undefined });
  });

  it("opens the editor for this reminder", () => {
    const hook = render();
    hook.current.onEdit();
    expect(mockNav.navigate).toHaveBeenCalledWith("ReminderEditor", {
      reminder: hook.current.reminder,
    });
  });

  it("keeps showing the last reminder while the lists refetch, and says missing only once they settle", async () => {
    const hook = render();
    const r = hook.current.reminder as Reminder;
    // The open list is refetching without the reminder (an action moved it): no skeleton, no "not found".
    mockOpen.value = query({ data: [], isFetching: true });
    await hook.act(async () => {
      hook.current.onPartPayment(r); // any state change re-renders the hook
      await settle();
    });
    expect(hook.current.reminder).toBe(r);
    expect(hook.current.isLoading).toBe(false);
    expect(hook.current.notFound).toBe(false);

    mockOpen.value = query({ data: [] });
    mockDone.value = query({ data: [] });
    await hook.act(async () => {
      hook.current.onPartPaymentCancel();
      await settle();
    });
    expect(hook.current.reminder).toBeNull();
    expect(hook.current.notFound).toBe(true);
  });

  it("keeps showing the reminder while an action on it runs", async () => {
    let finish: () => void = () => undefined;
    mockComplete.mockReturnValue(new Promise<null>((resolve) => (finish = () => resolve(null))));
    const hook = render();
    const r = hook.current.reminder as Reminder;
    mockOpen.value = query({ data: [] });
    mockDone.value = query({ data: [] });
    await hook.act(async () => {
      hook.current.onMarkDone(r, "t1");
      await settle();
    });
    expect(hook.current.busy).toBe(true);
    expect(hook.current.reminder).toBe(r);
    expect(hook.current.notFound).toBe(false);
    await hook.act(async () => {
      finish();
      await settle();
    });
  });

  it("goes back at once on a confirmed delete; a failed delete says so (the list restores the row)", async () => {
    mockRemove.mockResolvedValue(undefined);
    const hook = render();
    const r = hook.current.reminder as Reminder;
    await hook.act(async () => {
      hook.current.onDeletePress(r);
      await settle();
    });
    expect(mockRemove).not.toHaveBeenCalled();
    await hook.act(async () => {
      hook.current.onDeleteConfirm();
      await settle();
    });
    expect(mockRemove).toHaveBeenCalledWith("a");
    expect(mockNav.goBack).toHaveBeenCalledTimes(1);

    mockNav.goBack.mockClear();
    useToastUiStore.setState({ current: null, queue: [] });
    mockRemove.mockRejectedValue(new Error("nope"));
    await hook.act(async () => {
      hook.current.onDeletePress(r);
      await settle();
    });
    await hook.act(async () => {
      hook.current.onDeleteConfirm();
      await settle();
    });
    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
    expect(useToastUiStore.getState().current).toMatchObject({ variant: "error" });
  });
});
