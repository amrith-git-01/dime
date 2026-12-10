import {
  GoogleSignin,
  isCancelledResponse,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from "@react-native-google-signin/google-signin";
import { useCallback, useState } from "react";

import {
  AuthNetworkError,
  AuthRejectedError,
  GoogleTokenNotFreshError,
  signInWithGoogleIdToken,
  type SignInConsent,
} from "@/lib/auth/session";
import { getLegalLinks } from "@/lib/legal";
import { reportError } from "@/lib/reportError";
import { useCurrentUserStore } from "@/stores/currentUserStore";
import { useGoogleAuthGate } from "@/stores/googleAuthGate";
import { useSignInHintStore } from "@/stores/signInHintStore";

const GENERIC_ERROR = "Couldn't sign in with Google. Try again.";

/** The user backed out, or a sign-in is already running: neither is an error to show. */
function isSilentGoogleOutcome(error: unknown): boolean {
  return (
    isErrorWithCode(error) &&
    (error.code === statusCodes.SIGN_IN_CANCELLED ||
      error.code === statusCodes.IN_PROGRESS)
  );
}

/**
 * Plain-language copy for whatever went wrong. The Google SDK's own messages ("DEVELOPER_ERROR",
 * status codes) are never shown; our own auth errors already carry user-facing text.
 */
export function googleSignInErrorMessage(error: unknown): string {
  if (error instanceof AuthNetworkError || error instanceof AuthRejectedError) {
    return error.message;
  }
  if (
    isErrorWithCode(error) &&
    error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE
  ) {
    return "Google Play services isn't available or is out of date on this device.";
  }
  return GENERIC_ERROR;
}

/** What Google's account picker returned that the app uses. */
type GoogleAccount = {
  idToken: string;
  /** First name and photo, only to prefill setup (see `SignInHint`). */
  givenName: string | null;
  photoUrl: string | null;
};

const nonEmpty = (value: string | null | undefined): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

/** Google's account picker, then its ID token and profile; null when the user backed out. */
async function requestGoogleAccount(): Promise<GoogleAccount | null | "missing"> {
  const response = await GoogleSignin.signIn();
  if (isCancelledResponse(response) || !isSuccessResponse(response)) {
    return null;
  }
  const { idToken, user } = response.data;
  if (!idToken) {
    return "missing";
  }
  return {
    idToken,
    givenName: nonEmpty(user?.givenName),
    photoUrl: nonEmpty(user?.photo),
  };
}

/**
 * A fresh ID token for the account just picked, without showing the picker again. Google's sign-in
 * on Android keeps handing back the same cached ID token (valid for an hour) to every sign-in,
 * through signOut and revokeAccess alike; clearing that token from the device's token cache is
 * what makes Google issue a new one. On iOS the clear is a no-op and the silent sign-in usually
 * returns the same token, so there this falls through to the picker. Null when no fresh token
 * could be had silently.
 */
async function refreshGoogleAccount(stale: GoogleAccount): Promise<GoogleAccount | null> {
  await pendingClear;
  await GoogleSignin.clearCachedAccessToken(stale.idToken).catch(() => undefined);
  const response = await GoogleSignin.signInSilently().catch(() => null);
  if (response?.type !== "success") {
    return null;
  }
  const { idToken, user } = response.data;
  if (!idToken || idToken === stale.idToken) {
    return null;
  }
  return {
    idToken,
    givenName: nonEmpty(user?.givenName) ?? stale.givenName,
    photoUrl: nonEmpty(user?.photo) ?? stale.photoUrl,
  };
}

/**
 * Drop a token the server has accepted from Google's on-device cache, so the next sign-in (after a
 * sign-out, say) gets a new token instead of this spent one. Best effort, never awaited by callers.
 */
let pendingClear: Promise<unknown> = Promise.resolve();

function forgetSpentToken(idToken: string) {
  // Kept so a quick sign-out and sign-in waits for it: Android rejects a second clear while one runs.
  pendingClear = GoogleSignin.clearCachedAccessToken(idToken).catch(() => undefined);
}

async function exchange(account: GoogleAccount, consent: SignInConsent | undefined) {
  const result = await signInWithGoogleIdToken(account.idToken, consent);
  forgetSpentToken(account.idToken);
  return { account, result };
}

/**
 * Trade the token for a Dime session. The server takes each Google token once and only while it is
 * fresh (replay protection), and Google can hand back a cached token from an earlier sign-in, so
 * when the server says the token is used or stale we clear it from the device's cache and ask
 * Google for a new one once: silently when possible, else through the picker. Returns null when
 * the user backs out of that second picker.
 */
async function exchangeWithOneFreshRetry(
  account: GoogleAccount,
  consent: SignInConsent | undefined,
) {
  try {
    return await exchange(account, consent);
  } catch (error) {
    if (!(error instanceof GoogleTokenNotFreshError)) {
      throw error;
    }
    let fresh: GoogleAccount | null | "missing" = await refreshGoogleAccount(account);
    if (fresh === null) {
      await GoogleSignin.signOut().catch(() => undefined);
      fresh = await requestGoogleAccount();
    }
    if (fresh === null) {
      return null;
    }
    if (fresh === "missing") {
      throw error;
    }
    return await exchange(fresh, consent);
  }
}

export function useGoogleSignIn() {
  const [error, setError] = useState<string | null>(null);
  const isPending = useGoogleAuthGate((s) => s.isPending);
  const setGatePending = useGoogleAuthGate((s) => s.setIsPending);

  const signInWithGoogle = useCallback(async () => {
    // A double tap must not start a second sign-in: its `finally` would release the gate while
    // the first is still running, and its failure would leave a stray error on screen.
    if (useGoogleAuthGate.getState().isPending) {
      return;
    }
    setError(null);
    setGatePending(true);
    try {
      await GoogleSignin.hasPlayServices();

      const account = await requestGoogleAccount();
      if (account === null) {
        return;
      }
      if (account === "missing") {
        setError("Couldn't complete Google sign-in. Try again.");
        return;
      }

      // Only when the Terms/Privacy line was on screen are the versions the user saw recorded.
      const legal = getLegalLinks();
      // Throws with a user-facing message when the server rejects the token or is unreachable.
      const exchanged = await exchangeWithOneFreshRetry(
        account,
        legal
          ? {
              termsVersion: legal.termsVersion,
              privacyVersion: legal.privacyVersion,
            }
          : undefined,
      );
      if (exchanged === null) {
        return;
      }
      const { session, onboarded } = exchanged.result;

      // Still behind the gate, so the root route sees this before it resolves. A user the server
      // says has not finished setup goes to setup even when the first /me request fails.
      useSignInHintStore.getState().setHint({
        userId: session.user.id,
        onboarded,
        givenName: exchanged.account.givenName,
        photoUrl: exchanged.account.photoUrl,
      });
      if (onboarded === false) {
        useCurrentUserStore.getState().setProfile({
          id: session.user.id,
          email: session.user.email,
          username: null,
          avatar_url: null,
          currency: null,
          country: null,
          locale: null,
          timezone: null,
        });
      }
    } catch (e: unknown) {
      if (!isSilentGoogleOutcome(e)) {
        reportError(e, "useGoogleSignIn failed");
        setError(googleSignInErrorMessage(e));
      }
    } finally {
      setGatePending(false);
    }
  }, [setGatePending]);

  return { signInWithGoogle, loading: isPending, error, setError };
}
