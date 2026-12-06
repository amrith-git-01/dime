import { AccessibilityInfo, Platform } from "react-native";

import { ThemeProvider } from "@/theme/ThemeProvider";

import { FormError } from "../FormError/FormError";
import { TextField } from "../TextField/TextField";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));

/* eslint-disable @typescript-eslint/no-require-imports -- the renderer ships without types */
const { act, create } = require("react-test-renderer") as {
  act: (callback: () => void) => void;
  create: (element: React.ReactElement) => Tree;
};
/* eslint-enable @typescript-eslint/no-require-imports */

type Node = { props: Record<string, unknown>; type: unknown };
type Tree = {
  root: { findAll: (predicate: (node: Node) => boolean) => Node[] };
  update: (element: React.ReactElement) => void;
  unmount: () => void;
};

function render(element: React.ReactElement) {
  let tree!: Tree;
  act(() => {
    tree = create(<ThemeProvider>{element}</ThemeProvider>);
  });
  return tree;
}

const originalOs = Platform.OS;
afterEach(() => {
  Platform.OS = originalOs;
  jest.restoreAllMocks();
});

describe("FormError", () => {
  it("renders nothing without a message", () => {
    const tree = render(<FormError message={null} />);
    expect(tree.root.findAll((n) => n.props.accessibilityRole === "alert")).toHaveLength(0);
    act(() => tree.unmount());
  });

  it("is a polite live region with the alert role", () => {
    const tree = render(<FormError message="Username is taken" />);
    const [alert] = tree.root.findAll((n) => n.props.accessibilityRole === "alert");
    expect(alert?.props.accessibilityLiveRegion).toBe("polite");
    expect(alert?.props.children).toBe("Username is taken");
    act(() => tree.unmount());
  });

  it("announces on iOS (which has no live regions), once per new message", () => {
    Platform.OS = "ios";
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
    announce.mockClear(); // the jest-expo preset already mocks it, so calls from earlier tests would carry over
    const tree = render(<FormError message="First" />);
    expect(announce).toHaveBeenCalledWith("First");
    act(() => tree.update(<ThemeProvider><FormError message="First" /></ThemeProvider>));
    expect(announce).toHaveBeenCalledTimes(1);
    act(() => tree.update(<ThemeProvider><FormError message="Second" /></ThemeProvider>));
    expect(announce).toHaveBeenLastCalledWith("Second");
    act(() => tree.unmount());
  });

  it("does not announce twice on Android (the live region does it)", () => {
    Platform.OS = "android";
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
    announce.mockClear(); // the jest-expo preset already mocks it, so calls from earlier tests would carry over
    const tree = render(<FormError message="Oops" />);
    expect(announce).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });
});

describe("TextField accessibility", () => {
  function input(tree: Tree) {
    return tree.root.findAll((n) => n.type === "TextInput")[0];
  }

  it("names the input after its label and passes an error as the hint", () => {
    const tree = render(
      <TextField label="Username" value="" onChangeText={() => undefined} errorMessage="Taken" />,
    );
    expect(input(tree)?.props.accessibilityLabel).toBe("Username");
    expect(input(tree)?.props.accessibilityHint).toBe("Taken");
    expect(tree.root.findAll((n) => n.props.accessibilityRole === "alert")).not.toHaveLength(0);
    act(() => tree.unmount());
  });

  it("lets a caller override the label", () => {
    const tree = render(
      <TextField label="Username" accessibilityLabel="Pick a username" value="" onChangeText={() => undefined} />,
    );
    expect(input(tree)?.props.accessibilityLabel).toBe("Pick a username");
    expect(input(tree)?.props.accessibilityHint).toBeUndefined();
    act(() => tree.unmount());
  });
});
