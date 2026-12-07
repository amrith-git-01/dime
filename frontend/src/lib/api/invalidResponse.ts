import { reportError } from "@/lib/reportError";

/**
 * A response whose body is not the shape the app was written against (a contract break, a proxy's
 * HTML error page answered with 200). Raised at the client boundary so the bad value never reaches
 * a screen or the cache. The payload is deliberately not kept: it may hold personal data.
 */
export class InvalidApiResponseError extends Error {
  override name = "InvalidApiResponseError";
  constructor(readonly endpoint: string) {
    super(`Unexpected response from ${endpoint}`);
  }
}

/** Reports and throws; use as `parse(...) ?? failInvalidResponse("GET /me")`. */
export function failInvalidResponse(endpoint: string): never {
  const error = new InvalidApiResponseError(endpoint);
  reportError(error, "API response failed validation");
  throw error;
}
