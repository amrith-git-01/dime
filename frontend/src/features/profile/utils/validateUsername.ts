/** The server accepts exactly this (`^[a-zA-Z0-9_]{3,20}$`); one definition for setup and Settings. */
export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;
const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;

export type UsernameValidation = {
  message: string;
  isValid: boolean;
};

export function validateUsername(raw: string): UsernameValidation {
  const value = raw.trim();
  if (value.length === 0) {
    return {
      message: "Enter 3–20 characters.",
      isValid: false,
    };
  }
  if (value.length < USERNAME_MIN_LENGTH) {
    return { message: "At least 3 characters.", isValid: false };
  }
  if (value.length > USERNAME_MAX_LENGTH) {
    return { message: "At most 20 characters.", isValid: false };
  }
  if (!USERNAME_REGEX.test(value)) {
    return {
      message: "No spaces or special characters.",
      isValid: false,
    };
  }
  return { message: "Looks good.", isValid: true };
}
