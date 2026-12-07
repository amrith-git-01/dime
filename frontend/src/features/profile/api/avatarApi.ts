import { dimeApi } from "@/lib/api/dimeApi";
import { failInvalidResponse } from "@/lib/api/invalidResponse";

export type ProfileAvatarUploadResponse = {
  avatar_url: string;
};

/**
 * Upload the currently selected avatar image URL to backend storage.
 * The backend stores the object in R2 and returns the canonical (own-domain) avatar_url.
 */
export async function uploadProfileAvatarFromUrl(
  imageUrl: string,
): Promise<ProfileAvatarUploadResponse> {
  const { data } = await dimeApi.post<unknown>(
    "/api/v1/profile/avatar/from-url",
    { image_url: imageUrl },
  );
  const url = (data as { avatar_url?: unknown } | null)?.avatar_url;
  if (typeof url !== "string" || url.length === 0) {
    return failInvalidResponse("POST /profile/avatar/from-url");
  }
  return { avatar_url: url };
}
