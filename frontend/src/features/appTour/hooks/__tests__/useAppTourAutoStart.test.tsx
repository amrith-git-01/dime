import { useFirstPaintHoldStore } from "../../store/firstPaintHoldStore";
import { useAppTourAutoStart } from "../useAppTourAutoStart";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));

const mockStart = jest.fn();
jest.mock("../../store/appTourStore", () => ({
  isAppTourSeen: () => false,
  useAppTourStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ active: false, autoStartSuppressed: false, start: mockStart }),
}));
jest.mock("@/features/transactions/hooks/useTransactionsOverviewQueries", () => ({
  useTransactionsHomeQuery: () => ({ isSuccess: true }),
}));
jest.mock("@/hooks/useSessionUserId", () => ({
  useSessionUserId: () => ({ userId: "u1" }),
}));
jest.mock("@/stores/addTransactionFabStore", () => ({
  useAddTransactionFabStore: (selector: (state: { fabOpen: boolean }) => unknown) =>
    selector({ fabOpen: false }),
}));
jest.mock("../useTourPaused", () => ({ useModalFlowOpen: () => false }));
jest.mock("../../utils/tourNavigation", () => ({ getFocusedTourTab: () => "Home" }));

/* eslint-disable @typescript-eslint/no-require-imports -- the renderer ships without types */
const { act, create } = require("react-test-renderer") as {
  act: (callback: () => void | Promise<void>) => void | Promise<void>;
  create: (element: React.ReactElement) => { unmount: () => void };
};
/* eslint-enable @typescript-eslint/no-require-imports */

function Probe() {
  useAppTourAutoStart({ shellReady: true, splashRevealed: true });
  return null;
}

function mount() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  let tree!: { unmount: () => void };
  act(() => {
    tree = create(<Probe />);
  });
  return tree;
}

beforeEach(() => {
  jest.useFakeTimers();
  mockStart.mockClear();
  useFirstPaintHoldStore.setState({ held: false });
});
afterEach(() => jest.useRealTimers());

describe("useAppTourAutoStart and Home's first paint", () => {
  it("starts the tour once the app is calm", () => {
    const tree = mount();
    act(() => jest.advanceTimersByTime(700));
    expect(mockStart).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it("waits while Home holds its first paint, then starts when it lets go", () => {
    useFirstPaintHoldStore.setState({ held: true });
    const tree = mount();
    act(() => jest.advanceTimersByTime(5000));
    expect(mockStart).not.toHaveBeenCalled();
    act(() => useFirstPaintHoldStore.setState({ held: false }));
    act(() => jest.advanceTimersByTime(700));
    expect(mockStart).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });
});
