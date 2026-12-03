import { QueryClient } from "@tanstack/react-query";
import { AppState } from "react-native";

import { insightsQueryKeys } from "@/features/analytics/queryKeys";
import { budgetQueryKeys, categoryBudgetsQueryKeys } from "@/features/budgets/queryKeys";
import { settingsQueryKeys } from "@/features/settings/queryKeys";
import { transactionsQueryKeys } from "@/features/transactions/queryKeys";
import { clockDayKey, setStoredTimezone } from "@/utils/clockZone";

import { subscribeDayChange } from "../dayChange";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));
jest.mock("@/stores/authSessionStore", () => ({
  useAuthSessionStore: { getState: () => ({ userId: "u1" }) },
}));

/** 23:30 on 2 Dec 2026 in Pago Pago (UTC-11). */
const START = new Date("2026-12-02T10:30:00Z");

let queryClient: QueryClient;
let invalidated: unknown[][];
let appStateHandler: (status: string) => void;
let unsubscribe: () => void;

beforeEach(() => {
  jest.useFakeTimers({ now: START });
  queryClient = new QueryClient();
  queryClient.setQueryData(settingsQueryKeys.user("u1"), { timezone: "Pacific/Pago_Pago" });
  invalidated = [];
  jest.spyOn(queryClient, "invalidateQueries").mockImplementation(((filters?: { queryKey?: unknown[] }) => {
    invalidated.push(filters?.queryKey ?? []);
    return Promise.resolve();
  }) as unknown as QueryClient["invalidateQueries"]);
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_event: string, handler: (status: string) => void) => {
    appStateHandler = handler;
    return { remove: jest.fn() };
  }) as unknown as typeof AppState.addEventListener);
  unsubscribe = subscribeDayChange(queryClient);
});

afterEach(() => {
  unsubscribe();
  setStoredTimezone(null);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const heads = () => invalidated.map((key) => key[0]);

describe("subscribeDayChange", () => {
  it("reads today in the stored timezone from the settings", () => {
    expect(clockDayKey(START)).toBe("2026-12-01");
  });

  it("refreshes lists, scheduled, home, insights and budgets when the next local midnight passes", () => {
    jest.advanceTimersByTime(20 * 60_000); // 23:50, same day
    expect(invalidated).toEqual([]);
    jest.advanceTimersByTime(11 * 60_000); // 00:01 on 2 Dec
    expect(heads()).toEqual(
      expect.arrayContaining([
        transactionsQueryKeys.all[0],
        insightsQueryKeys.all[0],
        budgetQueryKeys.all[0],
        categoryBudgetsQueryKeys.all[0],
      ]),
    );
    const count = invalidated.length;
    jest.advanceTimersByTime(60 * 60_000); // an hour later, same day: nothing more
    expect(invalidated).toHaveLength(count);
  });

  it("refreshes on return to the foreground when the day changed meanwhile, and not when it did not", () => {
    appStateHandler("active");
    expect(invalidated).toEqual([]);
    jest.setSystemTime(new Date("2026-12-03T10:30:00Z"));
    appStateHandler("active");
    expect(heads()).toContain(transactionsQueryKeys.all[0]);
  });

  it("refreshes when the stored timezone arrives and moves today", () => {
    queryClient.setQueryData(settingsQueryKeys.user("u1"), { timezone: "Pacific/Kiritimati" }); // 00:30 on 3 Dec there
    expect(heads()).toContain(transactionsQueryKeys.all[0]);
  });
});
