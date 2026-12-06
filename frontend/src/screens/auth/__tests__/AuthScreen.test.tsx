import { Image, StyleSheet } from "react-native";

import { SPLASH_WORDMARK_ASPECT } from "@/constants/splash";
import { ThemeProvider } from "@/theme/ThemeProvider";

import AuthScreen from "../AuthScreen";

const mockReel = jest.fn();
let mockModel = {
  busy: false,
  googleLoading: false,
  googleError: null as string | null,
  submitGoogle: jest.fn(),
};

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-navigation-bar", () => ({ setStyle: jest.fn() }));
jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 40, bottom: 20, left: 0, right: 0 }),
}));
jest.mock("@/components/layout/StackScreenShell", () => ({
  StackScreenShell: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("@/components/ui", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    Button: ({ title }: { title: string }) => <Text>{title}</Text>,
    FormError: ({ message }: { message: string | null }) =>
      message ? <Text>{message}</Text> : null,
  };
});
let mockSplashRevealed = true;
jest.mock("@/components/app/SplashRevealContext", () => ({
  useSplashReveal: () => ({ splashRevealed: mockSplashRevealed }),
}));
const mockOpenLegalPage = jest.fn();
let mockLegal: {
  termsUrl: string;
  privacyUrl: string;
  termsVersion: string;
  privacyVersion: string;
} | null = null;
jest.mock("@/lib/legal", () => ({
  getLegalLinks: () => mockLegal,
  openLegalPage: (url: string) => mockOpenLegalPage(url),
}));
jest.mock("@expo/vector-icons/MaterialCommunityIcons", () => () => null);
jest.mock("../useAuthScreenModel", () => ({
  useAuthScreenModel: () => mockModel,
}));
// The barrel also pulls in Skia-based checklist parts, so it is replaced rather than partly mocked.
jest.mock("@/features/onboarding/components", () => ({
  FeatureReel: (props: object) => {
    mockReel(props);
    return null;
  },
}));

/* eslint-disable @typescript-eslint/no-require-imports -- the renderer ships without types */
const { act, create } = require("react-test-renderer") as {
  act: (callback: () => void | Promise<void>) => void | Promise<void>;
  create: (element: React.ReactElement) => Tree;
};
/* eslint-enable @typescript-eslint/no-require-imports */

type Node = { props: Record<string, unknown>; type: unknown };
type Tree = {
  root: {
    findAll: (predicate: (node: Node) => boolean) => Node[];
    findAllByType: (type: unknown) => Node[];
  };
  unmount: () => void;
};

function render() {
  let tree!: Tree;
  act(() => {
    tree = create(
      <ThemeProvider>
        <AuthScreen />
      </ThemeProvider>,
    );
  });
  return tree;
}

function unmount(tree: Tree) {
  act(() => {
    tree.unmount();
  });
}

function texts(tree: Tree): string[] {
  return tree.root
    .findAll(() => true)
    .filter((node) => node.type === "Text" && typeof node.props.children === "string")
    .map((node) => node.props.children as string);
}

describe("AuthScreen", () => {
  beforeEach(() => {
    mockReel.mockClear();
    mockOpenLegalPage.mockClear();
    mockSplashRevealed = true;
    mockLegal = null;
    mockModel = { ...mockModel, busy: false, googleError: null };
  });

  it("sizes the wordmark from the image aspect so it sits flush left", () => {
    const tree = render();
    const [image] = tree.root.findAllByType(Image);
    const style = StyleSheet.flatten(image.props.style as never) as {
      width: number;
      height: number;
    };
    expect(style.width).toBe(84);
    expect(style.height).toBeCloseTo(84 / SPLASH_WORDMARK_ASPECT, 5);
    expect(image.props.accessibilityLabel).toBe("Dime");
    unmount(tree);
  });

  it("shows the headline, subhead and button, without the trust row", () => {
    const tree = render();
    const all = texts(tree);
    expect(all).toContain("Know where your money goes");
    expect(all).toContain("Log it in seconds. Watch your month take shape.");
    expect(all).toContain("Continue with Google");
    expect(all).not.toContain("No bank login · Your data is never sold");
    unmount(tree);
  });

  it("shows a sign-in error above the button", () => {
    mockModel = { ...mockModel, googleError: "Sign-in failed" };
    const tree = render();
    expect(texts(tree)).toContain("Sign-in failed");
    unmount(tree);
  });

  it("gives the frameless reel the measured region, minus its top gap, and pauses it while busy", () => {
    mockModel = { ...mockModel, busy: true };
    const tree = render();
    const region = tree.root.findAll(
      (node) => typeof node.props.onLayout === "function",
    )[0];
    act(() => {
      (region.props.onLayout as (event: object) => void)({
        nativeEvent: { layout: { width: 327, height: 400 } },
      });
    });
    const last = mockReel.mock.calls[mockReel.mock.calls.length - 1][0];
    expect(last).toMatchObject({
      frameless: true,
      availableWidth: 327,
      availableHeight: 384,
      paused: true,
    });
    unmount(tree);
  });

  it("keeps the reel paused until the splash has lifted", () => {
    mockSplashRevealed = false;
    const tree = render();
    expect(mockReel.mock.calls[mockReel.mock.calls.length - 1][0]).toMatchObject({ paused: true });
    unmount(tree);

    mockSplashRevealed = true;
    const revealed = render();
    expect(mockReel.mock.calls[mockReel.mock.calls.length - 1][0]).toMatchObject({ paused: false });
    unmount(revealed);
  });

  it("shows no terms line until both legal URLs are configured", () => {
    const tree = render();
    expect(texts(tree).join(" ")).not.toContain("By continuing");
    unmount(tree);
  });

  it("shows the terms line with links that open the Terms and the Privacy Policy", () => {
    mockLegal = {
      termsUrl: "https://example.com/terms",
      privacyUrl: "https://example.com/privacy",
      termsVersion: "v1",
      privacyVersion: "v1",
    };
    const tree = render();
    const links = tree.root.findAll((node) => typeof node.type === "string" && node.props.accessibilityRole === "link");
    expect(links.map((l) => l.props.children)).toEqual(["Terms", "Privacy Policy"]);
    (links[0]?.props.onPress as () => void)();
    (links[1]?.props.onPress as () => void)();
    expect(mockOpenLegalPage).toHaveBeenNthCalledWith(1, "https://example.com/terms");
    expect(mockOpenLegalPage).toHaveBeenNthCalledWith(2, "https://example.com/privacy");
    const line = tree.root.findAll(
      (node) => node.type === "Text" && Array.isArray(node.props.children),
    );
    const flat = line
      .flatMap((n) => n.props.children as unknown[])
      .filter((c): c is string => typeof c === "string")
      .join("");
    expect(flat).toContain("By continuing you agree to the ");
    expect(flat).toContain("You must be 18 or older.");
    unmount(tree);
  });

  it("lets the subhead follow the system font size and keeps the headline under 1.5x", () => {
    const tree = render();
    const headline = tree.root.findAll((n) => n.props.accessibilityRole === "header")[0];
    expect(headline?.props.maxFontSizeMultiplier).toBe(1.5);
    const subhead = tree.root.findAll(
      (n) => n.type === "Text" && n.props.children === "Log it in seconds. Watch your month take shape.",
    )[0];
    expect(subhead?.props.maxFontSizeMultiplier).toBeUndefined();
    unmount(tree);
  });
});
