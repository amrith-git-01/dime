import { Text } from "react-native";

import { ContentReveal } from "../ContentReveal";

const mockReduceMotion = { value: false };
jest.mock("@/hooks/useReduceMotion", () => ({
  useReduceMotion: () => mockReduceMotion.value,
}));
jest.mock("react-native-reanimated", () => ({
  ...jest.requireActual("react-native-reanimated/mock"),
  FadeIn: { duration: () => "fade" },
}));

/* eslint-disable @typescript-eslint/no-require-imports -- the renderer ships without types */
const { act, create } = require("react-test-renderer") as {
  act: (callback: () => void | Promise<void>) => void | Promise<void>;
  create: (element: React.ReactElement) => Tree;
};
/* eslint-enable @typescript-eslint/no-require-imports */

type Node = { props: Record<string, unknown>; type: unknown };
type Tree = {
  root: { findAll: (predicate: (node: Node) => boolean) => Node[] };
  update: (element: React.ReactElement) => void;
  unmount: () => void;
};

const element = (loading: boolean) => (
  <ContentReveal loading={loading} skeleton={<Text>SKELETON</Text>}>
    <Text>CONTENT</Text>
  </ContentReveal>
);

function render(loading: boolean) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  let tree!: Tree;
  act(() => {
    tree = create(element(loading));
  });
  return tree;
}

const texts = (tree: Tree) =>
  tree.root.findAll((n) => n.type === Text).map((n) => String(n.props.children));
const fades = (tree: Tree) => tree.root.findAll((n) => n.props.entering === "fade");

beforeEach(() => {
  mockReduceMotion.value = false;
});

describe("ContentReveal", () => {
  it("shows the skeleton while loading", () => {
    const tree = render(true);
    expect(texts(tree)).toEqual(["SKELETON"]);
    expect(fades(tree)).toHaveLength(0);
    act(() => tree.unmount());
  });

  it("fades the content in when loading turns into loaded", () => {
    const tree = render(true);
    act(() => tree.update(element(false)));
    expect(texts(tree)).toEqual(["CONTENT"]);
    expect(fades(tree).length).toBeGreaterThan(0);
    act(() => tree.unmount());
  });

  it("does not fade content that was ready at mount", () => {
    const tree = render(false);
    expect(texts(tree)).toEqual(["CONTENT"]);
    expect(fades(tree)).toHaveLength(0);
    act(() => tree.unmount());
  });

  it("does not fade under reduce motion", () => {
    mockReduceMotion.value = true;
    const tree = render(true);
    act(() => tree.update(element(false)));
    expect(texts(tree)).toEqual(["CONTENT"]);
    expect(fades(tree)).toHaveLength(0);
    act(() => tree.unmount());
  });
});
