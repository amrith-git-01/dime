import * as WebBrowser from "expo-web-browser";
import { Linking } from "react-native";

import { reportError } from "@/lib/reportError";

/** Used when `EXPO_PUBLIC_TERMS_VERSION` / `EXPO_PUBLIC_PRIVACY_VERSION` are not set. */
const DEFAULT_LEGAL_VERSION = "2026-12-06";

export type LegalLinks = {
  termsUrl: string;
  privacyUrl: string;
  /** Sent to the server at sign-in so it can record what the user agreed to. */
  termsVersion: string;
  privacyVersion: string;
};

function httpsUrl(value: string | undefined): string | null {
  const url = value?.trim();
  return url && /^https:\/\/\S+$/i.test(url) ? url : null;
}

/**
 * Where the Terms and the Privacy Policy live, from build-time `EXPO_PUBLIC_*` variables. Null
 * until BOTH are set to https URLs: no notice is shown (and no versions are sent) for pages that
 * do not exist yet. Read on every call so the values stay inlined by Expo and testable.
 */
export function getLegalLinks(): LegalLinks | null {
  const termsUrl = httpsUrl(process.env.EXPO_PUBLIC_TERMS_URL);
  const privacyUrl = httpsUrl(process.env.EXPO_PUBLIC_PRIVACY_URL);
  if (!termsUrl || !privacyUrl) {
    return null;
  }
  return {
    termsUrl,
    privacyUrl,
    termsVersion:
      process.env.EXPO_PUBLIC_TERMS_VERSION?.trim() || DEFAULT_LEGAL_VERSION,
    privacyVersion:
      process.env.EXPO_PUBLIC_PRIVACY_VERSION?.trim() || DEFAULT_LEGAL_VERSION,
  };
}

/** Opens a legal page in the in-app browser, falling back to the system browser. */
export async function openLegalPage(url: string): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch (error) {
    reportError(error, "openLegalPage in-app browser failed");
    try {
      await Linking.openURL(url);
    } catch (fallbackError) {
      reportError(fallbackError, "openLegalPage system browser failed");
    }
  }
}
