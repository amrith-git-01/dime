import { ThemeProvider } from "@/theme/ThemeProvider";

import { SettingsAccountEditor } from "../components/SettingsAccountEditor";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock("react-native-keyboard-controller", () => ({
  KeyboardAvoidingView: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("@/lib/haptics/nativeHaptics", () => ({ triggerHaptic: jest.fn() }));
// The region rows open picker pages of the stack they sit in; this suite only reads the rows.
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: jest.fn(), setParams: jest.fn() }),
  useRoute: () => ({ name: "SettingsAccount" }),
}));
jest.mock("@/components/profile/ProfileAvatarEditor", () => ({
  ProfileAvatarEditor: () => null,
}));
jest.mock("@/components/bento", () => ({ BentoEditorFooter: () => null }));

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

function render(element: React.ReactElement) {
  let tree!: Tree;
  act(() => {
    tree = create(<ThemeProvider>{element}</ThemeProvider>);
  });
  return tree;
}

function texts(tree: Tree): string[] {
  return tree.root
    .findAll((n) => typeof n.type === "string" && typeof n.props.children === "string")
    .map((n) => n.props.children as string);
}

const pressables = (tree: Tree, prefix: string) =>
  tree.root.findAll(
    (n) =>
      typeof n.type !== "string" &&
      typeof n.props.accessibilityLabel === "string" &&
      n.props.accessibilityLabel.startsWith(prefix) &&
      typeof n.props.onPress === "function",
  );

describe("SettingsAccountEditor: region rows", () => {
  function editor() {
    return (
      <SettingsAccountEditor
        previewAvatarUrl=""
        avatarName="Ada"
        username="Ada"
        email="ada@example.com"
        onUsernameChange={jest.fn()}
        country="GB"
        currency="GBP"
        timeZone="Europe/London"
        onCountryChange={jest.fn()}
        onTimeZoneChange={jest.fn()}
        onRefreshRandomAvatar={jest.fn()}
        saveLoading={false}
        saveDisabled
        onClear={jest.fn()}
        onSave={jest.fn()}
      />
    );
  }

  it("offers Country and Time zone to change, and shows the currency read-only with its note", () => {
    const tree = render(editor());
    expect(pressables(tree, "Country,")).toHaveLength(1);
    expect(pressables(tree, "Time zone,")).toHaveLength(1);
    expect(pressables(tree, "Currency")).toHaveLength(0);
    const shown = texts(tree);
    expect(shown).toContain("GBP · British pound");
    expect(shown).toContain("Set when you joined. It can't be changed.");
    act(() => tree.unmount());
  });
});
