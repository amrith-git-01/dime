import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useReminderActions } from "@/features/reminders/hooks/useReminderActions";
import { useRemindersQuery } from "@/features/reminders/hooks/useRemindersQuery";
import type { Reminder } from "@/features/reminders/types";
import {
  groupOpenReminders,
  sortDoneReminders,
} from "@/features/reminders/utils/reminderGroups";
import { useCurrentDay } from "@/hooks/useCurrentDay";
import { triggerHaptic } from "@/lib/haptics/nativeHaptics";
import type { MainStackParamList } from "@/navigation/types";

type RemindersNavigation = NativeStackNavigationProp<MainStackParamList, "Reminders">;

/** How long a reminder a notification or Home pointed at stays tinted. */
export const HIGHLIGHT_MS = 3000;

/**
 * The Reminders list: open reminders in sections, finished ones on demand, and every action of a row
 * (mark paid, skip, pay now, nudge, edit, delete, reopen; the actions live in `useReminderActions`).
 */
export function useRemindersScreenModel() {
  const navigation = useNavigation<RemindersNavigation>();
  const route = useRoute<RouteProp<MainStackParamList, "Reminders">>();
  const today = useCurrentDay();

  const openQuery = useRemindersQuery("open");
  const [doneExpanded, setDoneExpanded] = useState(false);
  const doneQuery = useRemindersQuery("done", { enabled: doneExpanded });

  const sections = useMemo(
    () => groupOpenReminders(openQuery.data ?? [], today),
    [openQuery.data, today],
  );
  const doneItems = useMemo(
    () => sortDoneReminders(doneQuery.data ?? []),
    [doneQuery.data],
  );
  const openCount = sections.reduce((sum, section) => sum + section.items.length, 0);

  // A tap on a notification or on Home's Upcoming card points at one reminder.
  const highlightParam = route.params?.highlightId;
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  useEffect(() => {
    if (!highlightParam) {
      return;
    }
    setHighlightedId(highlightParam);
    const timer = setTimeout(() => setHighlightedId(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlightParam]);

  const onOpenSettings = useCallback(() => {
    navigation.navigate("ReminderSettings");
  }, [navigation]);
  const actions = useReminderActions({ today, onOpenSettings });

  const onAdd = useCallback(() => {
    navigation.navigate("ReminderEditor", {});
  }, [navigation]);

  const onEdit = useCallback(
    (reminder: Reminder) => {
      navigation.navigate("ReminderEditor", { reminder });
    },
    [navigation],
  );

  const toggleDone = useCallback(() => {
    void triggerHaptic();
    setDoneExpanded((expanded) => !expanded);
  }, []);

  const { refetch: refetchOpen } = openQuery;
  const { refetch: refetchDone } = doneQuery;

  return {
    today,
    sections,
    openCount,
    doneItems,
    doneExpanded,
    doneLoading: doneExpanded && doneQuery.isPending,
    doneError: doneExpanded && doneQuery.isError && doneQuery.data === undefined,
    isLoading: openQuery.isPending,
    isError: openQuery.isError && openQuery.data === undefined,
    highlightedId,
    onRetry: () => void refetchOpen(),
    onRetryDone: () => void refetchDone(),
    toggleDone,
    onAdd,
    onOpenSettings,
    onEdit,
    ...actions,
  };
}
