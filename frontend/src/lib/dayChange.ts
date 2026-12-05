import type { QueryClient } from "@tanstack/react-query";
import { AppState } from "react-native";

import { budgetQueryKeys, categoryBudgetsQueryKeys } from "@/features/budgets/queryKeys";
import { settingsQueryKeys } from "@/features/settings/queryKeys";
import type { UserSettings } from "@/features/settings/types";
import { invalidateTransactionDerivedQueries } from "@/features/transactions/cache/invalidateTransactionQueries";
import { useAuthSessionStore } from "@/stores/authSessionStore";
import { clockDayKey, msUntilClockMidnight, setStoredTimezone } from "@/utils/clockZone";

/**
 * The one place the app notices that the day changed while it was open. A scheduled transaction counts nowhere until its day, so
 * when the day turns, every list and total fetched before midnight is missing the rows that just matured (the server left them
 * out): transaction lists, scheduled, home, insights, budgets. It also keeps `clockZone` (the zone "today" is read in) on the
 * user's stored timezone, and re-checks the day whenever that changes. Checked on every return to the foreground and by a timer at
 * the next midnight in that zone. Returns an unsubscribe function.
 */
export function subscribeDayChange(queryClient: QueryClient): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const syncZone = () => {
    const userId = useAuthSessionStore.getState().userId;
    if (!userId) {
      setStoredTimezone(null);
      return;
    }
    // Settings not in the cache (not loaded yet, or evicted): keep the zone already known rather than fall back to the device's.
    const settings = queryClient.getQueryData<UserSettings>(settingsQueryKeys.user(userId));
    if (settings) {
      setStoredTimezone(settings.timezone);
    }
  };

  syncZone();
  let lastDay = clockDayKey();

  const check = () => {
    syncZone();
    const day = clockDayKey();
    if (day === lastDay) {
      return;
    }
    lastDay = day;
    invalidateTransactionDerivedQueries(queryClient);
    void queryClient.invalidateQueries({ queryKey: budgetQueryKeys.all });
    void queryClient.invalidateQueries({ queryKey: categoryBudgetsQueryKeys.all });
  };

  const scheduleNextMidnight = () => {
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      check();
      scheduleNextMidnight();
    }, msUntilClockMidnight() + 50);
  };

  scheduleNextMidnight();
  const appState = AppState.addEventListener("change", (status) => {
    if (status === "active") {
      check();
      scheduleNextMidnight();
    }
  });
  // The settings arrive (or the stored timezone changes) after launch: "today" may differ from the device's.
  const unsubscribeCache = queryClient.getQueryCache().subscribe((event) => {
    if (event.query.queryKey[0] === settingsQueryKeys.all[0]) {
      check();
    }
  });

  return () => {
    if (timer) {
      clearTimeout(timer);
    }
    appState.remove();
    unsubscribeCache();
  };
}
