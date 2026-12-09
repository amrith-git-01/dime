import { ThemeProvider } from "@/theme/ThemeProvider";

import { Keyboard } from "react-native";

import { describeTimeZone } from "@/lib/region";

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

const mockNavigate = jest.fn();
const mockSetParams = jest.fn();
let mockDismissKeyboard: jest.SpyInstance;
let mockRoute: { name: string; params?: unknown } = { name: "ProfileSetup" };
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate, setParams: mockSetParams }),
  useRoute: () => mockRoute,
}));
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

beforeEach(() => {
  jest.clearAllMocks();
  mockDismissKeyboard = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
  mockRoute = { name: "ProfileSetup" };
});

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

  it("has a labelled Change avatar button that asks for a new random avatar", () => {
    const onPickAvatar = jest.fn();
    const tree = render(<SetupHomePreview {...props} onPickAvatar={onPickAvatar} />);
    expect(texts(tree)).toContain("Change avatar");
    press(tree, "Change avatar");
    expect(onPickAvatar).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it("tapping the avatar does the same", () => {
    const onPickAvatar = jest.fn();
    const tree = render(<SetupHomePreview {...props} onPickAvatar={onPickAvatar} />);
    const [avatar] = tree.root.findAll(
      (n) => n.props.testID === "setup-avatar" && typeof n.props.onPress === "function",
    );
    act(() => (avatar?.props.onPress as () => void)());
    expect(onPickAvatar).toHaveBeenCalledTimes(1);
    expect(PREVIEW_MONTH_AMOUNT).toBe(1234.56);
    act(() => tree.unmount());
  });

  it("the Change avatar button is locked while saving", () => {
    const tree = render(<SetupHomePreview {...props} disabled />);
    const [button] = tree.root.findAll(
      (n) => typeof n.type !== "string" && n.props.accessibilityLabel === "Change avatar",
    );
    expect(button?.props.disabled).toBe(true);
    act(() => tree.unmount());
  });
});

describe("RegionFields", () => {
  function fields(over: Partial<React.ComponentProps<typeof RegionFields>> = {}) {
    return (
      <RegionFields
        origin="ProfileSetup"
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
      // Country and Time zone still open their pages; the currency has none.
      press(tree, "Country, United Kingdom");
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      expect(mockNavigate).not.toHaveBeenCalledWith(
        "RegionPicker",
        expect.objectContaining({ kind: "currency" }),
      );
      act(() => tree.unmount());
    });
  });

  it("a row opens its picker page for the current value, and the keyboard goes down first", () => {
    const tree = render(fields());
    press(tree, "Currency, GBP · British pound");
    expect(mockDismissKeyboard).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith("RegionPicker", {
      kind: "currency",
      selected: "GBP",
      origin: "ProfileSetup",
    });
    press(tree, "Country, United Kingdom");
    expect(mockNavigate).toHaveBeenLastCalledWith("RegionPicker", {
      kind: "country",
      selected: "GB",
      origin: "ProfileSetup",
    });
    press(tree, `Time zone, ${describeTimeZone("Europe/London").label}`);
    expect(mockNavigate).toHaveBeenLastCalledWith("RegionPicker", {
      kind: "timeZone",
      selected: "Europe/London",
      origin: "ProfileSetup",
    });
    act(() => tree.unmount());
  });

  it("from Settings the picker returns to Settings -> Account", () => {
    mockRoute = { name: "SettingsAccount" };
    const tree = render(fields({ currencyLocked: true, origin: "SettingsAccount" }));
    press(tree, "Country, United Kingdom");
    expect(mockNavigate).toHaveBeenCalledWith("RegionPicker", {
      kind: "country",
      selected: "GB",
      origin: "SettingsAccount",
    });
    act(() => tree.unmount());
  });

  describe("a choice coming back from a picker page", () => {
    it("is applied once and the param is cleared", () => {
      const onCountryChange = jest.fn();
      mockRoute = {
        name: "ProfileSetup",
        params: { regionPick: { kind: "country", value: "JP", nonce: 1 } },
      };
      const tree = render(fields({ onCountryChange }));
      expect(onCountryChange).toHaveBeenCalledTimes(1);
      expect(onCountryChange).toHaveBeenCalledWith("JP");
      expect(mockSetParams).toHaveBeenCalledWith({ regionPick: undefined });
      // Another render with the same (not yet cleared) pick does not apply it again.
      act(() => tree.update(<ThemeProvider>{fields({ onCountryChange })}</ThemeProvider>));
      expect(onCountryChange).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    });

    it("routes a currency and a time zone to their handlers", () => {
      const onCurrencyChange = jest.fn();
      const onTimeZoneChange = jest.fn();
      mockRoute = {
        name: "ProfileSetup",
        params: { regionPick: { kind: "currency", value: "AUD", nonce: 2 } },
      };
      const first = render(fields({ onCurrencyChange, onTimeZoneChange }));
      expect(onCurrencyChange).toHaveBeenCalledWith("AUD");
      act(() => first.unmount());

      mockRoute = {
        name: "ProfileSetup",
        params: { regionPick: { kind: "timeZone", value: "Asia/Tokyo", nonce: 3 } },
      };
      const second = render(fields({ onCurrencyChange, onTimeZoneChange }));
      expect(onTimeZoneChange).toHaveBeenCalledWith("Asia/Tokyo");
      act(() => second.unmount());
    });

    it("never changes the currency in Settings", () => {
      const onCurrencyChange = jest.fn();
      mockRoute = {
        name: "SettingsAccount",
        params: { regionPick: { kind: "currency", value: "AUD", nonce: 4 } },
      };
      const tree = render(fields({ currencyLocked: true, onCurrencyChange }));
      expect(onCurrencyChange).not.toHaveBeenCalled();
      act(() => tree.unmount());
    });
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
