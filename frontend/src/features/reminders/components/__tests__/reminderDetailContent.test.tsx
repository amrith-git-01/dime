import { ThemeProvider } from "@/theme/ThemeProvider";

import {
  press,
  pressables,
  pressText,
  renderTree,
  textsOf,
  unmountTree,
} from "@/features/brokeReport/components/__tests__/testHarness";

import type { Reminder } from "../../types";
import {
  ReminderDetailContent,
  type ReminderDetailContentProps,
} from "../ReminderDetailContent";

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

// 31 Oct 2026.
const TODAY = new Date(2026, 9, 31, 10, 0);

function reminder(id: string, over: Partial<Reminder> = {}): Reminder {
  return {
    id,
    direction: "receive",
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

const wrap = (element: React.ReactElement) => <ThemeProvider>{element}</ThemeProvider>;

const MATCH = {
  transaction_id: "t1",
  amount: "270.00",
  display_name: "Ahalya",
  date: "2026-10-28",
};

function props(over: Partial<ReminderDetailContentProps> = {}): ReminderDetailContentProps {
  return {
    reminder: reminder("r1", {
      title: "Dinner split",
      amount: "700.00",
      counterparty_name: "Ahalya",
      due_date: "2026-11-02",
    }),
    today: TODAY,
    busy: false,
    match: null,
    onHideMatch: jest.fn(),
    onMarkDone: jest.fn(),
    onPartPayment: jest.fn(),
    onNudge: jest.fn(),
    onPayNow: jest.fn(),
    onSkip: jest.fn(),
    onReopen: jest.fn(),
    onDeletePress: jest.fn(),
    ...over,
  };
}

describe("ReminderDetailContent", () => {
  it("shows the hero: title, who, signed amount, when it is due", async () => {
    const tree = await renderTree(wrap(<ReminderDetailContent {...props()} />));
    const texts = textsOf(tree);
    expect(texts).toContain("Dinner split");
    expect(texts).toContain("from Ahalya");
    expect(texts.some((t) => t.startsWith("+") && t.includes("700.00"))).toBe(true);
    expect(texts).toContain("Due in 2 days");
    unmountTree(tree);
  });

  it("flags an overdue reminder and a repeating one", async () => {
    const tree = await renderTree(
      wrap(
        <ReminderDetailContent
          {...props({
            reminder: reminder("r1", {
              direction: "pay",
              due_date: "2026-10-28",
              cadence: "monthly",
              amount: "100.00",
            }),
          })}
        />,
      ),
    );
    const texts = textsOf(tree);
    expect(texts).toContain("Overdue by 3 days");
    expect(texts).toContain("Repeats monthly");
    expect(texts.some((t) => t.startsWith("-") && t.includes("100.00"))).toBe(true);
    unmountTree(tree);
  });

  it("shows a progress line only for a part-paid, open reminder", async () => {
    const part = reminder("r1", {
      amount: "700.00",
      paid_total: "270.00",
      remaining: "430.00",
    });
    const tree = await renderTree(wrap(<ReminderDetailContent {...props({ reminder: part })} />));
    expect(textsOf(tree).some((t) => t.includes("received") && t.includes("left"))).toBe(true);
    unmountTree(tree);

    const plain = await renderTree(wrap(<ReminderDetailContent {...props()} />));
    expect(textsOf(plain).some((t) => t.includes("left"))).toBe(false);
    unmountTree(plain);
  });

  it("without a match, Mark received is the one primary action", async () => {
    const p = props();
    const tree = await renderTree(wrap(<ReminderDetailContent {...p} />));
    expect(textsOf(tree)).not.toContain("Yes, that's it");
    pressText(tree, "Mark received");
    expect(p.onMarkDone).toHaveBeenCalledWith(p.reminder);
    unmountTree(tree);
  });

  it("with a match, Yes completes with that transaction and the plain button turns secondary", async () => {
    const p = props({ match: MATCH });
    const tree = await renderTree(wrap(<ReminderDetailContent {...p} />));
    const texts = textsOf(tree);
    expect(texts).toContain("Looks like this was received");
    expect(texts.some((t) => t.includes("from Ahalya on"))).toBe(true);
    expect(texts).toContain("Mark received without a match");
    expect(texts).not.toContain("Mark received");
    pressText(tree, "Yes, that's it");
    expect(p.onMarkDone).toHaveBeenLastCalledWith(p.reminder, "t1");
    pressText(tree, "Mark received without a match");
    expect(p.onMarkDone).toHaveBeenLastCalledWith(p.reminder);
    press(tree, "Not this one");
    expect(p.onHideMatch).toHaveBeenCalled();
    unmountTree(tree);
  });

  it("offers Part payment and Nudge for money owed, and Skip when it repeats", async () => {
    const p = props({
      reminder: reminder("r1", { direction: "receive", amount: "700.00", cadence: "weekly" }),
    });
    const tree = await renderTree(wrap(<ReminderDetailContent {...p} />));
    press(tree, "Part payment");
    expect(p.onPartPayment).toHaveBeenCalledWith(p.reminder);
    press(tree, "Nudge");
    expect(p.onNudge).toHaveBeenCalledWith(p.reminder);
    press(tree, "Skip");
    expect(p.onSkip).toHaveBeenCalledWith(p.reminder);
    expect(pressables(tree, "Pay now")).toHaveLength(0);
    unmountTree(tree);
  });

  it("offers Pay now (not Nudge) for a bill with a UPI id and amount, and no Skip for a one-off", async () => {
    const p = props({
      reminder: reminder("r1", { direction: "pay", amount: "700.00", upi_id: "ravi@okbank" }),
    });
    const tree = await renderTree(wrap(<ReminderDetailContent {...p} />));
    press(tree, "Pay now");
    expect(p.onPayNow).toHaveBeenCalledWith(p.reminder);
    expect(pressables(tree, "Nudge")).toHaveLength(0);
    expect(pressables(tree, "Skip")).toHaveLength(0);
    unmountTree(tree);
  });

  it("explains the pay limit for a very large amount", async () => {
    const p = props({ reminder: reminder("r1", { amount: "9999999.00" }) });
    const tree = await renderTree(wrap(<ReminderDetailContent {...p} />));
    expect(textsOf(tree).some((t) => t.includes("no QR code"))).toBe(true);
    unmountTree(tree);
  });

  it("a closed reminder shows when it was settled and a single Reopen", async () => {
    const p = props({
      reminder: reminder("r1", {
        amount: "700.00",
        status: "done",
        completed_at: "2026-10-28T10:00:00+05:30",
      }),
    });
    const tree = await renderTree(wrap(<ReminderDetailContent {...p} />));
    const texts = textsOf(tree);
    expect(texts).toContain("Received on 28 Oct");
    expect(texts).not.toContain("Mark received");
    expect(pressables(tree, "Part payment")).toHaveLength(0);
    pressText(tree, "Reopen");
    expect(p.onReopen).toHaveBeenCalledWith(p.reminder);
    unmountTree(tree);
  });

  it("Delete reminder asks the screen to confirm", async () => {
    const p = props();
    const tree = await renderTree(wrap(<ReminderDetailContent {...p} />));
    press(tree, "Delete reminder");
    expect(p.onDeletePress).toHaveBeenCalledWith(p.reminder);
    unmountTree(tree);
  });

  it("disables the actions while one is running", async () => {
    const tree = await renderTree(wrap(<ReminderDetailContent {...props({ busy: true })} />));
    const state = (label: string) =>
      tree.root.findAll(
        (node) => node.props.accessibilityLabel === label && "accessibilityState" in node.props,
      )[0]?.props.accessibilityState;
    expect(state("Part payment")).toMatchObject({ disabled: true });
    expect(state("Delete reminder")).toMatchObject({ disabled: true });
    const disabledButtons = tree.root.findAll(
      (node) => node.props.disabled === true && typeof node.props.onPress === "function",
    );
    expect(disabledButtons.length).toBeGreaterThan(0);
    unmountTree(tree);
  });
});
