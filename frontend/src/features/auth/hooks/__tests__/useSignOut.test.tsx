import { renderHookWithClient } from "@/test-utils/renderHookWithClient";
import { createTestQueryClient } from "@/test-utils/testQueryClient";

import { useSignOut } from "../useSignOut";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));

const order: string[] = [];
const SESSION = {
  access_token: "expired-access",
  refresh_token: "refresh-1",
  user: { id: "user-1", email: null },
};
let mockCurrent: typeof SESSION | null = SESSION;
const mockSignOutRemote = jest.fn();
const mockClearSession = jest.fn();
jest.mock("@/lib/auth/session", () => ({
  getSession: () => mockCurrent,
  signOutRemote: (options: unknown) => mockSignOutRemote(options),
  clearSession: () => mockClearSession(),
}));
const mockReadPushToken = jest.fn();
jest.mock("@/features/settings/utils/syncExpoPushToken", () => ({
  readExpoPushTokenForSignOut: (timeoutMs: number) => mockReadPushToken(timeoutMs),
}));
const mockWipe = jest.fn();
jest.mock("@/lib/userDataWipe", () => ({
  wipeUserData: () => mockWipe(),
}));
jest.mock("@/lib/notifications/dailyExpenseReminderSchedule", () => ({
  cancelDailyExpenseReminderSchedule: jest.fn(() => Promise.resolve()),
}));
jest.mock("@react-native-google-signin/google-signin", () => ({
  GoogleSignin: { signOut: jest.fn(() => Promise.resolve()) },
}));

function render() {
  return renderHookWithClient(createTestQueryClient(), () => useSignOut());
}

beforeEach(() => {
  jest.clearAllMocks();
  order.length = 0;
  mockCurrent = SESSION;
  mockReadPushToken.mockResolvedValue("ExponentPushToken[abc]");
  mockSignOutRemote.mockImplementation(() => {
    order.push("remote");
    return Promise.resolve();
  });
  mockClearSession.mockImplementation(() => {
    order.push("clear");
  });
  mockWipe.mockImplementation(() => {
    order.push("wipe");
  });
});

describe("useSignOut", () => {
  it("revokes on the server with the refresh token and push token BEFORE clearing the local session", async () => {
    const hook = render();
    await hook.act(async () => {
      await hook.current.signOut();
    });
    expect(mockSignOutRemote).toHaveBeenCalledWith({
      session: SESSION,
      expoPushToken: "ExponentPushToken[abc]",
      timeoutMs: 4000,
    });
    expect(order).toEqual(["remote", "clear", "wipe"]);
  });

  it("still signs out locally when the server call fails", async () => {
    mockSignOutRemote.mockRejectedValue(new Error("offline"));
    const hook = render();
    await hook.act(async () => {
      await hook.current.signOut();
    });
    expect(mockClearSession).toHaveBeenCalledTimes(1);
    expect(mockWipe).toHaveBeenCalledTimes(1);
    expect(hook.current.loading).toBe(false);
  });

  it("works without a push token", async () => {
    mockReadPushToken.mockResolvedValue(undefined);
    const hook = render();
    await hook.act(async () => {
      await hook.current.signOut();
    });
    expect(mockSignOutRemote).toHaveBeenCalledWith(
      expect.objectContaining({ expoPushToken: undefined }),
    );
  });

  it("skips the server call when there is no session but still cleans up", async () => {
    mockCurrent = null;
    const hook = render();
    await hook.act(async () => {
      await hook.current.signOut();
    });
    expect(mockSignOutRemote).not.toHaveBeenCalled();
    expect(mockClearSession).toHaveBeenCalledTimes(1);
  });

  it("a second call while one is running does nothing", async () => {
    let release!: () => void;
    mockSignOutRemote.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const hook = render();
    let first!: Promise<void>;
    await hook.act(async () => {
      first = hook.current.signOut();
      await Promise.resolve();
    });
    await hook.act(async () => {
      await hook.current.signOut();
    });
    expect(mockSignOutRemote).toHaveBeenCalledTimes(1);
    await hook.act(async () => {
      release();
      await first;
    });
    expect(mockClearSession).toHaveBeenCalledTimes(1);
  });
});
