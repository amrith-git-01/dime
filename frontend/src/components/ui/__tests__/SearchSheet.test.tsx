import { ThemeProvider } from "@/theme/ThemeProvider";

import { filterSearchItems, SearchSheet } from "../SearchSheet/SearchSheet";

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

type Item = { code: string; name: string; note?: string };
const ITEMS: Item[] = [
  { code: "GB", name: "United Kingdom", note: "GBP" },
  { code: "JP", name: "Japan", note: "JPY" },
  { code: "ST", name: "São Tomé and Príncipe", note: "STN" },
  { code: "IN", name: "India", note: "INR" },
];

function sheet(overrides: Partial<React.ComponentProps<typeof SearchSheet<Item>>> = {}) {
  return (
    <ThemeProvider>
      <SearchSheet<Item>
        visible
        title="Country"
        searchPlaceholder="Search countries"
        items={ITEMS}
        getKey={(item) => item.code}
        getLabel={(item) => item.name}
        getSecondary={(item) => item.note}
        selectedKey="JP"
        onSelect={jest.fn()}
        onClose={jest.fn()}
        {...overrides}
      />
    </ThemeProvider>
  );
}

function render(element: React.ReactElement) {
  let tree!: Tree;
  act(() => {
    tree = create(element);
  });
  return tree;
}

const hostRows = (tree: Tree) =>
  tree.root.findAll(
    (n) =>
      typeof n.type === "string" &&
      n.props.accessibilityRole === "button" &&
      (n.props.accessibilityState as { selected?: boolean } | undefined)?.selected !== undefined,
  );
const rowLabels = (tree: Tree) => hostRows(tree).map((n) => n.props.accessibilityLabel);

function typeQuery(tree: Tree, text: string) {
  const [input] = tree.root.findAll(
    (n) => typeof n.type === "string" && n.props.accessibilityLabel === "Search countries",
  );
  act(() => {
    (input?.props.onChangeText as (value: string) => void)(text);
  });
}

describe("filterSearchItems", () => {
  const text = (item: Item) => `${item.name} ${item.code}`;

  it("keeps everything for an empty query", () => {
    expect(filterSearchItems(ITEMS, "  ", text)).toHaveLength(4);
  });

  it("matches every word, in any order, ignoring case and accents", () => {
    expect(filterSearchItems(ITEMS, "kingdom united", text).map((i) => i.code)).toEqual(["GB"]);
    expect(filterSearchItems(ITEMS, "SAO tome", text).map((i) => i.code)).toEqual(["ST"]);
    expect(filterSearchItems(ITEMS, "jp", text).map((i) => i.code)).toEqual(["JP"]);
    expect(filterSearchItems(ITEMS, "zzz", text)).toEqual([]);
  });
});

describe("SearchSheet", () => {
  it("shows the title, a search field and every item as a button", () => {
    const tree = render(sheet());
    expect(
      tree.root.findAll((n) => n.props.accessibilityRole === "header" && n.props.children === "Country"),
    ).not.toHaveLength(0);
    expect(rowLabels(tree)).toEqual([
      "United Kingdom, GBP",
      "Japan, JPY",
      "São Tomé and Príncipe, STN",
      "India, INR",
    ]);
    act(() => tree.unmount());
  });

  it("marks the selected row as selected", () => {
    const tree = render(sheet({ selectedKey: "IN" }));
    const selected = hostRows(tree)
      .filter((n) => (n.props.accessibilityState as { selected?: boolean }).selected === true)
      .map((n) => n.props.accessibilityLabel);
    expect(selected).toEqual(["India, INR"]);
    act(() => tree.unmount());
  });

  it("typing filters the list", () => {
    const tree = render(sheet());
    typeQuery(tree, "united");
    expect(rowLabels(tree)).toEqual(["United Kingdom, GBP"]);
    typeQuery(tree, "sao");
    expect(rowLabels(tree)).toEqual(["São Tomé and Príncipe, STN"]);
    act(() => tree.unmount());
  });

  it("says so when nothing matches", () => {
    const tree = render(sheet({ emptyMessage: "Nothing found" }));
    typeQuery(tree, "qqqq");
    expect(rowLabels(tree)).toEqual([]);
    expect(
      tree.root.findAll((n) => n.props.children === "Nothing found" && typeof n.type === "string"),
    ).not.toHaveLength(0);
    act(() => tree.unmount());
  });

  it("choosing a row calls back with the item", () => {
    const onSelect = jest.fn();
    const tree = render(sheet({ onSelect }));
    typeQuery(tree, "india");
    const [row] = tree.root.findAll(
      (n) => typeof n.type !== "string" && n.props.accessibilityLabel === "India, INR" && typeof n.props.onPress === "function",
    );
    act(() => {
      (row?.props.onPress as () => void)();
    });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(ITEMS[3]);
    act(() => tree.unmount());
  });

  it("the close button and the backdrop call onClose", () => {
    const onClose = jest.fn();
    const tree = render(sheet({ onClose }));
    const closers = tree.root.findAll(
      (n) =>
        typeof n.type !== "string" &&
        n.props.accessibilityLabel === "Close" &&
        typeof n.props.onPress === "function",
    );
    expect(closers.length).toBeGreaterThanOrEqual(2);
    for (const closer of closers) {
      act(() => {
        (closer.props.onPress as () => void)();
      });
    }
    expect(onClose).toHaveBeenCalledTimes(closers.length);
    act(() => tree.unmount());
  });

  it("renders nothing while hidden, and starts with an empty query each time it opens", () => {
    const tree = render(sheet({ visible: false }));
    expect(rowLabels(tree)).toEqual([]);
    act(() => tree.update(sheet({ visible: true })));
    typeQuery(tree, "india");
    expect(rowLabels(tree)).toHaveLength(1);
    act(() => tree.update(sheet({ visible: false })));
    act(() => tree.update(sheet({ visible: true })));
    expect(rowLabels(tree)).toHaveLength(4);
    act(() => tree.unmount());
  });
});
