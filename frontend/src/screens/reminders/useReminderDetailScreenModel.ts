import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useMemo, useState } from "react";

import { useReminderActions } from "@/features/reminders/hooks/useReminderActions";
import { useRemindersQuery } from "@/features/reminders/hooks/useRemindersQuery";
import type { Reminder } from "@/features/reminders/types";
import { useCurrentDay } from "@/hooks/useCurrentDay";
import type { MainStackParamList } from "@/navigation/types";

type ReminderDetailNavigation = NativeStackNavigationProp<MainStackParamList, "ReminderDetail">;

/**
 * One reminder: found in the open list (what Budgets and Home already hold), else in the done list,
 * plus every action of it (the same `useReminderActions` as the list). "Not this one" hides the
 * "Looks paid" suggestion for as long as the screen is open; nothing is sent to the server. While an action
 * runs or the lists refetch, the last reminder seen stays on screen (an action moves it between lists), so the
 * screen never flashes a skeleton or "not found" in between.
 */
export function useReminderDetailScreenModel() {
  const navigation = useNavigation<ReminderDetailNavigation>();
  const { reminderId } = useRoute<RouteProp<MainStackParamList, "ReminderDetail">>().params;
  const today = useCurrentDay();

  const openQuery = useRemindersQuery("open");
  const inOpen = useMemo(
    () => openQuery.data?.find((item) => item.id === reminderId) ?? null,
    [openQuery.data, reminderId],
  );
  // A closed reminder is not on the open list: look on the done list once the open one has answered.
  const searchDone = inOpen === null && openQuery.data !== undefined;
  const doneQuery = useRemindersQuery("done", { enabled: searchDone });
  const found = useMemo(
    () => inOpen ?? doneQuery.data?.find((item) => item.id === reminderId) ?? null,
    [doneQuery.data, inOpen, reminderId],
  );
  // The last reminder this screen found (kept in state, updated while rendering, the pattern React documents for derived state).
  const [lastKnown, setLastKnown] = useState<Reminder | null>(found);
  if (found !== null && found !== lastKnown) {
    setLastKnown(found);
  }

  // Right after an action the reminder moves between lists: wait for the lists to settle before calling it missing.
  const settling =
    found === null &&
    (openQuery.isPending ||
      openQuery.isFetching ||
      (searchDone && (doneQuery.isPending || doneQuery.isFetching)));
  const failed =
    found === null &&
    !settling &&
    ((openQuery.isError && openQuery.data === undefined) ||
      (doneQuery.isError && doneQuery.data === undefined));

  const onOpenSettings = useCallback(() => {
    navigation.navigate("ReminderSettings");
  }, [navigation]);
  const onDeleted = useCallback(() => navigation.goBack(), [navigation]);
  const actions = useReminderActions({ today, onOpenSettings, onDeleted });

  // Hold on to the last known reminder while an action on it runs or the lists settle; show "missing" only once they have.
  const reminder =
    found ?? (lastKnown !== null && lastKnown.id === reminderId && (settling || actions.busyId === reminderId) ? lastKnown : null);

  const [hiddenMatchId, setHiddenMatchId] = useState<string | null>(null);
  const match =
    reminder?.status === "open" &&
    reminder.suggested_match &&
    reminder.suggested_match.transaction_id !== hiddenMatchId
      ? reminder.suggested_match
      : null;
  const hideMatch = useCallback(() => {
    if (reminder?.suggested_match) {
      setHiddenMatchId(reminder.suggested_match.transaction_id);
    }
  }, [reminder?.suggested_match]);

  const onEdit = useCallback(() => {
    if (reminder) {
      navigation.navigate("ReminderEditor", { reminder });
    }
  }, [navigation, reminder]);
  const onBack = useCallback(() => navigation.goBack(), [navigation]);
  const { refetch: refetchOpen } = openQuery;
  const { refetch: refetchDone } = doneQuery;
  const onRetry = useCallback(() => {
    void refetchOpen();
    if (searchDone) {
      void refetchDone();
    }
  }, [refetchDone, refetchOpen, searchDone]);

  return {
    today,
    reminder,
    isLoading: reminder === null && settling,
    isError: failed,
    notFound: reminder === null && !settling && !failed,
    match,
    hideMatch,
    busy: reminder !== null && actions.busyId === reminder.id,
    onEdit,
    onBack,
    onRetry,
    ...actions,
  };
}
