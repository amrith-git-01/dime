/**
 * The device's locale, read without a native module (the app ships by OTA, so no expo-localization):
 * React Native's own constant first, then `Intl`.
 */
import { I18nManager } from "react-native";

export const FALLBACK_LOCALE = "en-IN";

/** "en_GB" -> "en-GB"; drops POSIX-style "@calendar=..." and ".UTF-8" suffixes and Android script tags ("sr_RS_#Latn"). Empty when unusable. */
export function normalizeLocale(raw: string | null | undefined): string {
  if (typeof raw !== "string") {
    return "";
  }
  return raw
    .trim()
    .replace(/[@.].*$/, "")
    .replace(/_/g, "-")
    .replace(/-#.*$/, "");
}

/** The region subtag ("GB" in "en-GB", "CN" in "zh-Hans-CN"), if the locale has one. */
export function regionOfLocale(locale: string): string | undefined {
  const parts = normalizeLocale(locale).split("-").slice(1);
  return parts.find((part) => /^[A-Za-z]{2}$/.test(part))?.toUpperCase();
}

/** The one place that asks the device: RN's locale, then `Intl`, then en-IN. */
export function getDeviceLocale(): string {
  const sources: (() => string | null | undefined)[] = [
    () => I18nManager.getConstants().localeIdentifier,
    () => new Intl.NumberFormat().resolvedOptions().locale,
  ];
  for (const read of sources) {
    try {
      const locale = normalizeLocale(read());
      if (locale) {
        return locale;
      }
    } catch {
      // Try the next source.
    }
  }
  return FALLBACK_LOCALE;
}

/** The shape of an ordinary BCP 47 tag ("en", "en-GB", "zh-Hans-CN"): what is trusted when `Intl` cannot say. */
const SIMPLE_LOCALE_SHAPE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/**
 * The canonical BCP 47 form the server stores ("en-gb" -> "en-GB"), or null when the tag is not
 * usable. Mirrors the server's `Intl.getCanonicalLocales` check so a device quirk never fails a
 * save; where Hermes lacks that function (or it throws) a tag of an ordinary shape is kept as it
 * is, and anything else is null, which callers turn into en-US.
 */
export function canonicalLocale(raw: string | null | undefined): string | null {
  const tag = normalizeLocale(raw);
  if (!tag) {
    return null;
  }
  try {
    const [canonical] = Intl.getCanonicalLocales(tag);
    return canonical && canonical.length <= 35 ? canonical : null;
  } catch {
    // Missing or throwing: fall through to the shape check.
  }
  return tag.length <= 35 && SIMPLE_LOCALE_SHAPE.test(tag) ? tag : null;
}
