import { QueryClientProvider } from "@tanstack/react-query";

import { useAuthSessionStore } from "@/stores/authSessionStore";
import { createTestQueryClient } from "@/test-utils/testQueryClient";

import { AppBootstrap } from "../AppBootstrap";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));

const mockPrefetch = jest.fn();
jest.mock("@/lib/appBootstrap", () => ({
  prefetchSiblingTabQueries: (...args: unknown[]) => mockPrefetch(...args),
}));

let mockLayoutReady = false;
const mockSetLayoutReady = jest.fn((value: boolean) => {
  mockLayoutReady = value;
});
jest.mock("../SplashRevealContext", () => ({
  useSplashReveal: () => ({
    layoutReady: mockLayoutReady,
    setLayoutReady: mockSetLayoutReady,
  }),
}));
jest.mock("../SplashBrandedShell", () => ({
  SplashBrandedShell: () => null,
}));

/* eslint-disable @typescript-eslint/no-require-imports -- the renderer ships without types */
const { act, create } = require("react-test-renderer") as {
  act: (callback: () => void) => void;
  create: (element: React.ReactElement) => Tree;
};
/* eslint-enable @typescript-eslint/no-require-imports */

type Tree = {
  root: {
    findAll: (
      predicate: (node: { props: Record<string, unknown> }) => boolean,
    ) => { props: Record<string, unknown> }[];
  };
  update: (element: React.ReactElement) => void;
  unmount: () => void;
};

function signIn(userId: string | undefined) {
  act(() => {
    useAuthSessionStore.setState({
      session: userId ? ({ user: { id: userId, email: null } } as never) : null,
      userId,
    });
  });
}

function tree(fontsReady = true) {
  const queryClient = createTestQueryClient();
  const element = (ready: boolean) => (
    <QueryClientProvider client={queryClient}>
      <AppBootstrap fontsReady={ready}>{null}</AppBootstrap>
    </QueryClientProvider>
  );
  let renderer!: Tree;
  act(() => {
    renderer = create(element(fontsReady));
  });
  const rerender = (ready: boolean) => act(() => renderer.update(element(ready)));
  const layout = () => {
    const node = renderer.root.findAll((n) => typeof n.props.onLayout === "function")[0];
    act(() => (node?.props.onLayout as () => void)());
    // The splash context is mocked, so a re-render picks up the new layoutReady.
    rerender(fontsReady);
  };
  return { renderer, queryClient, layout, rerender };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockLayoutReady = false;
  signIn(undefined);
});

describe("AppBootstrap", () => {
  it("prefetches for a stored session once the first layout is done", () => {
    signIn("user-1");
    const { queryClient, layout, renderer } = tree();
    expect(mockPrefetch).not.toHaveBeenCalled();
    layout();
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
    expect(mockPrefetch).toHaveBeenCalledWith(queryClient, "user-1");
    renderer.unmount();
  });

  it("does nothing while signed out", () => {
    const { layout, renderer } = tree();
    layout();
    expect(mockPrefetch).not.toHaveBeenCalled();
    renderer.unmount();
  });

  it("does not run before the fonts are ready", () => {
    signIn("user-1");
    mockLayoutReady = true;
    const { rerender, renderer } = tree(false);
    expect(mockPrefetch).not.toHaveBeenCalled();
    rerender(true);
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
    renderer.unmount();
  });

  it("runs after a fresh sign-in, without waiting for a restart", () => {
    const { layout, rerender, renderer } = tree();
    layout();
    expect(mockPrefetch).not.toHaveBeenCalled();
    signIn("user-1");
    rerender(true);
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
    expect(mockPrefetch.mock.calls[0]?.[1]).toBe("user-1");
    renderer.unmount();
  });

  it("does not run twice for the same user", () => {
    signIn("user-1");
    const { layout, rerender, renderer } = tree();
    layout();
    rerender(true);
    rerender(true);
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
    renderer.unmount();
  });

  it("runs again for a second account, and again after signing out and back in", () => {
    signIn("user-1");
    const { layout, rerender, renderer } = tree();
    layout();
    expect(mockPrefetch).toHaveBeenCalledTimes(1);

    signIn("user-2");
    rerender(true);
    expect(mockPrefetch).toHaveBeenCalledTimes(2);
    expect(mockPrefetch.mock.calls[1]?.[1]).toBe("user-2");

    signIn(undefined);
    rerender(true);
    signIn("user-2");
    rerender(true);
    expect(mockPrefetch).toHaveBeenCalledTimes(3);
    renderer.unmount();
  });
});
