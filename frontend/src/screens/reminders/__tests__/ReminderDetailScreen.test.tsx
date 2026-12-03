import type { ReactNode } from "react";

import {
  press,
  pressText,
  renderTree,
  textsOf,
  unmountTree,
} from "@/features/brokeReport/components/__tests__/testHarness";
import type { Reminder } from "@/features/reminders/types";
import { ThemeProvider } from "@/theme/ThemeProvider";

import ReminderDetailScreen from "../ReminderDetailScreen";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
}));
jest.mock("@/lib/haptics/nativeHaptics", () => ({
  triggerHaptic: jest.fn(() => Promise.resolve()),
  triggerConfirmHaptic: jest.fn(() => Promise.resolve()),
}));
jest.mock("react-native-reanimated", () => ({
  ...jest.requireActual("react-native-reanimated/mock"),
  LinearTransition: {
    springify: () => ({ damping: () => ({ stiffness: () => ({ mass: () => ({}) }) }) }),
  },
}));

const mockNav = { setOptions: jest.fn() };
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => mockNav,
}));

const mockModel = { value: {} as Record<string, unknown> };
jest.mock("../useReminderDetailScreenModel", () => ({
  useReminderDetailScreenModel: () => mockModel.value,
}));

const REMINDER: Reminder = {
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
};

function model(over: Record<string, unknown> = {}) {
  return {
    today: new Date(2026, 9, 31),
    reminder: REMINDER,
    isLoading: false,
    isError: false,
    notFound: false,
    match: null,
    hideMatch: jest.fn(),
    busy: false,
    pendingDelete: null,
    deleting: false,
    partPayment: null,
    partPaymentPrompt: "",
    partPaymentText: "",
    partPaymentError: null,
    onEdit: jest.fn(),
    onBack: jest.fn(),
    onRetry: jest.fn(),
    onMarkDone: jest.fn(),
    onPartPayment: jest.fn(),
    onNudge: jest.fn(),
    onPayNow: jest.fn(),
    onSkip: jest.fn(),
    onReopen: jest.fn(),
    onDeletePress: jest.fn(),
    onDeleteCancel: jest.fn(),
    onDeleteConfirm: jest.fn(),
    onPartPaymentCancel: jest.fn(),
    onPartPaymentTextChange: jest.fn(),
    onPartPaymentConfirm: jest.fn(),
    ...over,
  };
}

const wrap = (element: ReactNode) => <ThemeProvider>{element}</ThemeProvider>;

beforeEach(() => {
  jest.clearAllMocks();
});

describe("ReminderDetailScreen", () => {
  it("shows the reminder without a dialog", async () => {
    mockModel.value = model();
    const tree = await renderTree(wrap(<ReminderDetailScreen />));
    const texts = textsOf(tree);
    expect(texts).toContain("Dinner split");
    expect(texts).toContain("Due in 2 days");
    expect(texts).not.toContain("Delete this reminder?");
    unmountTree(tree);
  });

  it("puts the edit pencil in the top bar once the reminder is known", async () => {
    const m = model();
    mockModel.value = m;
    const tree = await renderTree(wrap(<ReminderDetailScreen />));
    const options = mockNav.setOptions.mock.calls.at(-1)?.[0] as {
      headerRight?: () => React.ReactElement;
    };
    expect(options.headerRight).toBeDefined();
    const header = await renderTree(wrap(options.headerRight!()));
    press(header, "Edit reminder");
    expect(m.onEdit).toHaveBeenCalled();
    unmountTree(header);
    unmountTree(tree);
  });

  it("has no pencil while loading", async () => {
    mockModel.value = model({ reminder: null, isLoading: true });
    const tree = await renderTree(wrap(<ReminderDetailScreen />));
    const options = mockNav.setOptions.mock.calls.at(-1)?.[0] as { headerRight?: unknown };
    expect(options.headerRight).toBeUndefined();
    expect(textsOf(tree)).toEqual([]);
    unmountTree(tree);
  });

  it("asks before deleting, naming the reminder, and confirms through the model", async () => {
    const m = model({ pendingDelete: REMINDER });
    mockModel.value = m;
    const tree = await renderTree(wrap(<ReminderDetailScreen />));
    const texts = textsOf(tree);
    expect(texts).toContain("Delete this reminder?");
    expect(texts.some((t) => t.startsWith('"Dinner split" stops reminding you.'))).toBe(true);
    pressText(tree, "Delete");
    expect(m.onDeleteConfirm).toHaveBeenCalled();
    pressText(tree, "Cancel");
    expect(m.onDeleteCancel).toHaveBeenCalled();
    unmountTree(tree);
  });

  it("the Delete reminder button opens the confirmation through the model", async () => {
    const m = model();
    mockModel.value = m;
    const tree = await renderTree(wrap(<ReminderDetailScreen />));
    press(tree, "Delete reminder");
    expect(m.onDeletePress).toHaveBeenCalledWith(REMINDER);
    unmountTree(tree);
  });

  it("says a deleted reminder is gone and offers the way back", async () => {
    const m = model({ reminder: null, notFound: true });
    mockModel.value = m;
    const tree = await renderTree(wrap(<ReminderDetailScreen />));
    expect(textsOf(tree)).toContain("Reminder not found");
    pressText(tree, "Go back");
    expect(m.onBack).toHaveBeenCalled();
    unmountTree(tree);
  });

  it("offers a retry when the reminders could not be loaded", async () => {
    const m = model({ reminder: null, isError: true });
    mockModel.value = m;
    const tree = await renderTree(wrap(<ReminderDetailScreen />));
    pressText(tree, "Try again");
    expect(m.onRetry).toHaveBeenCalled();
    unmountTree(tree);
  });
});
