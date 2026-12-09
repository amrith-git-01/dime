import { ThemeProvider } from "@/theme/ThemeProvider";
import { useAuthSessionStore } from "@/stores/authSessionStore";
import { useCurrentUserStore } from "@/stores/currentUserStore";
import { useGoogleAuthGate } from "@/stores/googleAuthGate";
import { useSignInHintStore } from "@/stores/signInHintStore";

import RootNavigator from "../RootNavigator";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));

// A minimal navigator: it renders the one screen the root gating picked.
jest.mock("@react-navigation/native-stack", () => ({
  createNativeStackNavigator: () => ({
    Navigator: ({ children }: { children: React.ReactNode }) => children,
    Screen: ({ component: Screen }: { component: React.ComponentType }) => <Screen />,
  }),
}));

const mockSetContentReady = jest.fn();
const mockMarkShellReady = jest.fn();
jest.mock("@/components/app/SplashRevealContext", () => ({
  useSplashReveal: () => ({
    setContentReady: mockSetContentReady,
    markShellReady: mockMarkShellReady,
  }),
}));
jest.mock("@/features/categories/hooks/useCategoriesRealtimeSync", () => ({
  useCategoriesRealtimeSync: jest.fn(),
}));
jest.mock("@/features/transactions/hooks/useTransactionsRealtimeSync", () => ({
  useTransactionsRealtimeSync: jest.fn(),
}));
jest.mock("@/features/notifications/hooks/useNotificationsRealtimeSync", () => ({
  useNotificationsRealtimeSync: jest.fn(),
}));
jest.mock("@/features/auth/hooks/useSignOut", () => ({
  useSignOut: () => ({ signOut: jest.fn(), loading: false }),
}));
jest.mock("@/components/ui", () => {
  const { Text, Pressable } = jest.requireActual("react-native");
  return {
    Button: ({ title, onPress }: { title: string; onPress: () => void }) => (
      <Pressable accessibilityRole="button" onPress={onPress}>
        <Text>{title}</Text>
      </Pressable>
    ),
  };
});
jest.mock("@/screens/auth/AuthScreen", () => {
  const { Text } = jest.requireActual("react-native");
  return { __esModule: true, default: () => <Text>screen:Auth</Text> };
});
jest.mock("@/screens/onboarding/ProfileSetupScreen", () => {
  const { Text } = jest.requireActual("react-native");
  return { __esModule: true, default: () => <Text>screen:ProfileSetup</Text> };
});
jest.mock("@/screens/region/RegionPickerScreen", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    __esModule: true,
    default: () => <Text>screen:RegionPicker</Text>,
    REGION_PICKER_TITLES: { country: "Country", currency: "Currency", timeZone: "Time zone" },
  };
});
jest.mock("../MainStackNavigator", () => {
  const { Text } = jest.requireActual("react-native");
  return { __esModule: true, default: () => <Text>screen:Main</Text> };
});

const mockRefetch = jest.fn();
let mockMe = {
  data: undefined as unknown,
  isError: false,
  isFetched: false,
  isFetching: false,
  isPlaceholderData: false,
  refetch: mockRefetch,
};
const mockUseMe = jest.fn((_userId: string | undefined) => mockMe);
jest.mock("@/features/profile/hooks/useCurrentUserProfileQuery", () => ({
  useCurrentUserProfileQuery: (userId: string | undefined) => mockUseMe(userId),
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

const USERNAME_PROFILE = {
  id: "user-1",
  email: "a@example.com",
  username: "ada",
  avatar_url: null,
  currency: "INR",
  country: "IN",
  locale: "en-IN",
  timezone: "Asia/Kolkata",
};

function signIn(userId: string | undefined) {
  useAuthSessionStore.setState({
    session: userId ? ({ user: { id: userId, email: null } } as never) : null,
    userId,
  });
}

function render() {
  let tree!: Tree;
  act(() => {
    tree = create(
      <ThemeProvider>
        <RootNavigator />
      </ThemeProvider>,
    );
  });
  return tree;
}

function texts(tree: Tree): string[] {
  return tree.root
    .findAll((node) => node.type === "Text" && typeof node.props.children === "string")
    .map((node) => node.props.children as string);
}

const ME_PENDING = { data: undefined, isError: false, isFetched: false, isFetching: true, isPlaceholderData: false };
const ME_FAILED = { data: undefined, isError: true, isFetched: true, isFetching: false, isPlaceholderData: false };

beforeEach(() => {
  jest.clearAllMocks();
  mockMe = { ...ME_PENDING, refetch: mockRefetch };
  signIn(undefined);
  useCurrentUserStore.setState({ profile: null });
  useGoogleAuthGate.setState({ isPending: false });
  useSignInHintStore.setState({ hint: null });
});

describe("RootNavigator gating", () => {
  it("shows the sign-in screen when signed out", () => {
    const tree = render();
    expect(texts(tree)).toContain("screen:Auth");
    expect(texts(tree)).not.toContain("screen:RegionPicker");
    tree.unmount();
  });

  it("keeps the sign-in screen up while Google sign-in is running, and holds /me back", () => {
    signIn("user-1");
    useGoogleAuthGate.setState({ isPending: true });
    const tree = render();
    expect(texts(tree)).toContain("screen:Auth");
    expect(mockUseMe).toHaveBeenCalledWith(undefined);
    tree.unmount();
  });

  it("opens the main tabs straight away for a stored profile with a username", () => {
    signIn("user-1");
    useCurrentUserStore.setState({ profile: USERNAME_PROFILE });
    const tree = render();
    expect(texts(tree)).toContain("screen:Main");
    tree.unmount();
  });

  it("ignores a profile left on disk by another account", () => {
    signIn("user-2");
    useCurrentUserStore.setState({ profile: USERNAME_PROFILE });
    const tree = render();
    expect(texts(tree)).not.toContain("screen:Main");
    tree.unmount();
  });

  it("waits on the neutral loader while /me is pending and nothing is known", () => {
    signIn("user-1");
    const tree = render();
    expect(texts(tree)).toEqual([]);
    expect(mockSetContentReady).toHaveBeenLastCalledWith(false);
    tree.unmount();
  });

  it("sends a returning user whose first /me failed, with nothing on disk, to the main tabs (cold start)", () => {
    signIn("user-1");
    mockMe = { ...ME_FAILED, refetch: mockRefetch };
    const tree = render();
    expect(texts(tree)).toContain("screen:Main");
    tree.unmount();
  });

  describe("right after sign-in", () => {
    it("goes to profile setup for a user the server says is not onboarded, even though /me failed", () => {
      signIn("user-1");
      useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: false } });
      mockMe = { ...ME_FAILED, refetch: mockRefetch };
      const tree = render();
      expect(texts(tree)).toContain("screen:ProfileSetup");
      expect(texts(tree)).not.toContain("screen:Main");
      tree.unmount();
    });

    it("registers the region picker pages next to the form, for setup only", () => {
      signIn("user-1");
      useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: false } });
      const setup = render();
      expect(texts(setup)).toContain("screen:ProfileSetup");
      expect(texts(setup)).toContain("screen:RegionPicker");
      act(() => setup.unmount());

      // The Main stack registers its own copy (for Settings); the root does not while signed in and onboarded.
      act(() => {
        useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: true } });
        useCurrentUserStore.setState({ profile: USERNAME_PROFILE });
      });
      const main = render();
      expect(texts(main)).toContain("screen:Main");
      expect(texts(main)).not.toContain("screen:RegionPicker");
      act(() => main.unmount());
    });

    it("goes straight to setup without waiting for /me", () => {
      signIn("user-1");
      useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: false } });
      const tree = render();
      expect(texts(tree)).toContain("screen:ProfileSetup");
      tree.unmount();
    });

    it("opens the main tabs for an onboarded user whose /me failed", () => {
      signIn("user-1");
      useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: true } });
      mockMe = { ...ME_FAILED, refetch: mockRefetch };
      const tree = render();
      expect(texts(tree)).toContain("screen:Main");
      tree.unmount();
    });

    it("shows a retry screen, not the main tabs, when the server sent no flag and /me failed", () => {
      signIn("user-1");
      useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: null } });
      mockMe = { ...ME_FAILED, refetch: mockRefetch };
      const tree = render();
      expect(texts(tree)).toContain("We couldn't load your account");
      expect(texts(tree)).not.toContain("screen:Main");
      const retry = tree.root.findAll(
        (node) => node.props.accessibilityRole === "button" && typeof node.props.onPress === "function",
      )[0];
      act(() => (retry?.props.onPress as () => void)());
      expect(mockRefetch).toHaveBeenCalledTimes(1);
      tree.unmount();
    });

    it("ignores a hint that belongs to another user", () => {
      signIn("user-2");
      useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: null } });
      mockMe = { ...ME_FAILED, refetch: mockRefetch };
      const tree = render();
      expect(texts(tree)).toContain("screen:Main");
      tree.unmount();
    });

    it("forgets the hint once /me has really answered", () => {
      signIn("user-1");
      useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: null } });
      mockMe = {
        data: USERNAME_PROFILE,
        isError: false,
        isFetched: true,
        isFetching: false,
        isPlaceholderData: false,
        refetch: mockRefetch,
      };
      const tree = render();
      expect(texts(tree)).toContain("screen:Main");
      expect(useSignInHintStore.getState().hint).toBeNull();
      tree.unmount();
    });

    it("keeps the hint while the only data is the seeded placeholder", () => {
      signIn("user-1");
      useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: false } });
      useCurrentUserStore.setState({
        profile: { ...USERNAME_PROFILE, username: null },
      });
      mockMe = {
        data: { ...USERNAME_PROFILE, username: null },
        isError: false,
        isFetched: false,
        isFetching: true,
        isPlaceholderData: true,
        refetch: mockRefetch,
      };
      const tree = render();
      expect(useSignInHintStore.getState().hint).not.toBeNull();
      expect(texts(tree)).toContain("screen:ProfileSetup");
      tree.unmount();
    });
  });
});
