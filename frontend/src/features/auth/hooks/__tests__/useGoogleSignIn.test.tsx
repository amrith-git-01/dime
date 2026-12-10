import { useCurrentUserStore } from "@/stores/currentUserStore";
import { useGoogleAuthGate } from "@/stores/googleAuthGate";
import { useSignInHintStore } from "@/stores/signInHintStore";
import { renderHookWithClient } from "@/test-utils/renderHookWithClient";
import { createTestQueryClient } from "@/test-utils/testQueryClient";

import { useGoogleSignIn } from "../useGoogleSignIn";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));

const mockSignIn = jest.fn();
const mockHasPlayServices = jest.fn();
const mockGoogleSignOut = jest.fn();
const mockSignInSilently = jest.fn();
const mockClearCachedToken = jest.fn();
jest.mock("@react-native-google-signin/google-signin", () => ({
  GoogleSignin: {
    hasPlayServices: () => mockHasPlayServices(),
    signIn: () => mockSignIn(),
    signInSilently: () => mockSignInSilently(),
    signOut: () => mockGoogleSignOut(),
    clearCachedAccessToken: (token: string) => mockClearCachedToken(token),
  },
  isCancelledResponse: (r: { type?: string }) => r?.type === "cancelled",
  isSuccessResponse: (r: { type?: string }) => r?.type === "success",
  isErrorWithCode: (e: unknown) =>
    typeof e === "object" && e !== null && "code" in e,
  statusCodes: {
    SIGN_IN_CANCELLED: "SIGN_IN_CANCELLED",
    IN_PROGRESS: "IN_PROGRESS",
    PLAY_SERVICES_NOT_AVAILABLE: "PLAY_SERVICES_NOT_AVAILABLE",
  },
}));

const mockExchange = jest.fn();
jest.mock("@/lib/auth/session", () => {
  class AuthNetworkError extends Error {}
  class AuthRejectedError extends Error {}
  class GoogleTokenNotFreshError extends AuthRejectedError {}
  return {
    AuthNetworkError,
    AuthRejectedError,
    GoogleTokenNotFreshError,
    signInWithGoogleIdToken: (...args: unknown[]) => mockExchange(...args),
  };
});
const mockLegal = jest.fn();
jest.mock("@/lib/legal", () => ({ getLegalLinks: () => mockLegal() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const authErrors = require("@/lib/auth/session") as {
  AuthNetworkError: new (message: string) => Error;
  GoogleTokenNotFreshError: new (message: string) => Error;
};

const SESSION = { user: { id: "user-1", email: "a@example.com" } };
const googleOk = { type: "success", data: { idToken: "id-token" } };

function render() {
  return renderHookWithClient(createTestQueryClient(), () => useGoogleSignIn());
}

beforeEach(() => {
  jest.clearAllMocks();
  mockHasPlayServices.mockResolvedValue(true);
  mockLegal.mockReturnValue(null);
  mockGoogleSignOut.mockResolvedValue(null);
  mockClearCachedToken.mockResolvedValue(null);
  mockSignInSilently.mockResolvedValue({ type: "noSavedCredentialFound", data: null });
  useGoogleAuthGate.setState({ isPending: false });
  useSignInHintStore.setState({ hint: null });
  useCurrentUserStore.setState({ profile: null });
});

describe("useGoogleSignIn", () => {
  it("signs in, records the server's onboarded flag and releases the gate", async () => {
    mockSignIn.mockResolvedValue(googleOk);
    mockExchange.mockResolvedValue({ session: SESSION, onboarded: true });
    const hook = render();
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(mockExchange).toHaveBeenCalledWith("id-token", undefined);
    expect(useSignInHintStore.getState().hint).toEqual({
      userId: "user-1",
      onboarded: true,
      givenName: null,
      photoUrl: null,
    });
    expect(useCurrentUserStore.getState().profile).toBeNull();
    expect(hook.current.error).toBeNull();
    expect(useGoogleAuthGate.getState().isPending).toBe(false);
  });

  it("seeds an empty profile for a user the server says is not onboarded, so a failed /me still reaches setup", async () => {
    mockSignIn.mockResolvedValue(googleOk);
    mockExchange.mockResolvedValue({ session: SESSION, onboarded: false });
    const hook = render();
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(useCurrentUserStore.getState().profile).toEqual({
      id: "user-1",
      email: "a@example.com",
      username: null,
      avatar_url: null,
      currency: null,
      country: null,
      locale: null,
      timezone: null,
    });
  });

  it("keeps the Google first name and photo on the in-memory hint for the setup screen", async () => {
    mockSignIn.mockResolvedValue({
      type: "success",
      data: {
        idToken: "id-token",
        user: { givenName: " José ", photo: "https://lh3.googleusercontent.com/a/x=s96-c", name: "José Álvarez" },
      },
    });
    mockExchange.mockResolvedValue({ session: SESSION, onboarded: false });
    const hook = render();
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(useSignInHintStore.getState().hint).toEqual({
      userId: "user-1",
      onboarded: false,
      givenName: "José",
      photoUrl: "https://lh3.googleusercontent.com/a/x=s96-c",
    });
    // Never written to the device: the profile that is stored carries neither.
    expect(JSON.stringify(useCurrentUserStore.getState().profile)).not.toContain("José");
  });

  it("keeps a missing flag (an older server) as null", async () => {
    mockSignIn.mockResolvedValue(googleOk);
    mockExchange.mockResolvedValue({ session: SESSION, onboarded: null });
    const hook = render();
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(useSignInHintStore.getState().hint).toEqual({
      userId: "user-1",
      onboarded: null,
      givenName: null,
      photoUrl: null,
    });
  });

  it("sends the terms and privacy versions only when the notice is configured", async () => {
    mockSignIn.mockResolvedValue(googleOk);
    mockExchange.mockResolvedValue({ session: SESSION, onboarded: true });
    mockLegal.mockReturnValue({
      termsUrl: "https://t",
      privacyUrl: "https://p",
      termsVersion: "tv",
      privacyVersion: "pv",
    });
    const hook = render();
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(mockExchange).toHaveBeenCalledWith("id-token", {
      termsVersion: "tv",
      privacyVersion: "pv",
    });
  });

  it("treats cancelling and an in-progress sign-in as silent", async () => {
    const hook = render();
    mockSignIn.mockResolvedValueOnce({ type: "cancelled" });
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(hook.current.error).toBeNull();

    mockSignIn.mockRejectedValueOnce({ code: "SIGN_IN_CANCELLED" });
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(hook.current.error).toBeNull();

    mockSignIn.mockRejectedValueOnce({ code: "IN_PROGRESS" });
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(hook.current.error).toBeNull();
    expect(mockExchange).not.toHaveBeenCalled();
    expect(useGoogleAuthGate.getState().isPending).toBe(false);
  });

  it("shows plain-language errors, never the SDK's raw text", async () => {
    const hook = render();
    mockSignIn.mockRejectedValueOnce(
      Object.assign(new Error("DEVELOPER_ERROR: 10"), { code: "10" }),
    );
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(hook.current.error).toBe("Couldn't sign in with Google. Try again.");

    mockHasPlayServices.mockRejectedValueOnce({
      code: "PLAY_SERVICES_NOT_AVAILABLE",
    });
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(hook.current.error).toContain("Google Play services");
  });

  it("shows the auth layer's own user-facing messages", async () => {
    mockSignIn.mockResolvedValue(googleOk);
    mockExchange.mockRejectedValueOnce(
      new authErrors.AuthNetworkError("Sign-in is unavailable right now. Try again."),
    );
    const hook = render();
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(hook.current.error).toBe(
      "Sign-in is unavailable right now. Try again.",
    );
    expect(useSignInHintStore.getState().hint).toBeNull();
  });

  it("reports a missing id token", async () => {
    mockSignIn.mockResolvedValue({ type: "success", data: { idToken: null } });
    const hook = render();
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(hook.current.error).toBe(
      "Couldn't complete Google sign-in. Try again.",
    );
    expect(mockExchange).not.toHaveBeenCalled();
  });

  it("ignores a second tap while a sign-in is running (the first one keeps the gate)", async () => {
    let release!: (value: unknown) => void;
    mockSignIn.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    mockExchange.mockResolvedValue({ session: SESSION, onboarded: true });
    const hook = render();
    let first!: Promise<void>;
    await hook.act(async () => {
      first = hook.current.signInWithGoogle();
      await Promise.resolve();
    });
    expect(useGoogleAuthGate.getState().isPending).toBe(true);

    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    // The second call returned at once: no second Google sheet, and the gate is still held.
    expect(mockSignIn).toHaveBeenCalledTimes(1);
    expect(useGoogleAuthGate.getState().isPending).toBe(true);
    expect(hook.current.error).toBeNull();

    await hook.act(async () => {
      release(googleOk);
      await first;
    });
    expect(mockExchange).toHaveBeenCalledTimes(1);
    expect(useGoogleAuthGate.getState().isPending).toBe(false);
  });

  it("drops the accepted token from Google's cache so the next sign-in gets a new one", async () => {
    mockSignIn.mockResolvedValue(googleOk);
    mockExchange.mockResolvedValue({ session: SESSION, onboarded: true });
    const hook = render();
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(mockClearCachedToken).toHaveBeenCalledWith("id-token");
  });

  it("still signs in when clearing the cached token fails", async () => {
    mockSignIn.mockResolvedValue(googleOk);
    mockExchange.mockResolvedValue({ session: SESSION, onboarded: true });
    mockClearCachedToken.mockRejectedValue(new Error("no play services"));
    const hook = render();
    await hook.act(async () => {
      await hook.current.signInWithGoogle();
    });
    expect(hook.current.error).toBeNull();
    expect(useSignInHintStore.getState().hint?.userId).toBe("user-1");
  });

  describe("a used or stale Google token (server replay protection)", () => {
    const notFresh = () => new authErrors.GoogleTokenNotFreshError("Invalid Google ID token.");

    it("clears the cached token and gets a new one silently, without a second picker", async () => {
      mockSignIn.mockResolvedValue({
        type: "success",
        data: { idToken: "id-token", user: { givenName: "Asha", photo: null } },
      });
      mockSignInSilently.mockResolvedValue({
        type: "success",
        data: { idToken: "fresh-token", user: { givenName: null, photo: null } },
      });
      mockExchange
        .mockRejectedValueOnce(notFresh())
        .mockResolvedValueOnce({ session: SESSION, onboarded: true });
      const hook = render();
      await hook.act(async () => {
        await hook.current.signInWithGoogle();
      });
      expect(mockClearCachedToken).toHaveBeenNthCalledWith(1, "id-token");
      expect(mockSignIn).toHaveBeenCalledTimes(1);
      expect(mockGoogleSignOut).not.toHaveBeenCalled();
      expect(mockExchange).toHaveBeenNthCalledWith(2, "fresh-token", undefined);
      expect(useSignInHintStore.getState().hint?.givenName).toBe("Asha");
      expect(hook.current.error).toBeNull();
    });

    it("falls back to the picker when Google silently returns the same token", async () => {
      mockSignIn
        .mockResolvedValueOnce(googleOk)
        .mockResolvedValueOnce({ type: "success", data: { idToken: "fresh-token" } });
      mockSignInSilently.mockResolvedValue(googleOk);
      mockExchange
        .mockRejectedValueOnce(notFresh())
        .mockResolvedValueOnce({ session: SESSION, onboarded: true });
      const hook = render();
      await hook.act(async () => {
        await hook.current.signInWithGoogle();
      });
      expect(mockSignIn).toHaveBeenCalledTimes(2);
      expect(mockExchange).toHaveBeenNthCalledWith(2, "fresh-token", undefined);
      expect(hook.current.error).toBeNull();
    });

    it("with no silent token, clears the cached token and account, asks the picker once and signs in", async () => {
      mockSignIn
        .mockResolvedValueOnce(googleOk)
        .mockResolvedValueOnce({ type: "success", data: { idToken: "fresh-token" } });
      mockExchange
        .mockRejectedValueOnce(notFresh())
        .mockResolvedValueOnce({ session: SESSION, onboarded: true });
      const hook = render();
      await hook.act(async () => {
        await hook.current.signInWithGoogle();
      });
      expect(mockClearCachedToken).toHaveBeenNthCalledWith(1, "id-token");
      expect(mockGoogleSignOut).toHaveBeenCalledTimes(1);
      expect(mockExchange).toHaveBeenNthCalledWith(1, "id-token", undefined);
      expect(mockExchange).toHaveBeenNthCalledWith(2, "fresh-token", undefined);
      expect(useSignInHintStore.getState().hint).toEqual({
        userId: "user-1",
        onboarded: true,
        givenName: null,
        photoUrl: null,
      });
      expect(hook.current.error).toBeNull();
      expect(useGoogleAuthGate.getState().isPending).toBe(false);
    });

    it("retries only once: a second refusal shows the error", async () => {
      mockSignIn.mockResolvedValue(googleOk);
      mockExchange.mockRejectedValue(notFresh());
      const hook = render();
      await hook.act(async () => {
        await hook.current.signInWithGoogle();
      });
      expect(mockExchange).toHaveBeenCalledTimes(2);
      expect(hook.current.error).toBe("Invalid Google ID token.");
      expect(useGoogleAuthGate.getState().isPending).toBe(false);
    });

    it("a silent sign-in that throws falls back to the picker", async () => {
      mockSignIn
        .mockResolvedValueOnce(googleOk)
        .mockResolvedValueOnce({ type: "success", data: { idToken: "fresh-token" } });
      mockSignInSilently.mockRejectedValue(new Error("SIGN_IN_REQUIRED"));
      mockExchange
        .mockRejectedValueOnce(notFresh())
        .mockResolvedValueOnce({ session: SESSION, onboarded: true });
      const hook = render();
      await hook.act(async () => {
        await hook.current.signInWithGoogle();
      });
      expect(mockExchange).toHaveBeenNthCalledWith(2, "fresh-token", undefined);
      expect(hook.current.error).toBeNull();
    });

    it("a second picker with no token shows the original error", async () => {
      mockSignIn
        .mockResolvedValueOnce(googleOk)
        .mockResolvedValueOnce({ type: "success", data: { idToken: null } });
      mockExchange.mockRejectedValueOnce(notFresh());
      const hook = render();
      await hook.act(async () => {
        await hook.current.signInWithGoogle();
      });
      expect(mockExchange).toHaveBeenCalledTimes(1);
      expect(hook.current.error).toBe("Invalid Google ID token.");
    });

    it("backing out of the second Google sheet is not an error", async () => {
      mockSignIn.mockResolvedValueOnce(googleOk).mockResolvedValueOnce({ type: "cancelled" });
      mockExchange.mockRejectedValueOnce(notFresh());
      const hook = render();
      await hook.act(async () => {
        await hook.current.signInWithGoogle();
      });
      expect(mockExchange).toHaveBeenCalledTimes(1);
      expect(hook.current.error).toBeNull();
      expect(useSignInHintStore.getState().hint).toBeNull();
    });
  });
});
