/**
 * Single entry point for reporting handled and unhandled errors.
 *
 * Dev: logs to the console. Release: silent. This is the one place to forward
 * errors to a crash-reporting service (e.g. Sentry) once one is installed;
 * every caller (root error boundary, query/mutation caches, bootstrap) already
 * routes through here. Never pass PII in `context`; user ids and emails that slip in (query
 * keys carry the signed-in user's id) are masked before anything leaves this function.
 */

const UUID_PATTERN =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const EMAIL_PATTERN =
  /[^\s"'<>@,;()[\]{}]+@[^\s"'<>@,;()[\]{}]+\.[^\s"'<>@,;()[\]{}]+/g;

/** Masks user ids (UUIDs) and email addresses in free text. */
export function redactPii(text: string): string {
  return text.replace(EMAIL_PATTERN, "[email]").replace(UUID_PATTERN, "[id]");
}

export function reportError(error: unknown, context?: string): void {
  if (__DEV__) {
    console.error(
      context ? `[${redactPii(context)}]` : "[error]",
      error instanceof Error
        ? Object.assign(new Error(redactPii(error.message)), {
            name: error.name,
            stack: error.stack ? redactPii(error.stack) : undefined,
          })
        : error,
    );
  }
}
