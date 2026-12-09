import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Text } from "react-native";

import { RegionFields } from "@/features/profile/components";
import { useRegionDraft } from "@/features/profile/hooks/useRegionDraft";
import { stackScreenOptions } from "@/navigation/stackScreenOptions";
import { ThemeProvider } from "@/theme/ThemeProvider";

import RegionPickerScreen, { REGION_PICKER_TITLES } from "../RegionPickerScreen";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories cannot close over imports
  require("react-native-safe-area-context/jest/mock").default,
);
jest.mock("@/lib/haptics/nativeHaptics", () => ({ triggerHaptic: jest.fn() }));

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

const Stack = createNativeStackNavigator();

/** A form screen shaped like profile setup (the currency follows the country) or Settings (it never moves). */
function makeForm(mode: "setup" | "settings") {
  return function Form() {
    const region = useRegionDraft(
      { country: "GB", currency: "GBP", timeZone: "Europe/London" },
      { followCountry: mode === "setup" },
    );
    return (
      <>
        <Text testID="draft">{`${region.country}|${region.currency}|${region.timeZone}`}</Text>
        <RegionFields
          origin={mode === "setup" ? "ProfileSetup" : "SettingsAccount"}
          country={region.country}
          currency={region.currency}
          timeZone={region.timeZone}
          onCountryChange={region.setCountry}
          onCurrencyChange={region.setCurrency}
          onTimeZoneChange={region.setTimeZone}
          currencyLocked={mode === "settings"}
        />
      </>
    );
  };
}

function renderFlow(mode: "setup" | "settings") {
  const formName = mode === "setup" ? "ProfileSetup" : "SettingsAccount";
  const Form = makeForm(mode);
  let tree!: Tree;
  act(() => {
    tree = create(
      <ThemeProvider>
        <NavigationContainer>
          <Stack.Navigator>
            <Stack.Screen name={formName} component={Form} options={{ headerShown: false }} />
            <Stack.Screen
              name="RegionPicker"
              component={RegionPickerScreen}
              options={({ route }) => ({
                ...stackScreenOptions,
                title: REGION_PICKER_TITLES[(route.params as { kind: "country" | "currency" | "timeZone" }).kind],
              })}
            />
          </Stack.Navigator>
        </NavigationContainer>
      </ThemeProvider>,
    );
  });
  return tree;
}

const labelOf = (n: Node) => String(n.props.accessibilityLabel ?? "");
const pressables = (tree: Tree, label: string) =>
  tree.root.findAll(
    (n) =>
      typeof n.type !== "string" &&
      labelOf(n) === label &&
      typeof n.props.onPress === "function",
  );

function press(tree: Tree, label: string) {
  const [node] = pressables(tree, label);
  expect(node).toBeDefined();
  act(() => {
    (node?.props.onPress as () => void)();
  });
}

function pressStartingWith(tree: Tree, prefix: string) {
  const [node] = tree.root.findAll(
    (n) =>
      typeof n.type !== "string" &&
      labelOf(n).startsWith(prefix) &&
      typeof n.props.onPress === "function",
  );
  expect(node).toBeDefined();
  act(() => {
    (node?.props.onPress as () => void)();
  });
}

/** The list is virtualized (and has no layout in a test): search for the row so it is on screen. */
function search(tree: Tree, placeholder: string, text: string) {
  const [input] = tree.root.findAll(
    (n) => typeof n.type === "string" && n.props.accessibilityLabel === placeholder,
  );
  expect(input).toBeDefined();
  act(() => {
    (input?.props.onChangeText as (value: string) => void)(text);
  });
}

const draft = (tree: Tree) =>
  tree.root.findAll((n) => n.props.testID === "draft" && typeof n.props.children === "string")[0]
    ?.props.children;

const headerTitles = (tree: Tree) =>
  tree.root
    .findAll((n) => n.props.accessibilityRole === "header" && typeof n.props.children === "string")
    .map((n) => n.props.children);

describe("region picker pages", () => {
  it("setup: the Country page opens with the standard header, and a choice comes back to the form and moves the currency", () => {
    const tree = renderFlow("setup");
    expect(draft(tree)).toBe("GB|GBP|Europe/London");

    press(tree, "Country, United Kingdom");
    expect(headerTitles(tree)).toContain("Country");
    search(tree, "Search countries", "japan");
    press(tree, "Japan, JP");
    expect(draft(tree)).toBe("JP|JPY|Europe/London");
    act(() => tree.unmount());
  });

  it("Back on the page returns to the form with nothing changed", () => {
    const tree = renderFlow("setup");
    press(tree, "Country, United Kingdom");
    expect(headerTitles(tree)).toContain("Country");
    press(tree, "Go back");
    expect(headerTitles(tree)).not.toContain("Country");
    expect(draft(tree)).toBe("GB|GBP|Europe/London");
    act(() => tree.unmount());
  });

  it("setup: a hand-picked currency survives a later country change", () => {
    const tree = renderFlow("setup");
    press(tree, "Currency, GBP · British pound");
    expect(headerTitles(tree)).toContain("Currency");
    search(tree, "Search currencies", "australian");
    press(tree, "AUD · Australian dollar, A$");
    expect(draft(tree)).toBe("GB|AUD|Europe/London");

    press(tree, "Country, United Kingdom");
    search(tree, "Search countries", "japan");
    press(tree, "Japan, JP");
    expect(draft(tree)).toBe("JP|AUD|Europe/London");
    act(() => tree.unmount());
  });

  it("setup: the Time zone page returns a zone", () => {
    const tree = renderFlow("setup");
    pressStartingWith(tree, "Time zone,");
    expect(headerTitles(tree)).toContain("Time zone");
    search(tree, "Search cities", "tokyo");
    pressStartingWith(tree, "Tokyo");
    expect(draft(tree)).toBe("GB|GBP|Asia/Tokyo");
    act(() => tree.unmount());
  });

  it("settings: there is no Currency page, and a country change leaves the currency alone", () => {
    const tree = renderFlow("settings");
    expect(pressables(tree, "Currency, GBP · British pound")).toHaveLength(0);

    press(tree, "Country, United Kingdom");
    search(tree, "Search countries", "japan");
    press(tree, "Japan, JP");
    expect(draft(tree)).toBe("JP|GBP|Europe/London");
    act(() => tree.unmount());
  });
});
