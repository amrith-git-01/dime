import { NavigationContainer } from "@react-navigation/native";

import { ThemeProvider } from "@/theme/ThemeProvider";
import { useAuthSessionStore } from "@/stores/authSessionStore";
import { useCurrentUserStore } from "@/stores/currentUserStore";
import { useGoogleAuthGate } from "@/stores/googleAuthGate";
import { useSignInHintStore } from "@/stores/signInHintStore";

import RootNavigator from "../RootNavigator";

// The real native stack (unlike RootNavigator.test, whose stub renders every registered screen), so
// this shows which screens are actually mounted.
jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories cannot close over imports
  require("react-native-safe-area-context/jest/mock").default,
);
jest.mock("@/components/app/SplashRevealContext", () => ({
  useSplashReveal: () => ({ setContentReady: jest.fn(), markShellReady: jest.fn() }),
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
jest.mock("@/screens/auth/AuthScreen", () => {
  const { Text: MockText } = jest.requireActual("react-native");
  return { __esModule: true, default: () => <MockText>screen:Auth</MockText> };
});
jest.mock("@/screens/onboarding/ProfileSetupScreen", () => {
  const { Text: MockText, Pressable: MockPressable } = jest.requireActual("react-native");
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories cannot close over imports
  const { useNavigation: useNav } = require("@react-navigation/native");
  return {
    __esModule: true,
    default: function ProfileSetup() {
      const navigation = useNav();
      return (
        <MockPressable
          accessibilityLabel="open picker"
          onPress={() =>
            navigation.navigate("RegionPicker", {
              kind: "country",
              selected: "GB",
              origin: "ProfileSetup",
            })
          }
        >
          <MockText>screen:ProfileSetup</MockText>
        </MockPressable>
      );
    },
  };
});
jest.mock("@/screens/region/RegionPickerScreen", () => {
  const { Text: MockText } = jest.requireActual("react-native");
  return {
    __esModule: true,
    default: () => <MockText>screen:RegionPicker</MockText>,
    REGION_PICKER_TITLES: { country: "Country", currency: "Currency", timeZone: "Time zone" },
  };
});
jest.mock("../MainStackNavigator", () => {
  const { Text: MockText } = jest.requireActual("react-native");
  return { __esModule: true, default: () => <MockText>screen:Main</MockText> };
});
jest.mock("@/features/profile/hooks/useCurrentUserProfileQuery", () => ({
  useCurrentUserProfileQuery: () => ({
    data: undefined,
    isError: false,
    isFetched: false,
    isFetching: true,
    isPlaceholderData: false,
    refetch: jest.fn(),
  }),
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

const texts = (tree: Tree) =>
  tree.root
    .findAll((n) => n.type === "Text" && typeof n.props.children === "string")
    .map((n) => n.props.children as string);

beforeEach(() => {
  useAuthSessionStore.setState({
    session: { user: { id: "user-1", email: null } } as never,
    userId: "user-1",
  });
  useCurrentUserStore.setState({ profile: null });
  useGoogleAuthGate.setState({ isPending: false });
  useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: false } });
});

describe("RootNavigator with the real stack: region picker", () => {
  it("the picker opens over profile setup, and going to Main leaves only Main mounted", () => {
    let tree!: Tree;
    act(() => {
      tree = create(
        <ThemeProvider>
          <NavigationContainer>
            <RootNavigator />
          </NavigationContainer>
        </ThemeProvider>,
      );
    });
    expect(texts(tree)).toContain("screen:ProfileSetup");
    expect(texts(tree)).not.toContain("screen:RegionPicker");

    const [open] = tree.root.findAll(
      (n) =>
        typeof n.type !== "string" &&
        n.props.accessibilityLabel === "open picker" &&
        typeof n.props.onPress === "function",
    );
    act(() => (open?.props.onPress as () => void)());
    expect(texts(tree)).toContain("screen:RegionPicker");

    // The profile now has a username: the root route becomes "main" while the picker is open.
    act(() => {
      useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: true } });
      useCurrentUserStore.setState({
        profile: {
          id: "user-1",
          email: "a@example.com",
          username: "ada",
          avatar_url: null,
          currency: "GBP",
          country: "GB",
          locale: "en-GB",
          timezone: "Europe/London",
        },
      });
    });
    expect(texts(tree)).toContain("screen:Main");
    expect(texts(tree)).not.toContain("screen:RegionPicker");
    expect(texts(tree)).not.toContain("screen:ProfileSetup");
    act(() => tree.unmount());
  });
});
