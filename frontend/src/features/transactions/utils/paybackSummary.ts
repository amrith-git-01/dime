import { formatInrAmount } from "@/utils/currency";
import { toPaise } from "@/utils/paise";

/**
 * Money received is one pool: the part linked to spends is not income, and neither is the part that settled a reminder
 * (money someone owed you coming back). What is left is income again, or, for a refund (`payback`), it lowers spend in its
 * own month. Nothing left: say so plainly instead of "₹0 counts". `reminder` is what settled a reminder ("0.00" when none).
 */
export function creditSummary(kind: string, linked: string, left: string, reminder = "0.00"): string {
  const parts: string[] = [];
  if (toPaise(linked) > 0) {
    parts.push(`${formatInrAmount(linked)} pays back spends`);
  }
  if (toPaise(reminder) > 0) {
    parts.push(`${formatInrAmount(reminder)} settled a reminder`);
  }
  const head = parts.join(" · ");
  if (toPaise(left) <= 0) {
    return `${head}, so it isn't income`;
  }
  return kind === "payback"
    ? `${head} · the other ${formatInrAmount(left)} lowers your spend`
    : `${head} · the other ${formatInrAmount(left)} counts as income`;
}
