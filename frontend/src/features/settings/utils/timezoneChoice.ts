import { setTimezoneChosenManually } from "@/lib/profile/timezoneChoiceMmkv";
import { canonicalTimeZone } from "@/lib/region";
import { getDeviceIanaTimezone } from "@/utils/deviceTimezone";

/**
 * Remembers whether the time zone the user just saved was their own pick: a zone other than the
 * device's is one (the launch sync then leaves it alone), the device's own zone clears it (the
 * zone follows the device again, as it does for an account that never chose).
 */
export function recordTimezoneChoice(userId: string, chosenTimeZone: string): void {
  const chosen = canonicalTimeZone(chosenTimeZone) || chosenTimeZone;
  setTimezoneChosenManually(userId, chosen !== canonicalTimeZone(getDeviceIanaTimezone()));
}
