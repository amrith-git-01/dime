/**
 * The display name rule, the same one the server applies: 1 to 40 characters (code points), any
 * script, spaces allowed, no control characters, line breaks or invisible format characters
 * (zero-width joiner excepted, for emoji). One message for every failure.
 */
export const NAME_MAX_LENGTH = 40;
export const NAME_ERROR_MESSAGE = "Enter a name";

export type NameValidation = {
  /** Empty when the name is valid. */
  message: string;
  isValid: boolean;
};

// Control characters (Cc), line and paragraph separators (Zl, Zp), and invisible format characters
// (Cf: bidi overrides, zero-width spaces) except the zero-width joiner that emoji sequences use.
const FORBIDDEN_CHARS = /[\p{Cc}\p{Zl}\p{Zp}]|(?!\u200D)\p{Cf}/u;
// What does not count as a visible character: a name with nothing else is blank.
const BLANK_CHARS = /[\p{Cf}\s]/gu;

export function validateName(raw: string): NameValidation {
  const value = raw.trim();
  const length = Array.from(value).length;
  if (
    length < 1 ||
    length > NAME_MAX_LENGTH ||
    FORBIDDEN_CHARS.test(value) ||
    value.replace(BLANK_CHARS, "") === ""
  ) {
    return { message: NAME_ERROR_MESSAGE, isValid: false };
  }
  return { message: "", isValid: true };
}
