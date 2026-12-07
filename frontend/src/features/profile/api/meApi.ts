import { dimeApi } from "@/lib/api/dimeApi";
import { failInvalidResponse } from "@/lib/api/invalidResponse";

import type { MeResponse } from "../types";

/**
 * The profile check gates the first screen, so it must not wait out the client's long default
 * timeout on a bad connection.
 */
export const ME_REQUEST_TIMEOUT_MS = 10_000;

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * Checks a `/me` body and returns a normalised copy, or null when it is not a profile. Only the
 * id is required; the other fields are nullable on the server and read as null when absent.
 */
export function parseMeResponse(value: unknown): MeResponse | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || row.id.length === 0) {
    return null;
  }
  return {
    id: row.id,
    email: stringOrNull(row.email),
    username: stringOrNull(row.username),
    avatar_url: stringOrNull(row.avatar_url),
    currency: stringOrNull(row.currency),
  };
}

export async function fetchMe(): Promise<MeResponse> {
  const { data } = await dimeApi.get<unknown>("/api/v1/me", {
    timeout: ME_REQUEST_TIMEOUT_MS,
  });
  return parseMeResponse(data) ?? failInvalidResponse("GET /me");
}

export type PutProfilePayload = {
  username: string;
  currency: string;
  avatar_url?: string;
};

export async function putProfile(
  payload: PutProfilePayload,
): Promise<MeResponse> {
  const body: Record<string, unknown> = {
    username: payload.username.trim(),
    currency: payload.currency.trim(),
  };
  if (payload.avatar_url != null && payload.avatar_url.trim() !== "") {
    body.avatar_url = payload.avatar_url.trim();
  }
  const { data } = await dimeApi.put<unknown>("/api/v1/me/profile", body);
  return parseMeResponse(data) ?? failInvalidResponse("PUT /me/profile");
}
