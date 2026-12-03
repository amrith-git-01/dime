import { format, parseISO } from "date-fns";

import { formatOccurrenceDate } from "@/features/recurring/utils/recurringDisplay";
import { formatInrAmount } from "@/utils/currency";

import type { Reminder, ReminderSuggestedMatch } from "../types";
import {
  daysUntilDue,
  dueTone,
  formatDueIn,
  type DueTone,
} from "./reminderDates";
import { hasPartPayment, paidPaise, remainingPaise } from "./partPayment";

export type DetailStatus = { text: string; tone: DueTone | "closed" };

/** The hero's status line: "Due in 2 days", "Due today", "Overdue by 3 days", or "Received on 28 Nov" once closed. */
export function detailStatus(reminder: Reminder, today: Date): DetailStatus {
  if (reminder.status !== "open") {
    if (reminder.status === "dismissed") {
      return { text: "Dismissed", tone: "closed" };
    }
    const verb = reminder.direction === "receive" ? "Received" : "Paid";
    const when = reminder.completed_at ? parseISO(reminder.completed_at) : null;
    return {
      text: when && !Number.isNaN(when.getTime()) ? `${verb} on ${format(when, "d MMM")}` : verb,
      tone: "closed",
    };
  }
  const days = daysUntilDue(reminder.due_date, today);
  if (days === null) {
    return { text: "", tone: "later" };
  }
  if (days < 0) {
    return { text: `Overdue by ${-days} ${days === -1 ? "day" : "days"}`, tone: "overdue" };
  }
  return { text: formatDueIn(days, reminder.due_date, today), tone: dueTone(days) };
}

export type DetailProgress = {
  /** 0 to 1: how much of the amount is covered. */
  fraction: number;
  /** "₹270 of ₹700 received · ₹430 left". */
  label: string;
};

/** The progress bar of a part-paid, still open reminder; null when nothing was paid yet (or it has no amount). */
export function detailProgress(reminder: Reminder): DetailProgress | null {
  if (reminder.amount === null || !hasPartPayment(reminder)) {
    return null;
  }
  const paid = paidPaise(reminder);
  const left = remainingPaise(reminder) ?? 0;
  const total = paid + left;
  if (total <= 0) {
    return null;
  }
  const verb = reminder.direction === "receive" ? "received" : "paid";
  return {
    fraction: paid / total,
    label: `${formatInrAmount(paid / 100)} of ${formatInrAmount(total / 100)} ${verb} · ${formatInrAmount(left / 100)} left`,
  };
}

/** "₹270 from Ahalya on 28 Nov": the transaction the "Looks paid" card points at. */
export function suggestionLine(
  reminder: Pick<Reminder, "direction">,
  match: ReminderSuggestedMatch,
  today: Date,
): string {
  const who = match.display_name
    ? ` ${reminder.direction === "receive" ? "from" : "to"} ${match.display_name}`
    : "";
  const when = match.date ? ` on ${formatOccurrenceDate(match.date, today)}` : "";
  return `${formatInrAmount(match.amount)}${who}${when}`;
}
