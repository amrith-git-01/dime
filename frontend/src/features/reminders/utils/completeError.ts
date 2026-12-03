import { isAxiosError } from "axios";

const ALREADY_SETTLED = "That payment already settled another reminder.";

/**
 * What a failed "complete" says. A 409 is the server explaining itself: that transaction already settled another reminder, or
 * (money received) its money is already used to pay back a spend. Its own sentence is shown as is; anything else gets `fallback`.
 */
export function completeErrorMessage(error: unknown, fallback: string): string {
  if (!isAxiosError(error) || error.response?.status !== 409) {
    return fallback;
  }
  const detail = (error.response.data as { detail?: unknown } | undefined)
    ?.detail;
  return typeof detail === "string" && detail.length > 0
    ? detail
    : ALREADY_SETTLED;
}
