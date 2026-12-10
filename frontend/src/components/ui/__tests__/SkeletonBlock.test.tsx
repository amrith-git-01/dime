import { skeletonPulse } from "@/constants/motion";
import { ThemeProvider } from "@/theme/ThemeProvider";

import { SkeletonBlock } from "../SkeletonBlock";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
const mockReduceMotion = { value: false };
jest.mock("@/hooks/useReduceMotion", () => ({
  useReduceMotion: () => mockReduceMotion.value,
}));

const mockWithRepeat = jest.fn((value: unknown, _repeat?: number) => value);
jest.mock("react-native-reanimated", () => ({
  ...jest.requireActual("react-native-reanimated/mock"),
  withRepeat: (value: unknown, repeat?: number) => mockWithRepeat(value, repeat),
}));

/* eslint-disable @typescript-eslint/no-require-imports -- the renderer ships without types */
const { act, create } = require("react-test-renderer") as {
  act: (callback: () => void | Promise<void>) => void | Promise<void>;
  create: (element: React.ReactElement) => { unmount: () => void };
};
/* eslint-enable @typescript-eslint/no-require-imports */

function render() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  let tree!: { unmount: () => void };
  act(() => {
    tree = create(
      <ThemeProvider>
        <SkeletonBlock />
      </ThemeProvider>,
    );
  });
  return tree;
}

beforeEach(() => {
  mockWithRepeat.mockClear();
  mockReduceMotion.value = false;
});

describe("SkeletonBlock", () => {
  it("pulses by default", () => {
    const tree = render();
    expect(mockWithRepeat).toHaveBeenCalledTimes(1);
    expect(mockWithRepeat.mock.calls[0]?.[1]).toBe(-1);
    act(() => tree.unmount());
  });

  it("does not pulse under reduce motion", () => {
    mockReduceMotion.value = true;
    const tree = render();
    expect(mockWithRepeat).not.toHaveBeenCalled();
    expect(skeletonPulse.opacityStatic).toBeGreaterThan(skeletonPulse.opacityMin);
    act(() => tree.unmount());
  });
});
