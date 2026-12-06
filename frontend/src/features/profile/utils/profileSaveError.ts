import { isAxiosError } from "axios";

import { parseFastApiError } from "@/lib/api/parseFastApiError";

export type ProfileSaveFailure = {
  /** Which input the server is complaining about, when it says so. */
  field: "username" | "avatar" | null;
  message: string;
};

function mentionsField(detail: unknown, field: string): boolean {
  if (typeof detail === "string") {
    return detail.toLowerCase().includes(field);
  }
  if (Array.isArray(detail)) {
    return detail.some((item) => {
      const entry = item as { loc?: unknown; msg?: unknown } | null;
      const location = Array.isArray(entry?.loc) ? entry.loc : [];
      return (
        location.includes(field) ||
        (typeof entry?.msg === "string" && entry.msg.toLowerCase().includes(field))
      );
    });
  }
  return false;
}

/**
 * Sorts a failed profile save into "a problem with the username" (shown on the username field),
 * "a problem with the picture" or anything else. The server rejects a bad username or avatar URL
 * with a 422 (older builds: 409 for a taken name, 400) and names the field in its
 * detail.
 */
export function classifyProfileSaveError(error: unknown): ProfileSaveFailure {
  const message = parseFastApiError(error);
  if (!isAxiosError(error)) {
    return { field: null, message };
  }
  const status = error.response?.status;
  if (status !== 400 && status !== 409 && status !== 422) {
    return { field: null, message };
  }
  const detail = (error.response?.data as { detail?: unknown } | undefined)?.detail;
  if (mentionsField(detail, "username")) {
    return { field: "username", message };
  }
  if (mentionsField(detail, "avatar")) {
    return { field: "avatar", message };
  }
  return { field: null, message };
}
