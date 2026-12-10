import { useSessionUserId } from "@/hooks/useSessionUserId";
import { isAwaitingFirstData } from "@/lib/isAwaitingFirstData";
import { getChecklistPersisted } from "@/lib/onboarding/checklistStorage";

import { useOnboardingProgressQuery } from "./useOnboardingProgressQuery";

/**
 * True while the "Get started" card cannot yet say whether it shows (its progress is still on the
 * way). A checklist the user hid or finished never shows again, so it is never awaited. Shares the
 * progress query with the card, so it costs no extra request.
 */
export function useChecklistAwaiting(): boolean {
  const { userId } = useSessionUserId();
  const progress = useOnboardingProgressQuery();
  if (userId) {
    const persisted = getChecklistPersisted(userId);
    if (persisted.hidden || persisted.retired) {
      return false;
    }
  }
  return isAwaitingFirstData(progress);
}
