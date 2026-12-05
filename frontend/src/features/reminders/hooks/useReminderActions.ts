import { useCallback, useState } from "react";
import { Alert } from "react-native";

import { useCurrentUserProfileQuery } from "@/features/profile/hooks/useCurrentUserProfileQuery";
import { useUserSettingsQuery } from "@/features/settings/hooks/useUserSettingsQuery";
import { useToast } from "@/features/toast/useToast";
import { useSessionUserId } from "@/hooks/useSessionUserId";
import { parseFastApiError } from "@/lib/api/parseFastApiError";
import { triggerConfirmHaptic, triggerHaptic } from "@/lib/haptics/nativeHaptics";
import { formatInrAmount } from "@/utils/currency";

import type { Reminder } from "../types";
import { completeErrorMessage } from "../utils/completeError";
import {
  partPaymentLine,
  remainingPaise,
  validatePartPayment,
} from "../utils/partPayment";
import { canPayNow, payNow, shareNudge } from "../utils/reminderActions";
import {
  useCompleteReminderMutation,
  useDeleteReminderMutation,
  useSkipReminderMutation,
  useUpdateReminderMutation,
} from "./useReminderMutations";

export type UseReminderActionsOptions = {
  /** Start of the current local day (the nudge wording depends on it). */
  today: Date;
  /** The nudge prompt's "Add UPI ID" button opens the reminder settings. */
  onOpenSettings: () => void;
  /** A delete was confirmed (the detail screen leaves itself at once; a failure puts the row back and says so). */
  onDeleted?: (reminder: Reminder) => void;
};

/**
 * Every action of a reminder, shared by the Reminders list and the reminder detail screen: mark paid
 * (with or without the matching transaction), part payment, skip, reopen, delete (asks first), pay now
 * and nudge. One action runs at a time; `busyId` is the reminder it runs on.
 */
export function useReminderActions({ today, onOpenSettings, onDeleted }: UseReminderActionsOptions) {
  const { showToast } = useToast();
  const { userId } = useSessionUserId();
  const settings = useUserSettingsQuery();
  const profile = useCurrentUserProfileQuery(userId);

  const { mutateAsync: completeAsync } = useCompleteReminderMutation();
  const { mutateAsync: skipAsync } = useSkipReminderMutation();
  const { mutateAsync: updateAsync } = useUpdateReminderMutation();
  const { mutateAsync: removeAsync } = useDeleteReminderMutation();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Reminder | null>(null);
  const [partPayment, setPartPayment] = useState<Reminder | null>(null);
  const [partPaymentText, setPartPaymentText] = useState("");
  const [partPaymentError, setPartPaymentError] = useState<string | null>(null);

  /** Runs one action: marks the reminder busy, reports a failure, always clears the busy mark. Resolves true when it worked. */
  const run = useCallback(
    async (reminder: Reminder, action: () => Promise<string>): Promise<boolean> => {
      setBusyId(reminder.id);
      try {
        const message = await action();
        void triggerConfirmHaptic();
        showToast({ variant: "success", message });
        return true;
      } catch (error) {
        // 409: that transaction already settled another reminder, or its money already pays back a spend (the server says which).
        showToast({ variant: "error", message: completeErrorMessage(error, parseFastApiError(error)) });
        return false;
      } finally {
        setBusyId(null);
      }
    },
    [showToast],
  );

  const onMarkDone = useCallback(
    (reminder: Reminder, transactionId?: string) =>
      run(reminder, async () => {
        const saved = await completeAsync({ reminder, transactionId });
        // A matched transaction can cover only part of what is due (or only its free part): say what is left.
        return (saved && partPaymentLine(saved)) ?? (reminder.direction === "receive" ? "Marked received" : "Marked paid");
      }),
    [completeAsync, run],
  );

  const onPartPayment = useCallback((reminder: Reminder) => {
    void triggerHaptic();
    setPartPaymentText("");
    setPartPaymentError(null);
    setPartPayment(reminder);
  }, []);
  const onPartPaymentCancel = useCallback(() => setPartPayment(null), []);
  const onPartPaymentTextChange = useCallback((text: string) => {
    setPartPaymentText(text);
    setPartPaymentError(null);
  }, []);
  const onPartPaymentConfirm = useCallback(async () => {
    const reminder = partPayment;
    if (!reminder) {
      return;
    }
    const checked = validatePartPayment(reminder, partPaymentText);
    if (!checked.ok) {
      setPartPaymentError(checked.error);
      return;
    }
    setPartPayment(null);
    await run(reminder, async () => {
      const saved = await completeAsync({ reminder, amount: checked.amount });
      // Paid in full closes a one-off; anything less keeps it open with what is left.
      return (saved && partPaymentLine(saved)) ?? (reminder.direction === "receive" ? "Marked received" : "Marked paid");
    });
  }, [completeAsync, partPayment, partPaymentText, run]);

  const onSkip = useCallback(
    (reminder: Reminder) =>
      run(reminder, async () => {
        await skipAsync(reminder.id);
        return "Moved to the next date";
      }),
    [run, skipAsync],
  );

  const onReopen = useCallback(
    (reminder: Reminder) =>
      run(reminder, async () => {
        await updateAsync({
          id: reminder.id,
          body: { status: "open" },
        });
        return "Reminder reopened";
      }),
    [run, updateAsync],
  );

  const onDeletePress = useCallback((reminder: Reminder) => {
    void triggerHaptic();
    setPendingDelete(reminder);
  }, []);
  const onDeleteCancel = useCallback(() => setPendingDelete(null), []);
  const onDeleteConfirm = useCallback(async () => {
    const reminder = pendingDelete;
    if (!reminder) {
      return;
    }
    // Leave first: the row is already off the list (optimistic), and a failure restores it and toasts.
    onDeleted?.(reminder);
    await run(reminder, async () => {
      await removeAsync(reminder.id);
      return "Reminder deleted";
    });
    setPendingDelete(null);
  }, [onDeleted, pendingDelete, removeAsync, run]);

  const onPayNow = useCallback(
    async (reminder: Reminder) => {
      if (!canPayNow(reminder)) {
        showToast({
          variant: "info",
          message: "Add their UPI ID and an amount to pay from here.",
        });
        return;
      }
      const result = await payNow(reminder);
      if (result !== "opened") {
        showToast({ variant: "error", message: "No UPI app found" });
      }
    },
    [showToast],
  );

  const settingsData = settings.data;
  const profileName = profile.data?.username ?? null;
  const sendNudge = useCallback(
    async (reminder: Reminder) => {
      const shared = await shareNudge(reminder, {
        level: settingsData?.reportRoastLevel ?? "spicy",
        myUpiId: settingsData?.upiId ?? null,
        myName: profileName,
        today,
      });
      if (!shared) {
        showToast({ variant: "error", message: "Couldn't open the share sheet." });
      }
    },
    [profileName, settingsData?.reportRoastLevel, settingsData?.upiId, showToast, today],
  );
  const onNudge = useCallback(
    async (reminder: Reminder) => {
      // No UPI ID means no QR code: ask instead of quietly sending a message that cannot be paid.
      if (reminder.amount !== null && !settingsData?.upiId) {
        Alert.alert(
          "Add your UPI ID",
          "Your nudge can carry a QR code they can scan to pay you, with the amount and a note. Dime needs your UPI ID (like name@bank) for that.",
          [
            { text: "Send without QR", onPress: () => void sendNudge(reminder) },
            {
              text: "Add UPI ID",
              isPreferred: true,
              onPress: onOpenSettings,
            },
          ],
        );
        return;
      }
      await sendNudge(reminder);
    },
    [onOpenSettings, sendNudge, settingsData?.upiId],
  );

  return {
    busyId,
    pendingDelete,
    deleting: busyId !== null && pendingDelete?.id === busyId,
    partPayment,
    partPaymentText,
    partPaymentError,
    partPaymentPrompt:
      partPayment && remainingPaise(partPayment) !== null
        ? `${formatInrAmount((remainingPaise(partPayment) ?? 0) / 100)} is still due. How much did you pay?`
        : "How much did you pay?",
    onPartPaymentCancel,
    onPartPaymentTextChange,
    onPartPaymentConfirm: () => void onPartPaymentConfirm(),
    onPartPayment,
    onMarkDone: (reminder: Reminder, transactionId?: string) =>
      void onMarkDone(reminder, transactionId),
    onSkip: (reminder: Reminder) => void onSkip(reminder),
    onReopen: (reminder: Reminder) => void onReopen(reminder),
    onPayNow: (reminder: Reminder) => void onPayNow(reminder),
    onNudge: (reminder: Reminder) => void onNudge(reminder),
    onDeletePress,
    onDeleteCancel,
    onDeleteConfirm: () => void onDeleteConfirm(),
  };
}
