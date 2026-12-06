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

/** Google's account picker, then its ID token; null when the user backed out. */
async function requestGoogleIdToken(): Promise<string | null | "missing"> {
  const response = await GoogleSignin.signIn();
  if (isCancelledResponse(response) || !isSuccessResponse(response)) {
    return null;
  }
  return response.data.idToken ?? "missing";
}

/**
 * Trade the token for a Dime session. The server takes each Google token once and only while it is
 * fresh (replay protection), and Google can hand back a cached token from an earlier sign-in, so
 * when the server says the token is used or stale we clear Google's cached account and ask for a
 * new token once. Returns null when the user backs out of that second picker.
 */
async function exchangeWithOneFreshRetry(
  idToken: string,
  consent: SignInConsent | undefined,
) {
  try {
    return await signInWithGoogleIdToken(idToken, consent);
  } catch (error) {
    if (!(error instanceof GoogleTokenNotFreshError)) {
      throw error;
    }
    await GoogleSignin.signOut().catch(() => undefined);
    const fresh = await requestGoogleIdToken();
    if (fresh === null) {
      return null;
    }
    if (fresh === "missing") {
      throw error;
    }
    return signInWithGoogleIdToken(fresh, consent);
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

      const idToken = await requestGoogleIdToken();
      if (idToken === null) {
        return;
      }
      if (idToken === "missing") {
        setError("Couldn't complete Google sign-in. Try again.");
        return;
      }

      // Only when the Terms/Privacy line was on screen are the versions the user saw recorded.
      const legal = getLegalLinks();
      // Throws with a user-facing message when the server rejects the token or is unreachable.
      const result = await exchangeWithOneFreshRetry(
        idToken,
        legal
          ? {
              termsVersion: legal.termsVersion,
              privacyVersion: legal.privacyVersion,
            }
          : undefined,
      );
      if (result === null) {
        return;
      }
      const { session, onboarded } = result;

      // Still behind the gate, so the root route sees this before it resolves. A user the server
      // says has not finished setup goes to setup even when the first /me request fails.
      useSignInHintStore.getState().setHint({ userId: session.user.id, onboarded });
      if (onboarded === false) {
        useCurrentUserStore.getState().setProfile({
          id: session.user.id,
          email: session.user.email,
          username: null,
          avatar_url: null,
          currency: null,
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
