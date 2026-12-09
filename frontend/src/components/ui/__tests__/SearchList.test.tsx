import { ThemeProvider } from "@/theme/ThemeProvider";

import { filterSearchItems, SearchList, searchRowLayout } from "../SearchList/SearchList";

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

function list(overrides: Partial<React.ComponentProps<typeof SearchList<Item>>> = {}) {
  return (
    <ThemeProvider>
      <SearchList<Item>
        searchPlaceholder="Search countries"
        items={ITEMS}
        getKey={(item) => item.code}
        getLabel={(item) => item.name}
        getSecondary={(item) => item.note}
        selectedKey="JP"
        onSelect={jest.fn()}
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

describe("SearchList", () => {
  it("shows a search field and every item as a button, without taking the focus", () => {
    const tree = render(list());
    const [input] = tree.root.findAll(
      (n) => typeof n.type === "string" && n.props.accessibilityLabel === "Search countries",
    );
    expect(input).toBeDefined();
    expect(input?.props.autoFocus).toBeFalsy();
    expect(rowLabels(tree)).toEqual([
      "United Kingdom, GBP",
      "Japan, JPY",
      "São Tomé and Príncipe, STN",
      "India, INR",
    ]);
    act(() => tree.unmount());
  });

  it("marks the selected row as selected", () => {
    const tree = render(list({ selectedKey: "IN" }));
    const selected = hostRows(tree)
      .filter((n) => (n.props.accessibilityState as { selected?: boolean }).selected === true)
      .map((n) => n.props.accessibilityLabel);
    expect(selected).toEqual(["India, INR"]);
    act(() => tree.unmount());
  });

  it("typing filters the list", () => {
    const tree = render(list());
    typeQuery(tree, "united");
    expect(rowLabels(tree)).toEqual(["United Kingdom, GBP"]);
    typeQuery(tree, "sao");
    expect(rowLabels(tree)).toEqual(["São Tomé and Príncipe, STN"]);
    act(() => tree.unmount());
  });

  it("says so when nothing matches", () => {
    const tree = render(list({ emptyMessage: "Nothing found" }));
    typeQuery(tree, "qqqq");
    expect(rowLabels(tree)).toEqual([]);
    expect(
      tree.root.findAll((n) => n.props.children === "Nothing found" && typeof n.type === "string"),
    ).not.toHaveLength(0);
    act(() => tree.unmount());
  });

  it("choosing a row calls back with the item", () => {
    const onSelect = jest.fn();
    const tree = render(list({ onSelect }));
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

  it("starts with an empty query each time the page opens", () => {
    const first = render(list());
    typeQuery(first, "india");
    expect(rowLabels(first)).toHaveLength(1);
    act(() => first.unmount());
    const second = render(list());
    expect(rowLabels(second)).toHaveLength(4);
    act(() => second.unmount());
  });

  it("opens on the selected row, a few rows down, without scrolling from the top", () => {
    const many: Item[] = Array.from({ length: 40 }, (_, i) => ({
      code: `C${i}`,
      name: `Country ${i}`,
      note: `X${i}`,
    }));
    const tree = render(list({ items: many, selectedKey: "C30" }));
    const flatList = () =>
      tree.root.findAll((n) => typeof n.props.getItemLayout === "function")[0];
    expect(flatList()?.props.initialScrollIndex).toBe(27);
    // A filtered list is shorter than the start row, so it starts at the top.
    typeQuery(tree, "country 3");
    expect(flatList()?.props.initialScrollIndex).toBeUndefined();
    act(() => tree.unmount());
  });

  it("starts at the top when the selected row is already on screen", () => {
    const tree = render(list({ selectedKey: "IN" }));
    const [flatList] = tree.root.findAll((n) => typeof n.props.getItemLayout === "function");
    expect(flatList?.props.initialScrollIndex).toBeUndefined();
    act(() => tree.unmount());
  });
});

describe("searchRowLayout", () => {
  it("keeps rows one label line high at normal text sizes", () => {
    expect(searchRowLayout(1)).toEqual({ height: 58, labelLines: 1 });
  });

  it("grows with the text size and allows a two-line label for large text", () => {
    const large = searchRowLayout(2);
    expect(large.labelLines).toBe(2);
    expect(large.height).toBe(144);
  });
});
