import { AxiosError } from "axios";

import { getStoredGoal } from "@/lib/onboarding/goalStorage";
import { useAuthSessionStore } from "@/stores/authSessionStore";
import { useCurrentUserStore } from "@/stores/currentUserStore";
import { useToastUiStore } from "@/stores/toastUiStore";
import { renderHookWithClient } from "@/test-utils/renderHookWithClient";
import { createTestQueryClient } from "@/test-utils/testQueryClient";

import { useProfileSetupScreenModel } from "../useProfileSetupScreenModel";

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

const mockUpload = jest.fn();
jest.mock("@/features/profile/api/avatarApi", () => ({
  uploadProfileAvatarFromUrl: (url: string) => mockUpload(url),
}));
const mockPutProfile = jest.fn();
jest.mock("@/features/profile/api/meApi", () => ({
  putProfile: (payload: unknown) => mockPutProfile(payload),
}));
const mockUpsertBudget = jest.fn();
jest.mock("@/features/budgets/api/budgetsApi", () => ({
  upsertBudget: (args: unknown) => mockUpsertBudget(args),
}));
const mockConfirmSignOut = jest.fn();
let mockSignOutLoading = false;
jest.mock("@/features/auth/hooks/useConfirmSignOut", () => ({
  useConfirmSignOut: () => ({
    confirmSignOut: mockConfirmSignOut,
    signOutLoading: mockSignOutLoading,
    signOutConfirmModalProps: {},
  }),
}));

type BackHandlerFn = () => boolean;
let backHandler: BackHandlerFn | null = null;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { BackHandler } = require("react-native") as {
  BackHandler: { addEventListener: jest.Mock };
};

const PROFILE = {
  id: "user-1",
  email: "a@example.com",
  username: "ada_l",
  avatar_url: "https://api.example.com/media/avatars/user-1/a.png",
  currency: "INR",
};

function badRequest(status: number, detail: unknown) {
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

async function fillAndGoToGoal(hook: ReturnType<typeof render>) {
  await hook.act(async () => {
    hook.current.onUsernameChange("ada_l");
  });
  await hook.act(async () => {
    hook.current.onProfileContinue();
  });
}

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
  useToastUiStore.setState({ current: null, queue: [] });
  mockUpload.mockResolvedValue({ avatar_url: PROFILE.avatar_url });
  mockPutProfile.mockResolvedValue(PROFILE);
  mockUpsertBudget.mockResolvedValue({});
});

describe("useProfileSetupScreenModel", () => {
  it("uploads the avatar, saves the profile and stores the goal, in that order", async () => {
    const hook = render();
    await fillAndGoToGoal(hook);
    await hook.act(async () => {
      hook.current.onGoalChange("track");
    });
    await hook.act(async () => {
      hook.current.onGoalContinue();
    });
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockPutProfile).toHaveBeenCalledWith({
      username: "ada_l",
      currency: "INR",
      avatar_url: PROFILE.avatar_url,
    });
    expect(getStoredGoal("user-1")).toEqual({ goal: "track" });
    expect(useCurrentUserStore.getState().profile).toEqual(PROFILE);
  });

  it("saves a typed budget before the profile and survives a budget failure with a report and a toast", async () => {
    mockUpsertBudget.mockRejectedValue(new Error("budget down"));
    const hook = render();
    await fillAndGoToGoal(hook);
    await hook.act(async () => {
      hook.current.onGoalChange("budget");
    });
    await hook.act(async () => {
      hook.current.onBudgetTextChange("30000");
    });
    await hook.act(async () => {
      hook.current.onGoalContinue();
    });
    expect(mockUpsertBudget).toHaveBeenCalledWith({ monthlyAmount: 30000 });
    expect(mockPutProfile).toHaveBeenCalledTimes(1);
    // The amount stays stored so the budget screens can offer it again.
    expect(getStoredGoal("user-1")).toEqual({ goal: "budget", budgetAmount: 30000 });
    const toasts = [useToastUiStore.getState().current, ...useToastUiStore.getState().queue];
    expect(JSON.stringify(toasts)).toContain("couldn't save your budget");
  });

  it("a double tap on Continue runs one save", async () => {
    let finish!: () => void;
    mockPutProfile.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(PROFILE);
        }),
    );
    const hook = render();
    await fillAndGoToGoal(hook);
    await hook.act(async () => {
      hook.current.onGoalChange("track");
    });
    await hook.act(async () => {
      hook.current.onGoalContinue();
      hook.current.onGoalContinue();
      await Promise.resolve();
    });
    await hook.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockPutProfile).toHaveBeenCalledTimes(1);
    await hook.act(async () => {
      finish();
    });
  });

  it("does not upload the avatar again when a failed save is retried", async () => {
    mockPutProfile.mockRejectedValueOnce(new Error("Network Error"));
    const hook = render();
    await fillAndGoToGoal(hook);
    await hook.act(async () => {
      hook.current.onGoalChange("track");
    });
    await hook.act(async () => {
      hook.current.onGoalContinue();
    });
    expect(hook.current.fieldError).toBe("Network Error");
    expect(hook.current.step).toBe("goal");

    await hook.act(async () => {
      hook.current.onGoalContinue();
    });
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockPutProfile).toHaveBeenCalledTimes(2);
    expect(hook.current.fieldError).toBeNull();
  });

  it("uploads again for a different avatar pick", async () => {
    mockPutProfile.mockRejectedValueOnce(new Error("Network Error"));
    const hook = render();
    await fillAndGoToGoal(hook);
    await hook.act(async () => {
      hook.current.onGoalChange("track");
    });
    await hook.act(async () => {
      hook.current.onGoalContinue();
    });
    await hook.act(async () => {
      hook.current.onGoalBack();
    });
    await hook.act(async () => {
      hook.current.onRefreshRandom();
    });
    await hook.act(async () => {
      hook.current.onProfileContinue();
    });
    await hook.act(async () => {
      hook.current.onGoalContinue();
    });
    expect(mockUpload).toHaveBeenCalledTimes(2);
  });

  it("Skip after a failed Continue forgets the goal and the budget that attempt stored", async () => {
    mockPutProfile.mockRejectedValueOnce(new Error("Network Error"));
    const hook = render();
    await fillAndGoToGoal(hook);
    await hook.act(async () => {
      hook.current.onGoalChange("budget");
    });
    await hook.act(async () => {
      hook.current.onBudgetTextChange("5000");
    });
    await hook.act(async () => {
      hook.current.onGoalContinue();
    });
    expect(getStoredGoal("user-1")).not.toBeNull();

    await hook.act(async () => {
      hook.current.onGoalSkip();
    });
    expect(getStoredGoal("user-1")).toBeNull();
    expect(mockUpsertBudget).toHaveBeenCalledTimes(1);
    expect(mockPutProfile).toHaveBeenCalledTimes(2);
  });

  it("a refused username goes back to the username step with the message on the field", async () => {
    mockPutProfile.mockRejectedValueOnce(
      badRequest(422, [
        { type: "string_pattern_mismatch", loc: ["body", "username"], msg: "Username is not allowed" },
      ]),
    );
    const hook = render();
    await fillAndGoToGoal(hook);
    await hook.act(async () => {
      hook.current.onGoalChange("track");
    });
    await hook.act(async () => {
      hook.current.onGoalContinue();
    });
    expect(hook.current.step).toBe("profile");
    expect(hook.current.usernameError).toBe("Username is not allowed");
    expect(hook.current.fieldError).toBeNull();

    await hook.act(async () => {
      hook.current.onUsernameChange("ada_l2");
    });
    expect(hook.current.usernameError).toBeNull();
  });

  it("another kind of failure stays on the goal step", async () => {
    mockPutProfile.mockRejectedValueOnce(badRequest(500, "Server exploded"));
    const hook = render();
    await fillAndGoToGoal(hook);
    await hook.act(async () => {
      hook.current.onGoalChange("track");
    });
    await hook.act(async () => {
      hook.current.onGoalContinue();
    });
    expect(hook.current.step).toBe("goal");
    expect(hook.current.usernameError).toBeNull();
    expect(hook.current.fieldError).toBe("Server exploded");
  });

  it("Back from the goal step returns to the username step", async () => {
    const hook = render();
    await fillAndGoToGoal(hook);
    expect(hook.current.step).toBe("goal");
    await hook.act(async () => {
      hook.current.onGoalBack();
    });
    expect(hook.current.step).toBe("profile");
  });

  describe("hardware Back", () => {
    it("goes back a step, and asks about signing out on the first step", async () => {
      const hook = render();
      expect(backHandler?.()).toBe(true);
      expect(mockConfirmSignOut).toHaveBeenCalledTimes(1);

      await fillAndGoToGoal(hook);
      await hook.act(async () => {
        expect(backHandler?.()).toBe(true);
      });
      expect(hook.current.step).toBe("profile");
      expect(mockConfirmSignOut).toHaveBeenCalledTimes(1);
    });

    it("is ignored (but still consumed) while saving, so it cannot start a sign-out mid-save", async () => {
      let finish!: () => void;
      mockPutProfile.mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = () => resolve(PROFILE);
          }),
      );
      const hook = render();
      await fillAndGoToGoal(hook);
      await hook.act(async () => {
        hook.current.onGoalChange("track");
      });
      await hook.act(async () => {
        hook.current.onGoalContinue();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(hook.current.disabled).toBe(true);
      expect(backHandler?.()).toBe(true);
      expect(mockConfirmSignOut).not.toHaveBeenCalled();
      expect(hook.current.step).toBe("goal");
      await hook.act(async () => {
        finish();
      });
    });
  });

  it("does not write the saved profile back after the user signed out mid-save", async () => {
    let finish!: () => void;
    mockPutProfile.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(PROFILE);
        }),
    );
    const hook = render();
    await fillAndGoToGoal(hook);
    await hook.act(async () => {
      hook.current.onGoalChange("track");
    });
    await hook.act(async () => {
      hook.current.onGoalContinue();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    useAuthSessionStore.setState({ session: null, userId: undefined });
    await hook.act(async () => {
      finish();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(useCurrentUserStore.getState().profile).toBeNull();
  });

  it("disables the form while saving or signing out", async () => {
    mockSignOutLoading = true;
    const hook = render();
    expect(hook.current.disabled).toBe(true);
    expect(hook.current.continueDisabled).toBe(true);
  });
});
