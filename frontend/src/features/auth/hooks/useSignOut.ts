import { GoogleSignin } from "@react-native-google-signin/google-signin";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";

import { readExpoPushTokenForSignOut } from "@/features/settings/utils/syncExpoPushToken";
import { clearSession, getSession, signOutRemote } from "@/lib/auth/session";
import { cancelDailyExpenseReminderSchedule } from "@/lib/notifications/dailyExpenseReminderSchedule";
import { reportError } from "@/lib/reportError";
import { wipeUserData } from "@/lib/userDataWipe";

/** The server call must not keep the user waiting on a bad connection. */
const REMOTE_SIGN_OUT_TIMEOUT_MS = 4_000;
/** Reading the push token can hit the network too; without it the server still drops the session. */
const PUSH_TOKEN_READ_TIMEOUT_MS = 1_500;

export function useSignOut() {
  const [loading, setLoading] = useState(false);
  const inFlightRef = useRef(false);
  const queryClient = useQueryClient();

  const signOut = useCallback(async () => {
    if (inFlightRef.current) {
      return;
    }
    inFlightRef.current = true;
    setLoading(true);
    try {
      // Revoke on the server FIRST, while the refresh token is still in hand: the refresh token
      // alone authorises it, and the same call forgets this device's push token, so the device
      // stops receiving the previous user's pushes. A failure (offline, a timeout) is reported
      // but never stops the local sign-out below.
      const session = getSession();
      if (session) {
        try {
          const expoPushToken = await readExpoPushTokenForSignOut(
            PUSH_TOKEN_READ_TIMEOUT_MS,
          );
          await signOutRemote({
            session,
            expoPushToken,
            timeoutMs: REMOTE_SIGN_OUT_TIMEOUT_MS,
          });
        } catch (error) {
          reportError(error, "useSignOut remote sign-out failed");
        }
      }

      clearSession();
      wipeUserData(queryClient);

      void cancelDailyExpenseReminderSchedule().catch((error) => {
        reportError(error, "useSignOut cancel daily expense reminder");
      });

      void GoogleSignin.signOut().catch(() => {
        // No Google session on this device: safe to ignore.
      });
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [queryClient]);

  return { signOut, loading };
}
