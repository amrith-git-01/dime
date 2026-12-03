import { memo } from "react";

import { ConfirmModal } from "@/components/shared";
import { TextField } from "@/components/ui";

import type { Reminder } from "../types";

export type ReminderActionDialogsProps = {
  /** The reminder a delete is waiting on (null: no dialog). */
  pendingDelete: Reminder | null;
  deleting: boolean;
  onDeleteCancel: () => void;
  onDeleteConfirm: () => void;
  /** The reminder a part payment is being typed for (null: no dialog). */
  partPayment: Reminder | null;
  partPaymentPrompt: string;
  partPaymentText: string;
  partPaymentError: string | null;
  onPartPaymentCancel: () => void;
  onPartPaymentTextChange: (text: string) => void;
  onPartPaymentConfirm: () => void;
};

/** The two dialogs of a reminder's actions (confirm a delete, type a part payment), shared by the list and the detail screen. */
export const ReminderActionDialogs = memo(function ReminderActionDialogs(
  props: ReminderActionDialogsProps,
) {
  const target = props.pendingDelete;
  const part = props.partPayment;

  return (
    <>
      <ConfirmModal
        visible={target != null}
        title="Delete this reminder?"
        message={
          target
            ? `"${target.title}" stops reminding you. Transactions you have added stay in your history.`
            : null
        }
        confirmLabel="Delete"
        confirmBusyLabel="Deleting"
        confirmTone="danger"
        confirmLoading={props.deleting}
        onCancel={props.onDeleteCancel}
        onConfirm={props.onDeleteConfirm}
      />
      <ConfirmModal
        visible={part != null}
        title="Part payment"
        message={part ? props.partPaymentPrompt : null}
        confirmLabel="Record"
        confirmBusyLabel="Recording"
        onCancel={props.onPartPaymentCancel}
        onConfirm={props.onPartPaymentConfirm}
      >
        <TextField
          label="Amount paid"
          value={props.partPaymentText}
          onChangeText={props.onPartPaymentTextChange}
          keyboardType="decimal-pad"
          placeholder="0.00"
          errorMessage={props.partPaymentError}
        />
      </ConfirmModal>
    </>
  );
});
