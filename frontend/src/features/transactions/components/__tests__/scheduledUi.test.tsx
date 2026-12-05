import {
  renderTree,
  textsOf,
  unmountTree,
} from "@/features/brokeReport/components/__tests__/testHarness";
import { ThemeProvider } from "@/theme/ThemeProvider";

import { ManualAddDateField } from "../bento/ManualAddDateField";
import { TransactionKindBadge } from "../TransactionKindBadge";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("@react-native-community/datetimepicker", () => {
  const { View: RNView } = jest.requireActual("react-native");
  return { __esModule: true, default: () => <RNView /> };
});

beforeEach(() => {
  // Tue 1 Dec 2026 (the render harness needs real timers: only the clock is faked).
  jest.useFakeTimers({
    now: new Date(2026, 11, 1, 12, 0, 0),
    doNotFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "nextTick", "queueMicrotask"],
  });
});
afterEach(() => jest.useRealTimers());

async function renderField(transactionAt: Date) {
  return renderTree(
    <ThemeProvider>
      <ManualAddDateField
        transactionAt={transactionAt}
        onDatePress={jest.fn()}
        onTimePress={jest.fn()}
        iosPickerMode={null}
        onIosPickerChange={jest.fn()}
      />
    </ThemeProvider>,
  );
}

describe("ManualAddDateField", () => {
  it("shows no hint for today or a past day", async () => {
    for (const day of [new Date(2026, 11, 1, 18, 0), new Date(2026, 10, 20, 9, 0)]) {
      const tree = await renderField(day);
      expect(textsOf(tree).join("|")).not.toContain("Scheduled");
      unmountTree(tree);
    }
  });

  it("hints from when a day after today counts", async () => {
    const tree = await renderField(new Date(2026, 11, 5, 9, 0));
    expect(textsOf(tree)).toContain("Scheduled · counts from Sat, 5 Dec");
    unmountTree(tree);
  });
});

describe("TransactionKindBadge", () => {
  it("draws the Scheduled pill", async () => {
    const tree = await renderTree(
      <ThemeProvider>
        <TransactionKindBadge kind="scheduled" />
      </ThemeProvider>,
    );
    expect(textsOf(tree)).toEqual(["Scheduled"]);
    unmountTree(tree);
  });
});
