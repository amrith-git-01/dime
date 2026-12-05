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
import { RemindersCard, type RemindersCardProps } from "../RemindersCard";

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

const wrap = (element: React.ReactElement) => <ThemeProvider>{element}</ThemeProvider>;

function props(over: Partial<RemindersCardProps> = {}): RemindersCardProps {
  return {
    today: TODAY,
    open: [],
    done: [],
    isLoading: false,
    isError: false,
    onRetry: jest.fn(),
    doneExpanded: false,
    onToggleDone: jest.fn(),
    onAdd: jest.fn(),
    onReminderPress: jest.fn(),
    ...over,
  };
}

describe("RemindersCard", () => {
  it("lists the open reminders in the order given, with no See all button", async () => {
    const tree = await renderTree(
      wrap(
        <RemindersCard
          {...props({
            open: [
              reminder("a", { title: "Rent", due_date: "2026-10-29" }),
              reminder("b", { title: "Wifi", due_date: "2026-11-03" }),
            ],
          })}
        />,
      ),
    );
    const texts = textsOf(tree);
    expect(texts[0]).toBe("Reminders");
    expect(texts.indexOf("Rent")).toBeGreaterThan(-1);
    expect(texts.indexOf("Rent")).toBeLessThan(texts.indexOf("Wifi"));
    expect(texts).toContain("2 days overdue");
    expect(pressables(tree, "See all reminders")).toHaveLength(0);
    unmountTree(tree);
  });

  it("shows what has been paid toward a part-paid reminder", async () => {
    const tree = await renderTree(
      wrap(
        <RemindersCard
          {...props({
            open: [
              reminder("a", {
                direction: "receive",
                amount: "700.00",
                counterparty_name: "Ahalya",
                paid_total: "270.00",
                remaining: "430.00",
              }),
            ],
          })}
        />,
      ),
    );
    expect(textsOf(tree).some((t) => t.includes("paid") && t.includes("left"))).toBe(true);
    unmountTree(tree);
  });

  it("a row tap hands the reminder to onReminderPress", async () => {
    const rent = reminder("a", { title: "Rent" });
    const p = props({ open: [rent] });
    const tree = await renderTree(wrap(<RemindersCard {...p} />));
    pressText(tree, "Rent");
    expect(p.onReminderPress).toHaveBeenCalledWith(rent);
    unmountTree(tree);
  });

  it("Add opens the form", async () => {
    const p = props({ open: [reminder("a")] });
    const tree = await renderTree(wrap(<RemindersCard {...p} />));
    press(tree, "Add reminder");
    expect(p.onAdd).toHaveBeenCalled();
    unmountTree(tree);
  });

  it("keeps the done reminders behind a collapsed Done (n) row that expands", async () => {
    const closed = reminder("c", {
      title: "Old bill",
      status: "done",
      completed_at: "2026-10-01T10:00:00Z",
    });
    const collapsed = props({ open: [reminder("a", { title: "Rent" })], done: [closed] });
    const tree = await renderTree(wrap(<RemindersCard {...collapsed} />));
    expect(textsOf(tree)).toContain("Done (1)");
    expect(textsOf(tree)).not.toContain("Old bill");
    press(tree, "Show done reminders, 1");
    expect(collapsed.onToggleDone).toHaveBeenCalled();
    unmountTree(tree);

    const expandedProps = props({
      open: [reminder("a", { title: "Rent" })],
      done: [closed],
      doneExpanded: true,
    });
    const expanded = await renderTree(wrap(<RemindersCard {...expandedProps} />));
    expect(textsOf(expanded)).toContain("Old bill");
    pressText(expanded, "Old bill");
    expect(expandedProps.onReminderPress).toHaveBeenCalledWith(closed);
    unmountTree(expanded);
  });

  it("hides the Done row when nothing is done", async () => {
    const tree = await renderTree(wrap(<RemindersCard {...props({ open: [reminder("a")] })} />));
    expect(textsOf(tree).some((t) => t.startsWith("Done"))).toBe(false);
    unmountTree(tree);
  });

  it("keeps the hint and the Add chip when there are no reminders at all", async () => {
    const p = props();
    const tree = await renderTree(wrap(<RemindersCard {...p} />));
    expect(textsOf(tree)).toContain(
      "Bills to pay and money to collect, with a nudge before they are due.",
    );
    press(tree, "Add reminder");
    expect(p.onAdd).toHaveBeenCalled();
    unmountTree(tree);
  });

  it("says nothing is open when only done ones exist", async () => {
    const tree = await renderTree(
      wrap(<RemindersCard {...props({ done: [reminder("c", { status: "done" })] })} />),
    );
    expect(textsOf(tree)).toContain("Nothing open right now.");
    unmountTree(tree);
  });

  it("shows skeleton rows while loading, with Add disabled", async () => {
    const tree = await renderTree(wrap(<RemindersCard {...props({ isLoading: true })} />));
    expect(textsOf(tree)).toEqual(["Reminders", "Add"]);
    const add = tree.root.findAll(
      (node) =>
        node.props.accessibilityLabel === "Add reminder" && "accessibilityState" in node.props,
    )[0];
    expect(add?.props.accessibilityState).toMatchObject({ disabled: true });
    unmountTree(tree);
  });

  it("offers a retry when loading failed", async () => {
    const p = props({ isError: true });
    const tree = await renderTree(wrap(<RemindersCard {...p} />));
    expect(textsOf(tree)).toContain("Could not load reminders.");
    press(tree, "Try again");
    expect(p.onRetry).toHaveBeenCalled();
    unmountTree(tree);
  });
});
