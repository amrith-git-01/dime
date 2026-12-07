import { useEffect } from "react";
import {
  AccessibilityInfo,
  Platform,
  Text,
  type StyleProp,
  type TextStyle,
} from "react-native";

import { useFormStyles } from "@/constants/formStyles";

export type FormErrorProps = {
  /** Nothing is rendered for an empty or missing message. */
  message: string | null | undefined;
  /** Replaces the default 12 dp field-error look (e.g. a larger line under a button). */
  style?: StyleProp<TextStyle>;
};

/**
 * The one way to show a form or sign-in error: it is announced when it appears (WCAG 4.1.3).
 * Android reads the polite live region on its own; iOS has none, so the message is announced
 * through `AccessibilityInfo` instead (never both, which would read it twice).
 */
export function FormError({ message, style }: FormErrorProps) {
  const formStyles = useFormStyles();
  const text = typeof message === "string" ? message : "";

  useEffect(() => {
    if (text.length > 0 && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(text);
    }
  }, [text]);

  if (text.length === 0) {
    return null;
  }
  return (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[formStyles.fieldError, style]}
    >
      {text}
    </Text>
  );
}
