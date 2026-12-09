import { AxiosError } from "axios";

import { useAuthSessionStore } from "@/stores/authSessionStore";
import { useCurrentUserStore } from "@/stores/currentUserStore";
import { useSignInHintStore } from "@/stores/signInHintStore";
import { renderHookWithClient } from "@/test-utils/renderHookWithClient";
import { createTestQueryClient } from "@/test-utils/testQueryClient";

import {
  SAVE_FAILED_MESSAGE,
  useProfileSetupScreenModel,
} from "../useProfileSetupScreenModel";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("expo-secure-store", () => ({
  getItem: () => "0123456789abcdef0123456789abcdef",
  setItem: () => undefined,
}));
jest.mock("expo-crypto", () => {
  let n = 0;
  return {
    randomUUID: () => `seed-${(n += 1)}`,
    getRandomBytes: () => new Uint8Array(16),
  };
});
// useFocusEffect runs its callback like an effect, so the Back handler is registered.
jest.mock("@react-navigation/native", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories cannot close over imports
    (require("react") as typeof import("react")).useEffect(callback, [callback]);
  },
}));

// A UK phone, whatever the machine running the tests is set to.
const DETECTED = {
  locale: "en-GB",
  country: "GB",
  currency: "GBP",
  timeZone: "Europe/London",
};
jest.mock("@/lib/region", () => ({
  ...jest.requireActual("@/lib/region"),
  detectRegion: () => DETECTED,
}));

const mockUpload = jest.fn();
jest.mock("@/features/profile/api/avatarApi", () => ({
  uploadProfileAvatarFromUrl: (url: string) => mockUpload(url),
}));
const mockPutProfile = jest.fn();
jest.mock("@/features/profile/api/meApi", () => ({
  putProfile: (payload: unknown) => mockPutProfile(payload),
}));
const mockReportError = jest.fn();
jest.mock("@/lib/reportError", () => ({
  reportError: (...args: unknown[]) => mockReportError(...args),
}));
const mockConfirmSignOut = jest.fn();
let mockSignOutLoading = false;
jest.mock("@/features/auth/hooks/useConfirmSignOut", () => ({
  useConfirmSignOut: () => ({
    confirmSignOut: mockConfirmSignOut,
    signOutLoading: mockSignOutLoading,
    signOutConfirmModalProps: { message: "You'll need to sign in again to use the app." },
  }),
}));

type BackHandlerFn = () => boolean;
let backHandler: BackHandlerFn | null = null;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { BackHandler } = require("react-native") as {
  BackHandler: { addEventListener: jest.Mock };
};

const GOOGLE_PHOTO = "https://lh3.googleusercontent.com/a/photo=s96-c";
const STORED_AVATAR = "https://api.example.com/media/avatars/user-1/avatar.jpg?v=1";
const SAVED = {
  id: "user-1",
  email: "a@example.com",
  username: "José",
  avatar_url: null,
  currency: "GBP",
  country: "GB",
  locale: "en-GB",
  timezone: "Europe/London",
};

function failure(status: number, detail: unknown) {
  return new AxiosError("failed", "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    data: { detail },
    statusText: "",
    headers: {},
    config: {} as never,
  });
}

function render() {
  return renderHookWithClient(createTestQueryClient(), () =>
    useProfileSetupScreenModel(),
  );
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  jest.clearAllMocks();
  mockSignOutLoading = false;
  backHandler = null;
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_event, handler) => {
    backHandler = handler as BackHandlerFn;
    return { remove: () => undefined };
  });
  useAuthSessionStore.setState({ session: null, userId: "user-1" });
  useCurrentUserStore.setState({ profile: null });
  useSignInHintStore.setState({
    hint: {
      userId: "user-1",
      onboarded: false,
      givenName: "José",
      photoUrl: GOOGLE_PHOTO,
    },
  });
  mockUpload.mockResolvedValue({ avatar_url: STORED_AVATAR });
  mockPutProfile.mockResolvedValue(SAVED);
});

describe("useProfileSetupScreenModel: prefill", () => {
  it("starts from the Google first name and photo and the device's region", () => {
    const hook = render();
    expect(hook.current.username).toBe("José");
    expect(hook.current.avatarUrl).toBe(GOOGLE_PHOTO);
    expect(hook.current.country).toBe("GB");
    expect(hook.current.currency).toBe("GBP");
    expect(hook.current.timeZone).toBe("Europe/London");
    expect(hook.current.locale).toBe("en-GB");
    expect(hook.current.nameError).toBeNull();
    expect(hook.current.disabled).toBe(false);
  });

  it("starts empty (no photo, no name) when there is no hint, or the hint is for another user", () => {
    useSignInHintStore.setState({ hint: { userId: "someone-else", onboarded: false, givenName: "Eve" } });
    const hook = render();
    expect(hook.current.username).toBe("");
    expect(hook.current.avatarUrl).toBe("");
  });

  it("cuts a very long Google name to the 40 character limit", () => {
    useSignInHintStore.setState({
      hint: { userId: "user-1", onboarded: false, givenName: "x".repeat(60) },
    });
    expect(render().current.username).toHaveLength(40);
  });

  it("a random avatar replaces the Google photo, and each tap gives a new one", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.onPickAvatar();
    });
    const first = hook.current.avatarUrl;
    expect(first).toContain("api.dicebear.com");
    expect(first).not.toBe(GOOGLE_PHOTO);
    await hook.act(async () => {
      hook.current.onPickAvatar();
    });
    expect(hook.current.avatarUrl).not.toBe(first);
  });
});

describe("useProfileSetupScreenModel: region", () => {
  it("changing the country moves the currency to that country's default", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.onCountryChange("JP");
    });
    expect(hook.current.country).toBe("JP");
    expect(hook.current.currency).toBe("JPY");
  });

  it("a currency picked by hand sticks when the country changes afterwards", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.onCurrencyChange("USD");
    });
    await hook.act(async () => {
      hook.current.onCountryChange("DE");
    });
    expect(hook.current.country).toBe("DE");
    expect(hook.current.currency).toBe("USD");
  });

  it("the time zone is its own choice", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.onTimeZoneChange("Asia/Tokyo");
    });
    expect(hook.current.timeZone).toBe("Asia/Tokyo");
    expect(hook.current.country).toBe("GB");
  });
});

describe("useProfileSetupScreenModel: Start using Dime", () => {
  it("saves name, currency, country, locale and time zone in one call", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.onStart();
    });
    expect(mockPutProfile).toHaveBeenCalledTimes(1);
    expect(mockPutProfile).toHaveBeenCalledWith({
      username: "José",
      currency: "GBP",
      country: "GB",
      locale: "en-GB",
      timezone: "Europe/London",
    });
    expect(useCurrentUserStore.getState().profile).toEqual({ ...SAVED, avatar_url: STORED_AVATAR });
    expect(hook.current.saveError).toBeNull();
  });

  it("sends what was changed, trimmed", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.onNameChange("  山田太郎  ");
      hook.current.onCountryChange("JP");
      hook.current.onTimeZoneChange("Asia/Tokyo");
    });
    await hook.act(async () => {
      hook.current.onStart();
    });
    expect(mockPutProfile).toHaveBeenCalledWith({
      username: "山田太郎",
      currency: "JPY",
      country: "JP",
      locale: "en-GB",
      timezone: "Asia/Tokyo",
    });
  });

  it("the avatar goes up after the save, and its address is merged into the saved profile", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.onStart();
    });
    await hook.act(async () => {
      await flush();
    });
    expect(mockUpload).toHaveBeenCalledWith(GOOGLE_PHOTO);
    expect(mockPutProfile.mock.invocationCallOrder[0]).toBeLessThan(
      mockUpload.mock.invocationCallOrder[0] as number,
    );
    expect(useCurrentUserStore.getState().profile?.avatar_url).toBe(STORED_AVATAR);
  });

  it("uploads the random avatar when one was picked", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.onPickAvatar();
    });
    const picked = hook.current.avatarUrl;
    await hook.act(async () => {
      hook.current.onStart();
    });
    await hook.act(async () => {
      await flush();
    });
    expect(mockUpload).toHaveBeenCalledWith(picked);
  });

  it("does not upload anything when there is no picture (initials)", async () => {
    useSignInHintStore.setState({ hint: { userId: "user-1", onboarded: false, givenName: "José" } });
    const hook = render();
    await hook.act(async () => {
      hook.current.onStart();
    });
    await hook.act(async () => {
      await flush();
    });
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("a failing avatar upload is logged and never blocks: the saved profile stays", async () => {
    mockUpload.mockRejectedValue(new Error("upload down"));
    const hook = render();
    await hook.act(async () => {
      hook.current.onStart();
    });
    await hook.act(async () => {
      await flush();
    });
    expect(mockReportError).toHaveBeenCalledWith(
      expect.any(Error),
      "profile setup avatar upload failed",
    );
    expect(hook.current.saveError).toBeNull();
    expect(useCurrentUserStore.getState().profile).toEqual(SAVED);
  });

  it("a failed save shows the message, keeps everything typed and saves on retry", async () => {
    mockPutProfile.mockRejectedValueOnce(new Error("Network Error"));
    const hook = render();
    await hook.act(async () => {
      hook.current.onNameChange("José Álvarez");
      hook.current.onCountryChange("JP");
    });
    await hook.act(async () => {
      hook.current.onStart();
    });
    expect(hook.current.saveError).toBe(SAVE_FAILED_MESSAGE);
    expect(hook.current.saveError).toBe(
      "Couldn't finish setup. Check your connection and try again.",
    );
    expect(hook.current.username).toBe("José Álvarez");
    expect(hook.current.country).toBe("JP");
    expect(hook.current.currency).toBe("JPY");
    expect(hook.current.avatarUrl).toBe(GOOGLE_PHOTO);
    expect(mockUpload).not.toHaveBeenCalled();
    expect(useCurrentUserStore.getState().profile).toBeNull();

    await hook.act(async () => {
      hook.current.onStart();
    });
    expect(mockPutProfile).toHaveBeenCalledTimes(2);
    expect(hook.current.saveError).toBeNull();
    expect(useCurrentUserStore.getState().profile).toEqual({ ...SAVED, avatar_url: STORED_AVATAR });
  });

  it("editing clears the failure message", async () => {
    mockPutProfile.mockRejectedValueOnce(new Error("Network Error"));
    const hook = render();
    await hook.act(async () => {
      hook.current.onStart();
    });
    expect(hook.current.saveError).not.toBeNull();
    await hook.act(async () => {
      hook.current.onNameChange("José A");
    });
    expect(hook.current.saveError).toBeNull();
  });

  it("an empty name does not save and shows the one message", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.onNameChange("   ");
    });
    expect(hook.current.nameError).toBe("Enter a name");
    await hook.act(async () => {
      hook.current.onStart();
    });
    expect(mockPutProfile).not.toHaveBeenCalled();
  });

  it("a name the server refuses is reported on the field, not as a failed save", async () => {
    mockPutProfile.mockRejectedValueOnce(
      failure(422, [{ type: "string_too_short", loc: ["body", "username"], msg: "Name is not allowed" }]),
    );
    const hook = render();
    await hook.act(async () => {
      hook.current.onStart();
    });
    expect(hook.current.nameError).toBe("Enter a name");
    expect(hook.current.saveError).toBeNull();
  });

  it("a double tap runs one save", async () => {
    let finish!: () => void;
    mockPutProfile.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(SAVED);
        }),
    );
    const hook = render();
    await hook.act(async () => {
      hook.current.onStart();
      hook.current.onStart();
      await Promise.resolve();
    });
    await hook.act(async () => {
      await flush();
    });
    expect(mockPutProfile).toHaveBeenCalledTimes(1);
    expect(hook.current.saving).toBe(true);
    expect(hook.current.disabled).toBe(true);
    await hook.act(async () => {
      finish();
    });
  });

  it("does not write the saved profile back after the user signed out mid-save", async () => {
    let finish!: () => void;
    mockPutProfile.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(SAVED);
        }),
    );
    const hook = render();
    await hook.act(async () => {
      hook.current.onStart();
      await flush();
    });
    useAuthSessionStore.setState({ session: null, userId: undefined });
    await hook.act(async () => {
      finish();
      await flush();
    });
    expect(useCurrentUserStore.getState().profile).toBeNull();
  });
});

describe("useProfileSetupScreenModel: leaving", () => {
  it("hardware Back asks 'Leave setup?' before signing out", async () => {
    const hook = render();
    await hook.act(async () => {
      expect(backHandler?.()).toBe(true);
    });
    expect(mockConfirmSignOut).toHaveBeenCalledTimes(1);
    expect(hook.current.leaveModalProps.title).toBe("Leave setup?");
    expect(hook.current.leaveModalProps.message).toBe("You'll be signed out.");
  });

  it("'Not you? Sign out' asks the plain sign-out question", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.onSignOutPress();
    });
    expect(mockConfirmSignOut).toHaveBeenCalledTimes(1);
    expect(hook.current.leaveModalProps.title).toBe("Sign out?");
    expect(hook.current.leaveModalProps.message).toBe(
      "You'll need to sign in again to use the app.",
    );
  });

  it("Back is ignored (but still consumed) while saving, so it cannot start a sign-out mid-save", async () => {
    let finish!: () => void;
    mockPutProfile.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(SAVED);
        }),
    );
    const hook = render();
    await hook.act(async () => {
      hook.current.onStart();
      await flush();
    });
    expect(hook.current.disabled).toBe(true);
    expect(backHandler?.()).toBe(true);
    expect(mockConfirmSignOut).not.toHaveBeenCalled();
    await hook.act(async () => {
      finish();
    });
  });

  it("locks the form while signing out", () => {
    mockSignOutLoading = true;
    expect(render().current.disabled).toBe(true);
  });
});
