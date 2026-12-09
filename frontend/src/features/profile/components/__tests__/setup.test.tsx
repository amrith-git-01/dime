import { ThemeProvider } from "@/theme/ThemeProvider";

import { RegionFields } from "../setup/RegionFields";
import { PREVIEW_MONTH_AMOUNT, SetupHomePreview } from "../setup/SetupHomePreview";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock("react-native-keyboard-controller", () => ({
  KeyboardAvoidingView: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("@/lib/haptics/nativeHaptics", () => ({ triggerHaptic: jest.fn() }));
jest.mock("@/hooks/useAvatarRefreshAnimation", () => ({
  useAvatarRefreshAnimation: () => ({ avatarAnimatedStyle: {}, runRefreshFeedback: jest.fn() }),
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

function press(tree: Tree, label: string) {
  const [node] = tree.root.findAll(
    (n) =>
      typeof n.type !== "string" &&
      n.props.accessibilityLabel === label &&
      typeof n.props.onPress === "function",
  );
  expect(node).toBeDefined();
  act(() => {
    (node?.props.onPress as () => void)();
  });
}

describe("SetupHomePreview", () => {
  const props = {
    avatarUrl: "",
    name: "José",
    currency: "GBP",
    locale: "en-GB",
    onPickAvatar: jest.fn(),
  };

  it("greets by name and shows the month total in the chosen currency", () => {
    const tree = render(<SetupHomePreview {...props} />);
    const shown = texts(tree);
    expect(shown.some((t) => /^Good (morning|afternoon|evening), José$/.test(t))).toBe(true);
    expect(shown).toContain("This month");
    expect(shown.some((t) => t.includes("£") && t.includes("1,234.56"))).toBe(true);
    act(() => tree.unmount());
  });

  it("follows the currency: yen has no decimals", () => {
    const tree = render(<SetupHomePreview {...props} currency="JPY" locale="ja-JP" />);
    const amount = texts(tree).find((t) => /1,235/.test(t));
    expect(amount).toBeDefined();
    expect(amount).not.toContain(".");
    act(() => tree.unmount());
  });

  it("an empty name greets without a comma", () => {
    const tree = render(<SetupHomePreview {...props} name="  " />);
    expect(texts(tree).some((t) => /^Good (morning|afternoon|evening)$/.test(t))).toBe(true);
    act(() => tree.unmount());
  });

  it("tapping the avatar asks for a new random one", () => {
    const onPickAvatar = jest.fn();
    const tree = render(<SetupHomePreview {...props} onPickAvatar={onPickAvatar} />);
    press(tree, "New random avatar");
    expect(onPickAvatar).toHaveBeenCalledTimes(1);
    expect(PREVIEW_MONTH_AMOUNT).toBe(1234.56);
    act(() => tree.unmount());
  });
});

describe("RegionFields", () => {
  function fields(over: Partial<React.ComponentProps<typeof RegionFields>> = {}) {
    return (
      <RegionFields
        country="GB"
        currency="GBP"
        timeZone="Europe/London"
        onCountryChange={jest.fn()}
        onCurrencyChange={jest.fn()}
        onTimeZoneChange={jest.fn()}
        {...over}
      />
    );
  }

  it("shows the three values and the currency note", () => {
    const tree = render(fields());
    const shown = texts(tree);
    expect(shown).toContain("United Kingdom");
    expect(shown).toContain("GBP · British pound");
    expect(shown.some((t) => t.startsWith("London"))).toBe(true);
    expect(shown).toContain("Pick carefully: your currency can't be changed later.");
    act(() => tree.unmount());
  });

  describe("with the currency locked (Settings)", () => {
    const rowLabel = (n: Node) => String(n.props.accessibilityLabel ?? "");

    it("shows the currency as a plain row with the note, and no way to open a list for it", () => {
      const tree = render(fields({ currencyLocked: true, onCurrencyChange: undefined }));
      const shown = texts(tree);
      expect(shown).toContain("GBP · British pound");
      expect(shown).toContain("Set when you joined. It can't be changed.");
      expect(shown).not.toContain("Pick carefully: your currency can't be changed later.");
      const pressable = tree.root.findAll(
        (n) =>
          typeof n.type !== "string" &&
          rowLabel(n).startsWith("Currency,") &&
          typeof n.props.onPress === "function",
      );
      expect(pressable).toHaveLength(0);
      // Country and Time zone still open their lists.
      press(tree, "Country, United Kingdom");
      expect(tree.root.findAll((n) => rowLabel(n).startsWith("AUD ·"))).toHaveLength(0);
      act(() => tree.unmount());
    });
  });

  it("a row opens its sheet and choosing an item reports it and closes the sheet", () => {
    const onCurrencyChange = jest.fn();
    const tree = render(fields({ onCurrencyChange }));
    const rowLabel = (n: Node) => String(n.props.accessibilityLabel ?? "");
    expect(tree.root.findAll((n) => rowLabel(n) === "AUD · Australian dollar, A$")).toHaveLength(0);
    press(tree, "Currency, GBP · British pound");
    press(tree, "AUD · Australian dollar, A$");
    expect(onCurrencyChange).toHaveBeenCalledWith("AUD");
    expect(tree.root.findAll((n) => rowLabel(n) === "AUD · Australian dollar, A$")).toHaveLength(0);
    act(() => tree.unmount());
  });

  it("is locked while saving", () => {
    const tree = render(fields({ disabled: true }));
    const rows = tree.root.findAll(
      (n) =>
        typeof n.type !== "string" &&
        typeof n.props.accessibilityLabel === "string" &&
        n.props.accessibilityLabel.startsWith("Country,"),
    );
    expect(rows[0]?.props.disabled).toBe(true);
    act(() => tree.unmount());
  });
});
