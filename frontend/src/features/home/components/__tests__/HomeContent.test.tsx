import { Text } from "react-native";

import { loadingGate } from "@/constants/motion";
import { useFirstPaintHoldStore } from "@/features/appTour/store/firstPaintHoldStore";
import { ThemeProvider } from "@/theme/ThemeProvider";

import { HomeContent } from "../HomeContent";
import type { HomeBentoContentProps } from "../bento/types";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("react-native-reanimated", () => ({
  ...jest.requireActual("react-native-reanimated/mock"),
  LinearTransition: {
    springify: () => ({ damping: () => ({ stiffness: () => ({ mass: () => ({}) }) }) }),
  },
}));

const DEFAULT_ORDER = [
  "home.month",
  "home.getStarted",
  "home.stats",
  "home.upcoming",
  "home.categories",
  "home.recent",
];
const mockOrder = {
  value: { order: DEFAULT_ORDER, ready: true, commit: jest.fn() } as {
    order: string[];
    ready: boolean;
    commit: jest.Mock;
  },
};
jest.mock("@/features/cardLayout/hooks/useCardOrder", () => ({
  useCardOrder: () => mockOrder.value,
}));
jest.mock("@/features/cardLayout/components/ArrangeCards", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { ArrangeCards: ({ screen }: { screen: string }) => <T>{`ARRANGE ${screen}`}</T> };
});

const mockHeroLoading = jest.fn();
jest.mock("../HeroMonthCard", () => {
  const { Text: T } = jest.requireActual("react-native");
  return {
    HeroMonthCard: ({ isLoading }: { isLoading: boolean }) => {
      mockHeroLoading(isLoading);
      return <T>HERO</T>;
    },
  };
});
jest.mock("../HomeCategoriesSection", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { HomeCategoriesSection: () => <T>CATEGORIES</T> };
});
jest.mock("../HomeRecentSection", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { HomeRecentSection: () => <T>RECENT</T> };
});
jest.mock("../HomeUpcomingSection", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { HomeUpcomingSection: () => <T>UPCOMING</T> };
});
jest.mock("../MonthStatRow", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { MonthStatRow: () => <T>STATS</T> };
});
jest.mock("@/features/brokeReport/components", () => ({
  ReportBanner: () => null,
  PastReportsShelf: () => null,
}));
jest.mock("@/features/onboarding/components", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { GetStartedCard: () => <T>GET STARTED</T> };
});
jest.mock("@/features/outbox/components/PendingChip", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { PendingChip: () => <T>PENDING</T> };
});
const mockPending = { items: [] as unknown[] };
jest.mock("@/features/outbox/hooks/usePendingTransactions", () => ({
  usePendingTransactions: () => mockPending,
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

const homeElement = (over: Partial<HomeBentoContentProps> = {}) => {
  const props = {
    isPending: false,
    isError: false,
    updatedLabel: null,
    ...over,
  } as unknown as HomeBentoContentProps;
  return (
    <ThemeProvider>
      <HomeContent {...props} />
    </ThemeProvider>
  );
};

function render(over: Partial<HomeBentoContentProps> = {}) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  let tree!: Tree;
  act(() => {
    tree = create(homeElement(over));
  });
  return tree;
}

const rerender = (tree: Tree, over: Partial<HomeBentoContentProps>) =>
  act(() => tree.update(homeElement(over)));

const SKELETON_LABEL = "Loading your month";
const hasSkeleton = (tree: Tree) =>
  tree.root.findAll((n) => n.props.accessibilityLabel === SKELETON_LABEL).length > 0;
const fades = (tree: Tree) => tree.root.findAll((n) => Boolean(n.props.entering));

const texts = (tree: Tree) =>
  tree.root.findAll((n) => n.type === Text).map((n) => String(n.props.children));

beforeEach(() => {
  mockOrder.value = { order: DEFAULT_ORDER, ready: true, commit: jest.fn() };
  mockPending.items = [];
});

describe("HomeContent cards", () => {
  it("renders today's layout by default, with Arrange at the end", () => {
    const tree = render();
    expect(texts(tree)).toEqual([
      "HERO",
      "GET STARTED",
      "STATS",
      "UPCOMING",
      "CATEGORIES",
      "RECENT",
      "ARRANGE home",
    ]);
    act(() => tree.unmount());
  });

  it("follows the user's order, hero included", () => {
    mockOrder.value.order = [
      "home.recent",
      "home.stats",
      "home.month",
      "home.upcoming",
      "home.categories",
      "home.getStarted",
    ];
    const tree = render();
    expect(texts(tree)).toEqual([
      "RECENT",
      "STATS",
      "HERO",
      "UPCOMING",
      "CATEGORIES",
      "GET STARTED",
      "ARRANGE home",
    ]);
    act(() => tree.unmount());
  });

  it("the sync status travels with the hero card", () => {
    mockPending.items = [{ id: "1" }];
    mockOrder.value.order = ["home.stats", "home.month", "home.recent"];
    const tree = render({ updatedLabel: "Updated just now" });
    expect(texts(tree).slice(0, 4)).toEqual(["STATS", "HERO", "PENDING", "Updated just now"]);
    act(() => tree.unmount());
  });

  it("shows the sync status only when there is something to say", () => {
    const tree = render();
    expect(texts(tree)).not.toContain("PENDING");
    act(() => tree.unmount());
  });

  it("keeps the error line above everything", () => {
    mockOrder.value.order = ["home.recent", "home.month"];
    const tree = render({ isError: true });
    expect(texts(tree)[0]).toBe("Could not load spending data.");
    act(() => tree.unmount());
  });

  describe("first paint", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("shows one Home-shaped skeleton, not the cards, while their data is on the way", () => {
      const tree = render({ awaitingFirstData: true });
      expect(hasSkeleton(tree)).toBe(true);
      expect(texts(tree)).toEqual([]);
      act(() => tree.unmount());
    });

    it("fades the cards in once the data is there", () => {
      const tree = render({ awaitingFirstData: true });
      rerender(tree, { awaitingFirstData: false });
      expect(hasSkeleton(tree)).toBe(false);
      expect(texts(tree)).toContain("HERO");
      expect(fades(tree).length).toBeGreaterThan(0);
      act(() => tree.unmount());
    });

    it("shows the cards at once, with no skeleton and no fade, when the data was already there", () => {
      const tree = render({ awaitingFirstData: false });
      expect(hasSkeleton(tree)).toBe(false);
      expect(texts(tree)).toContain("HERO");
      expect(fades(tree)).toHaveLength(0);
      act(() => tree.unmount());
    });

    it("shows whatever is ready after the wait, so a slow query never blocks Home", () => {
      const tree = render({ awaitingFirstData: true });
      act(() => jest.advanceTimersByTime(loadingGate.homeWaitMs - 50));
      expect(hasSkeleton(tree)).toBe(true);
      act(() => jest.advanceTimersByTime(100));
      expect(hasSkeleton(tree)).toBe(false);
      expect(texts(tree)).toContain("HERO");
      act(() => tree.unmount());
    });

    it("after the cap, a section still loading keeps its own loading state and settles on its own", () => {
      mockHeroLoading.mockClear();
      const tree = render({ awaitingFirstData: true, isPending: true });
      act(() => jest.advanceTimersByTime(loadingGate.homeWaitMs + 50));
      expect(hasSkeleton(tree)).toBe(false);
      expect(mockHeroLoading).toHaveBeenLastCalledWith(true);
      rerender(tree, { awaitingFirstData: false, isPending: false });
      expect(mockHeroLoading).toHaveBeenLastCalledWith(false);
      expect(hasSkeleton(tree)).toBe(false);
      act(() => tree.unmount());
    });

    it("tells the first-run tour to wait while it holds the first paint", () => {
      const tree = render({ awaitingFirstData: true });
      expect(useFirstPaintHoldStore.getState().held).toBe(true);
      rerender(tree, { awaitingFirstData: false });
      expect(useFirstPaintHoldStore.getState().held).toBe(false);
      act(() => tree.unmount());
      expect(useFirstPaintHoldStore.getState().held).toBe(false);
    });

    it("never goes back to the skeleton once the cards have shown", () => {
      const tree = render({ awaitingFirstData: false });
      rerender(tree, { awaitingFirstData: true });
      expect(hasSkeleton(tree)).toBe(false);
      expect(texts(tree)).toContain("HERO");
      act(() => tree.unmount());
    });

    it("holds the skeleton while a new device waits for its card order", () => {
      mockOrder.value.ready = false;
      const tree = render();
      expect(hasSkeleton(tree)).toBe(true);
      expect(texts(tree)).toEqual([]);
      act(() => tree.unmount());
    });
  });
});
