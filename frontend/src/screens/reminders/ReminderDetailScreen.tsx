import { useNavigation } from "@react-navigation/native";
import { useLayoutEffect } from "react";

import { EmptyState, emptyStateCopy } from "@/components/shared";
import {
  ReminderActionDialogs,
  ReminderDetailContent,
  ReminderDetailSkeleton,
  ReminderEditHeaderButton,
} from "@/features/reminders/components";

import { useReminderDetailScreenModel } from "./useReminderDetailScreenModel";

/** One reminder: who, how much, when, and what to do about it (opened from Budgets, Home and notifications). */
export default function ReminderDetailScreen() {
  const model = useReminderDetailScreenModel();
  const navigation = useNavigation();
  const { reminder, onEdit } = model;
  const canEdit = reminder !== null;

  // The pencil of the top bar needs the reminder, which the route only knows by id.
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: canEdit ? () => <ReminderEditHeaderButton onPress={onEdit} /> : undefined,
    });
  }, [canEdit, navigation, onEdit]);

  let body;
  if (reminder) {
    body = (
      <ReminderDetailContent
        reminder={reminder}
        today={model.today}
        busy={model.busy}
        match={model.match}
        onHideMatch={model.hideMatch}
        onMarkDone={model.onMarkDone}
        onPartPayment={model.onPartPayment}
        onNudge={model.onNudge}
        onPayNow={model.onPayNow}
        onSkip={model.onSkip}
        onReopen={model.onReopen}
        onDeletePress={model.onDeletePress}
      />
    );
  } else if (model.isLoading) {
    body = <ReminderDetailSkeleton />;
  } else if (model.isError) {
    body = (
      <EmptyState
        layout="card"
        headline={emptyStateCopy.remindersError.headline}
        subtext={emptyStateCopy.remindersError.subtext}
        actionLabel="Try again"
        onAction={model.onRetry}
      />
    );
  } else {
    body = (
      <EmptyState
        layout="card"
        headline="Reminder not found"
        subtext="It may have been deleted. Nothing is left to do here."
        actionLabel="Go back"
        onAction={model.onBack}
      />
    );
  }

  return (
    <>
      {body}
      <ReminderActionDialogs {...model} />
    </>
  );
}
