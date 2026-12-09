import { StyleSheet, type ViewStyle } from "react-native";

import { ThemeProvider } from "@/theme/ThemeProvider";

import ProfileSetupScreen from "../ProfileSetupScreen";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 16, left: 0 }),
}));
jest.mock("@/lib/haptics/nativeHaptics", () => ({ triggerHaptic: jest.fn() }));
jest.mock("@/hooks/useAvatarRefreshAnimation", () => ({
  useAvatarRefreshAnimation: () => ({ avatarAnimatedStyle: {}, runRefreshFeedback: jest.fn() }),
}));
// The Country / Currency / Time zone rows only need a stack to talk to; they are covered elsewhere.
jest.mock("@/features/profile/components", () => {
  const actual = jest.requireActual("@/features/profile/components");
  return { ...actual, RegionFields: () => null };
});

const mockOnPickAvatar = jest.fn();
jest.mock("../useProfileSetupScreenModel", () => ({
  useProfileSetupScreenModel: () => ({
    username: "Ada",
    nameError: null,
    onNameChange: jest.fn(),
    avatarUrl: "",
    onPickAvatar: mockOnPickAvatar,
    country: "GB",
    currency: "GBP",
    timeZone: "Europe/London",
    locale: "en-GB",
    onCountryChange: jest.fn(),
    onCurrencyChange: jest.fn(),
    onTimeZoneChange: jest.fn(),
    saveError: null,
    saving: false,
    disabled: false,
    onStart: jest.fn(),
    onSignOutPress: jest.fn(),
    signOutLoading: false,
    leaveModalProps: {
      visible: false,
      title: "Leave setup?",
      message: "",
      onCancel: jest.fn(),
      onConfirm: jest.fn(),
    },
  }),
}));

let mockKeyboardVisible = false;
jest.mock("@/hooks/useKeyboardVisible", () => ({
  useKeyboardVisible: () => mockKeyboardVisible,
}));

let mockFontScale = 1;
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({ width: 390, height: 800, scale: 2, fontScale: mockFontScale }),
}));

/* eslint-disable @typescript-eslint/no-require-imports -- the renderer ships without types */
const { act, create } = require("react-test-renderer") as {
  act: (callback: () => void) => void;
  create: (element: React.ReactElement) => Tree;
};
/* eslint-enable @typescript-eslint/no-require-imports */

type Node = { props: Record<string, unknown>; type: unknown };
type Tree = {
  root: { findAll: (predicate: (node: Node) => boolean) => Node[] };
  unmount: () => void;
};

function render() {
  let tree!: Tree;
  act(() => {
    tree = create(
      <ThemeProvider>
        <ProfileSetupScreen />
      </ThemeProvider>,
    );
  });
  return tree;
}

const changeAvatarButtons = (tree: Tree) =>
  tree.root.findAll(
    (n) =>
      typeof n.type !== "string" &&
      n.props.accessibilityLabel === "Change avatar" &&
      typeof n.props.onPress === "function",
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockKeyboardVisible = false;
  mockFontScale = 1;
});

describe("ProfileSetupScreen", () => {
  it("shows a labelled Change avatar button in the preview that picks a new avatar", () => {
    const tree = render();
    const [button] = changeAvatarButtons(tree);
    expect(button).toBeDefined();
    act(() => (button?.props.onPress as () => void)());
    expect(mockOnPickAvatar).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it("makes the Change avatar button at least 44dp tall", () => {
    const tree = render();
    const [button] = changeAvatarButtons(tree);
    const style = StyleSheet.flatten(
      (button?.props.style as (state: { pressed: boolean }) => ViewStyle)({ pressed: false }),
    );
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
    act(() => tree.unmount());
  });

  it("keeps the preview mounted while the keyboard is up (the panel animates it away), but out of reach", () => {
    mockKeyboardVisible = true;
    const tree = render();
    expect(changeAvatarButtons(tree)).toHaveLength(1);
    const hidden = tree.root.findAll(
      (n) => n.props.importantForAccessibility === "no-hide-descendants",
    );
    expect(hidden.length).toBeGreaterThan(0);
    act(() => tree.unmount());
  });

  it("drops the preview for good at a very large text scale, and keeps the Start button", () => {
    mockFontScale = 2;
    const tree = render();
    expect(changeAvatarButtons(tree)).toHaveLength(0);
    const start = tree.root.findAll(
      (n) => typeof n.type !== "string" && n.props.accessibilityLabel === "Start using Dime",
    );
    expect(start.length).toBeGreaterThan(0);
    act(() => tree.unmount());
  });

  it("keeps the Start button on screen with the keyboard up", () => {
    mockKeyboardVisible = true;
    const tree = render();
    const start = tree.root.findAll(
      (n) => typeof n.type !== "string" && n.props.accessibilityLabel === "Start using Dime",
    );
    expect(start.length).toBeGreaterThan(0);
    act(() => tree.unmount());
  });
});
