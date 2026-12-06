import { AccessibilityInfo, StyleSheet } from "react-native";

import { ThemeProvider } from "@/theme/ThemeProvider";

import { FeatureReel } from "../FeatureReel";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("@/lib/haptics/nativeHaptics", () => ({
  triggerTickHaptic: jest.fn(() => Promise.resolve()),
}));
jest.mock("@react-navigation/native", () => ({ useIsFocused: () => true }));
jest.mock("react-native-reanimated", () => ({
  ...jest.requireActual("react-native-reanimated/mock"),
  useFrameCallback: () => ({ setActive: () => undefined }),
}));
jest.mock("@shopify/react-native-skia", () => {
  const Empty = () => null;
  const path = { addArc: jest.fn() };
  return {
    Canvas: Empty,
    Circle: Empty,
    Path: Empty,
    Skia: {
      Path: { Make: () => path },
      XYWHRect: () => ({}),
    },
  };
});
jest.mock("react-native-gesture-handler", () => {
  const { View } = jest.requireActual("react-native");
  // Every builder method returns the same chainable object; detectors just render children.
  const chain: Record<string, unknown> = new Proxy(
    {},
    { get: () => () => chain },
  );
  return {
    Gesture: { LongPress: () => chain },
    GestureDetector: ({ children }: { children: React.ReactNode }) => (
      <View>{children}</View>
    ),
  };
});

/* eslint-disable @typescript-eslint/no-require-imports -- the renderer ships without types */
const { act, create } = require("react-test-renderer") as {
  act: (callback: () => void | Promise<void>) => void | Promise<void>;
  create: (element: React.ReactElement) => ReelTree;
};
/* eslint-enable @typescript-eslint/no-require-imports */

type ReelNode = {
  props: Record<string, unknown>;
};
type ReelTree = {
  root: {
    findAllByProps: (props: object) => ReelNode[];
    findAll: (predicate: (node: ReelNode) => boolean) => ReelNode[];
  };
  toJSON: () => unknown;
  unmount: () => void;
};

type Json = { props: Record<string, unknown>; children?: Json[] };

const ROOMY = { availableWidth: 328, availableHeight: 420 };

/** Async so the accessibility-info promises the hooks start settle inside `act`. */
async function renderReel(
  props: Partial<React.ComponentProps<typeof FeatureReel>> = {},
) {
  let tree!: ReelTree;
  await act(async () => {
    tree = create(
      <ThemeProvider>
        <FeatureReel {...ROOMY} {...props} />
      </ThemeProvider>,
    );
  });
  return tree;
}

function unmount(tree: ReelTree) {
  act(() => {
    tree.unmount();
  });
}

type ControlLabel =
  | "Previous feature"
  | "Next feature"
  | "Pause features"
  | "Play features";

function chevron(tree: ReelTree, label: ControlLabel) {
  const node = tree.root.findAll(
    (candidate) =>
      candidate.props.accessibilityRole === "button" &&
      candidate.props.accessibilityLabel === label &&
      typeof candidate.props.onPress === "function",
  )[0];
  if (!node) {
    throw new Error(`no "${label}" button`);
  }
  return node;
}

function tap(tree: ReelTree, label: ControlLabel) {
  const node = chevron(tree, label);
  act(() => {
    (node.props.onPress as () => void)();
  });
  // The swap starts with a fade-out; its timer is armed once the state has rendered.
  act(() => {
    jest.advanceTimersByTime(400);
  });
}

function reelNode(tree: ReelTree) {
  const nodes = tree.root.findAllByProps({ accessibilityRole: "adjustable" });
  return nodes.find((node) => typeof node.props.onAccessibilityAction === "function");
}

function fire(tree: ReelTree, actionName: "increment" | "decrement") {
  const node = reelNode(tree);
  act(() => {
    (node?.props.onAccessibilityAction as (event: object) => void)({
      nativeEvent: { actionName },
    });
  });
  // The swap starts with a fade-out; its timer is armed once the state has rendered.
  act(() => {
    jest.advanceTimersByTime(400);
  });
}

describe("FeatureReel", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("starts on the first scene with an adjustable, labelled container", async () => {
    const tree = await renderReel();
    const node = reelNode(tree);
    expect(node?.props.accessibilityLabel).toBe(
      "Feature preview, Just say it, 1 of 6",
    );
    expect(node?.props.accessibilityActions).toEqual([
      { name: "increment", label: "Next feature" },
      { name: "decrement", label: "Previous feature" },
    ]);
    expect(tree.toJSON()).toBeTruthy();
    unmount(tree);
  });

  it("increment / decrement move between scenes and wrap around", async () => {
    const tree = await renderReel();

    fire(tree, "increment");
    expect(reelNode(tree)?.props.accessibilityLabel).toBe(
      "Feature preview, Snap the receipt, 2 of 6",
    );

    fire(tree, "decrement");
    fire(tree, "decrement");
    expect(reelNode(tree)?.props.accessibilityLabel).toBe(
      "Feature preview, Ask anything, 6 of 6",
    );

    fire(tree, "increment");
    expect(reelNode(tree)?.props.accessibilityLabel).toBe(
      "Feature preview, Just say it, 1 of 6",
    );
    unmount(tree);
  });

  it("renders every scene without throwing", async () => {
    const tree = await renderReel();
    for (let i = 0; i < 6; i += 1) {
      fire(tree, "increment");
    }
    expect(reelNode(tree)?.props.accessibilityLabel).toContain("1 of 6");
    unmount(tree);
  });

  it("renders nothing when there is almost no room", async () => {
    const tree = await renderReel({ availableHeight: 80 });
    expect(tree.toJSON()).toBeNull();
    unmount(tree);
  });

  it("lays out the card, then the caption, the progress bar and the chevron row", async () => {
    const tree = await renderReel();
    const root = tree.toJSON() as { children: Json[] };
    expect(root.children).toHaveLength(4);
    const [card, caption, progress, chevrons] = root.children;
    expect(JSON.stringify(card)).toContain('"adjustable"');
    expect(caption.props.accessibilityLiveRegion).toBe("polite");
    expect(JSON.stringify(progress)).toContain('"flexDirection":"row"');
    expect(JSON.stringify(progress)).not.toContain('"adjustable"');
    expect(JSON.stringify(chevrons)).toContain('"flex-end"');
    unmount(tree);
  });

  it("has previous and next buttons with 44 dp touch targets", async () => {
    const tree = await renderReel();
    for (const label of ["Previous feature", "Next feature"] as const) {
      const props = chevron(tree, label).props as {
        hitSlop: number;
        accessibilityState: { disabled: boolean };
        style: (state: { pressed: boolean }) => unknown;
      };
      const size = StyleSheet.flatten(props.style({ pressed: false }) as never) as {
        width: number;
        height: number;
      };
      expect(size.width + props.hitSlop * 2).toBeGreaterThanOrEqual(44);
      expect(size.height + props.hitSlop * 2).toBeGreaterThanOrEqual(44);
      expect(props.accessibilityState.disabled).toBe(false);
    }
    unmount(tree);
  });

  it("the buttons step one scene and wrap around in both directions", async () => {
    const tree = await renderReel();

    tap(tree, "Next feature");
    expect(reelNode(tree)?.props.accessibilityLabel).toBe(
      "Feature preview, Snap the receipt, 2 of 6",
    );

    tap(tree, "Previous feature");
    tap(tree, "Previous feature");
    expect(reelNode(tree)?.props.accessibilityLabel).toBe(
      "Feature preview, Ask anything, 6 of 6",
    );

    tap(tree, "Next feature");
    expect(reelNode(tree)?.props.accessibilityLabel).toBe(
      "Feature preview, Just say it, 1 of 6",
    );
    unmount(tree);
  });

  it("the buttons are disabled while the reel is frozen (Google sign-in)", async () => {
    const tree = await renderReel({ paused: true });
    for (const label of ["Previous feature", "Next feature"] as const) {
      const props = chevron(tree, label).props as {
        disabled: boolean;
        accessibilityState: { disabled: boolean };
      };
      expect(props.disabled).toBe(true);
      expect(props.accessibilityState.disabled).toBe(true);
    }
    unmount(tree);
  });

  it("frameless only drops the card's hairline border; the default keeps it", async () => {
    const framed = await renderReel();
    const framedStyle = StyleSheet.flatten(
      reelNode(framed)?.props.style as never,
    ) as { borderWidth?: number };
    expect(framedStyle.borderWidth).toBe(StyleSheet.hairlineWidth);
    unmount(framed);

    const plain = await renderReel({ frameless: true });
    const plainStyle = StyleSheet.flatten(
      reelNode(plain)?.props.style as never,
    ) as { borderWidth?: number; backgroundColor?: string };
    expect(plainStyle.borderWidth).toBeUndefined();
    expect(plainStyle.backgroundColor).toBeDefined();
    unmount(plain);
  });

  describe("Pause / Play button", () => {
    it("is a labelled 44 dp button at the start of the control row, showing Pause while it plays", async () => {
      const tree = await renderReel();
      const props = chevron(tree, "Pause features").props as {
        hitSlop: number;
        accessibilityState: { disabled: boolean };
        style: (state: { pressed: boolean }) => unknown;
      };
      const size = StyleSheet.flatten(props.style({ pressed: false }) as never) as {
        width: number;
        height: number;
        marginRight?: string;
      };
      expect(size.width + props.hitSlop * 2).toBeGreaterThanOrEqual(44);
      expect(size.height + props.hitSlop * 2).toBeGreaterThanOrEqual(44);
      expect(size.marginRight).toBe("auto");
      expect(props.accessibilityState.disabled).toBe(false);
      unmount(tree);
    });

    it("toggles between Pause and Play and reflects the state in its label", async () => {
      const tree = await renderReel();
      tap(tree, "Pause features");
      expect(() => chevron(tree, "Pause features")).toThrow();
      expect(chevron(tree, "Play features")).toBeTruthy();
      tap(tree, "Play features");
      expect(chevron(tree, "Pause features")).toBeTruthy();
      unmount(tree);
    });

    it("leaves the previous / next buttons working while paused", async () => {
      const tree = await renderReel();
      tap(tree, "Pause features");
      tap(tree, "Next feature");
      expect(reelNode(tree)?.props.accessibilityLabel).toBe(
        "Feature preview, Snap the receipt, 2 of 6",
      );
      expect(chevron(tree, "Play features")).toBeTruthy();
      unmount(tree);
    });

    it("is disabled with the rest while the reel is frozen from outside", async () => {
      const tree = await renderReel({ paused: true });
      const props = chevron(tree, "Pause features").props as { disabled: boolean };
      expect(props.disabled).toBe(true);
      unmount(tree);
    });

    it("starts as Play, and cannot be pressed, under Reduce Motion", async () => {
      jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
      const tree = await renderReel();
      const props = chevron(tree, "Play features").props as {
        disabled: boolean;
        accessibilityHint?: string;
      };
      expect(props.disabled).toBe(true);
      expect(props.accessibilityHint).toContain("Reduce Motion");
      unmount(tree);
      jest.restoreAllMocks();
    });
  });

  it("lets the caption wrap instead of cutting it off and follow the font scale up to 1.5x", async () => {
    const tree = await renderReel();
    const caption = tree.root.findAll(
      (node) => node.props.accessibilityLiveRegion === "polite",
    )[0];
    expect(caption?.props.numberOfLines).toBe(2);
    expect(caption?.props.maxFontSizeMultiplier).toBe(1.5);
    unmount(tree);
  });
});
