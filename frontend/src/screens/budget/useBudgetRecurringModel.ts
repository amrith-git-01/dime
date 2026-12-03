import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { CompositeNavigationProp } from "@react-navigation/native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useMemo, useState } from "react";

import type { RemindersCardData } from "@/features/reminders/components";
import { useRemindersQuery } from "@/features/reminders/hooks/useRemindersQuery";
import type { Reminder } from "@/features/reminders/types";
import {
  groupOpenReminders,
  sortDoneReminders,
} from "@/features/reminders/utils/reminderGroups";
import type { RecurringKindData } from "@/features/recurring/components";
import { useRecurringQuery } from "@/features/recurring/hooks/useRecurringQuery";
import type { RecurringItem, RecurringKind } from "@/features/recurring/types";
import { useCurrentDay } from "@/hooks/useCurrentDay";
import { triggerHaptic } from "@/lib/haptics/nativeHaptics";
import { emitTourEvent, tourEventNames } from "@/lib/tour/tourEvents";
import type { MainStackParamList, MainTabParamList } from "@/navigation/types";

type BudgetsNavigation = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, "Budgets">,
  NativeStackNavigationProp<MainStackParamList>
>;

const NO_ITEMS: RecurringItem[] = [];

const NO_REMINDERS: Reminder[] = [];

/**
 * Recurring section of the Budgets tab: the two lists, the add / edit page (the pencil on a row)
 * and an item's transaction history (tapping the row); and the Reminders card (a row opens that
 * reminder's detail screen).
 */
export function useBudgetRecurringModel() {
  const navigation = useNavigation<BudgetsNavigation>();
  const today = useCurrentDay();
  const incomeQuery = useRecurringQuery("income");
  const subscriptionQuery = useRecurringQuery("subscription");

  const income = useMemo<RecurringKindData>(
    () => ({
      items: incomeQuery.data?.items ?? NO_ITEMS,
      monthlyTotal: incomeQuery.data?.summary.monthly_income_total,
      isLoading: incomeQuery.isPending,
      isError: incomeQuery.isError && incomeQuery.data === undefined,
      onRetry: () => void incomeQuery.refetch(),
    }),
    [incomeQuery],
  );
  const subscriptions = useMemo<RecurringKindData>(
    () => ({
      items: subscriptionQuery.data?.items ?? NO_ITEMS,
      monthlyTotal: subscriptionQuery.data?.summary.monthly_subscriptions_total,
      isLoading: subscriptionQuery.isPending,
      isError:
        subscriptionQuery.isError && subscriptionQuery.data === undefined,
      onRetry: () => void subscriptionQuery.refetch(),
    }),
    [subscriptionQuery],
  );

  const openQuery = useRemindersQuery("open");
  const doneQuery = useRemindersQuery("done");
  const [doneExpanded, setDoneExpanded] = useState(false);
  const openReminders = openQuery.data ?? NO_REMINDERS;
  const doneReminders = doneQuery.data ?? NO_REMINDERS;
  // Soonest due first across the sections (overdue ones lead).
  const open = useMemo(
    () => groupOpenReminders(openReminders, today).flatMap((section) => section.items),
    [openReminders, today],
  );
  const done = useMemo(() => sortDoneReminders(doneReminders), [doneReminders]);
  const reminders = useMemo<RemindersCardData>(
    () => ({
      open,
      done,
      isLoading: openQuery.isPending,
      isError: openQuery.isError && openQuery.data === undefined,
      onRetry: () => void openQuery.refetch(),
      doneExpanded,
      onToggleDone: () => {
        void triggerHaptic();
        setDoneExpanded((expanded) => !expanded);
      },
    }),
    [open, done, openQuery, doneExpanded],
  );

  const onAdd = useCallback(
    (kind: RecurringKind) => navigation.navigate("RecurringEditor", { kind }),
    [navigation],
  );
  const onItemPress = useCallback(
    (item: RecurringItem) => {
      navigation.navigate("TransactionsList", {
        filter: "recurring",
        recurringItemId: item.id,
        recurringDisplayName: item.name,
        kind: item.kind,
      });
    },
    [navigation],
  );
  const onItemEdit = useCallback(
    (item: RecurringItem) => {
      navigation.navigate("RecurringEditor", { kind: item.kind, item });
      emitTourEvent(tourEventNames.recurringOpened);
    },
    [navigation],
  );

  const onAddReminder = useCallback(
    () => navigation.navigate("ReminderEditor", {}),
    [navigation],
  );
  const onReminderPress = useCallback(
    (reminder: Reminder) =>
      navigation.navigate("ReminderDetail", { reminderId: reminder.id }),
    [navigation],
  );

  return {
    today,
    income,
    subscriptions,
    onAdd,
    onItemPress,
    onItemEdit,
    reminders,
    onAddReminder,
    onReminderPress,
  };
}
