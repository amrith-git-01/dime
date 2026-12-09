import type { MeResponse } from "@/features/profile/types";
import { useAuthSessionStore } from "@/stores/authSessionStore";
import { isTimezoneChosenManually } from "@/lib/profile/timezoneChoiceMmkv";
import { useCurrentUserStore } from "@/stores/currentUserStore";
import { useToastUiStore } from "@/stores/toastUiStore";
import { renderHookWithClient } from "@/test-utils/renderHookWithClient";
import { createTestQueryClient } from "@/test-utils/testQueryClient";

import { useSettingsAccountScreenModel } from "../useSettingsAccountScreenModel";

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
jest.mock("@/lib/region", () => ({
  ...jest.requireActual("@/lib/region"),
  detectRegion: () => ({
    locale: "en-IN",
    country: "IN",
    currency: "INR",
    timeZone: "Asia/Kolkata",
  }),
}));

const mockProfile: { value: MeResponse } = { value: makeProfile() };
jest.mock("@/features/profile/hooks/useCurrentUserProfileQuery", () => ({
  useCurrentUserProfileQuery: () => ({ data: mockProfile.value }),
}));
const mockPutProfile = jest.fn();
jest.mock("@/features/profile/api/meApi", () => ({
  putProfile: (payload: unknown) => mockPutProfile(payload),
}));
const mockUpload = jest.fn();
jest.mock("@/features/profile/api/avatarApi", () => ({
  uploadProfileAvatarFromUrl: (url: string) => mockUpload(url),
}));

function makeProfile(over: Partial<MeResponse> = {}): MeResponse {
  return {
    id: "user-1",
    email: "ada@example.com",
    username: "Ada",
    avatar_url: "https://api.example.com/media/avatars/user-1/a.png",
    currency: "INR",
    country: "IN",
    locale: "en-IN",
    timezone: "Asia/Kolkata",
    ...over,
  };
}

function render() {
  return renderHookWithClient(createTestQueryClient(), () =>
    useSettingsAccountScreenModel(),
  );
}

function toasts() {
  const { current, queue } = useToastUiStore.getState();
  return JSON.stringify([current, ...queue].filter((t) => t !== null));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockProfile.value = makeProfile();
  useAuthSessionStore.setState({ session: null, userId: "user-1" });
  useCurrentUserStore.setState({ profile: mockProfile.value });
  useToastUiStore.setState({ current: null, queue: [] });
  mockPutProfile.mockImplementation((payload: Record<string, string>) =>
    Promise.resolve(makeProfile({ username: payload.username })),
  );
});

describe("useSettingsAccountScreenModel: region rows", () => {
  it("starts from the saved country, currency and time zone, and nothing to save", () => {
    const { editorProps } = render().current;
    expect(editorProps.username).toBe("Ada");
    expect(editorProps.country).toBe("IN");
    expect(editorProps.currency).toBe("INR");
    expect(editorProps.timeZone).toBe("Asia/Kolkata");
    expect(editorProps.saveDisabled).toBe(true);
  });

  it("an older account with no stored region falls back to what the device says", () => {
    mockProfile.value = makeProfile({ country: null, locale: null, timezone: null });
    const { editorProps } = render().current;
    expect(editorProps.country).toBe("IN");
    expect(editorProps.timeZone).toBe("Asia/Kolkata");
  });

  it("changing a row enables Update; Clear puts the saved values back", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.editorProps.onTimeZoneChange("Asia/Tokyo");
    });
    expect(hook.current.editorProps.timeZone).toBe("Asia/Tokyo");
    expect(hook.current.editorProps.saveDisabled).toBe(false);
    await hook.act(async () => {
      hook.current.editorProps.onClear();
    });
    expect(hook.current.editorProps.timeZone).toBe("Asia/Kolkata");
    expect(hook.current.editorProps.saveDisabled).toBe(true);
  });

  it("has no way to change the currency, and shows the stored one", () => {
    mockProfile.value = makeProfile({ currency: "GBP" });
    useCurrentUserStore.setState({ profile: mockProfile.value });
    const { editorProps } = render().current;
    expect("onCurrencyChange" in editorProps).toBe(false);
    expect(editorProps.currency).toBe("GBP");
  });

  it("shows INR for an account whose profile holds no currency, not the device's guess", () => {
    mockProfile.value = makeProfile({ currency: null });
    useCurrentUserStore.setState({ profile: mockProfile.value });
    expect(render().current.editorProps.currency).toBe("INR");
  });

  it("changing the country here does not change a stored currency", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.editorProps.onCountryChange("GB");
    });
    expect(hook.current.editorProps.country).toBe("GB");
    expect(hook.current.editorProps.currency).toBe("INR");
  });

  it("saves the chosen country and time zone through the profile call, and never sends a currency", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.editorProps.onCountryChange("JP");
      hook.current.editorProps.onTimeZoneChange("Asia/Tokyo");
    });
    await hook.act(async () => {
      hook.current.editorProps.onSave();
    });
    expect(mockPutProfile).toHaveBeenCalledTimes(1);
    expect(mockPutProfile).toHaveBeenCalledWith({
      username: "Ada",
      avatar_url: "https://api.example.com/media/avatars/user-1/a.png",
      country: "JP",
      timezone: "Asia/Tokyo",
    });
    expect((mockPutProfile.mock.calls[0]?.[0] as Record<string, unknown>).currency).toBeUndefined();
    expect(toasts()).toContain("Profile updated");
    // The currency, and so the money formatter, stays what Setup chose.
    expect(useCurrentUserStore.getState().profile?.currency).toBe("INR");
  });

  it("sends only the region parts the user changed", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.editorProps.onTimeZoneChange("Asia/Tokyo");
    });
    await hook.act(async () => {
      hook.current.editorProps.onSave();
    });
    const sent = mockPutProfile.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(sent).toMatchObject({ username: "Ada", timezone: "Asia/Tokyo" });
    expect(sent.currency).toBeUndefined();
    expect(sent.country).toBeUndefined();
    expect(sent.locale).toBeUndefined();
  });

  it("a name-only save never writes the device's region back, even for an account that stored none", async () => {
    mockProfile.value = makeProfile({ country: null, locale: null, timezone: null, currency: null });
    useCurrentUserStore.setState({ profile: mockProfile.value });
    const hook = render();
    await hook.act(async () => {
      hook.current.editorProps.onUsernameChange("Ada L");
    });
    await hook.act(async () => {
      hook.current.editorProps.onSave();
    });
    const sent = mockPutProfile.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(sent).toMatchObject({ username: "Ada L" });
    expect(sent.currency).toBeUndefined();
    expect(sent.country).toBeUndefined();
    expect(sent.locale).toBeUndefined();
    expect(sent.timezone).toBeUndefined();
  });

  it("remembers a time zone other than the device's as the user's own pick", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.editorProps.onTimeZoneChange("Asia/Tokyo");
    });
    await hook.act(async () => {
      hook.current.editorProps.onSave();
    });
    expect(isTimezoneChosenManually("user-1")).toBe(true);
  });

  it("a save that fails says so and keeps the edits", async () => {
    mockPutProfile.mockRejectedValue(new Error("down"));
    const hook = render();
    await hook.act(async () => {
      hook.current.editorProps.onCountryChange("GB");
    });
    await hook.act(async () => {
      hook.current.editorProps.onSave();
    });
    expect(toasts()).toContain("Could not update profile");
    expect(hook.current.editorProps.country).toBe("GB");
  });
});

describe("useSettingsAccountScreenModel: name", () => {
  it("accepts any script and spaces", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.editorProps.onUsernameChange("José Álvarez");
    });
    expect(hook.current.editorProps.nameError).toBeNull();
    expect(hook.current.editorProps.saveDisabled).toBe(false);
    await hook.act(async () => {
      hook.current.editorProps.onSave();
    });
    expect(mockPutProfile).toHaveBeenCalledWith(
      expect.objectContaining({ username: "José Álvarez" }),
    );
  });

  it("an empty or over-long name shows 'Enter a name' and cannot be saved", async () => {
    const hook = render();
    await hook.act(async () => {
      hook.current.editorProps.onUsernameChange("   ");
    });
    expect(hook.current.editorProps.nameError).toBe("Enter a name");
    expect(hook.current.editorProps.saveDisabled).toBe(true);
    await hook.act(async () => {
      hook.current.editorProps.onUsernameChange("x".repeat(41));
    });
    expect(hook.current.editorProps.nameError).toBe("Enter a name");
    await hook.act(async () => {
      hook.current.editorProps.onSave();
    });
    expect(mockPutProfile).not.toHaveBeenCalled();
  });
});
