/** `GET /api/v1/me` and `PUT /api/v1/me/profile` response body. */
export type MeResponse = {
  id: string;
  email: string | null;
  /** The display name (the API field keeps its old name). */
  username: string | null;
  avatar_url: string | null;
  currency: string | null;
  /** ISO 3166-1 alpha-2; null until chosen (or from a server that predates it). */
  country: string | null;
  /** BCP 47, e.g. "en-GB". */
  locale: string | null;
  /** IANA zone, e.g. "Europe/London". */
  timezone: string | null;
};
