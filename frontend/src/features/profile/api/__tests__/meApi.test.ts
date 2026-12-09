import { dimeApi } from "@/lib/api/dimeApi";
import { InvalidApiResponseError } from "@/lib/api/invalidResponse";

import { fetchMe, ME_REQUEST_TIMEOUT_MS, parseMeResponse, putProfile } from "../meApi";

jest.mock("@/lib/api/dimeApi", () => ({
  dimeApi: { get: jest.fn(), put: jest.fn() },
}));

const get = dimeApi.get as jest.Mock;
const put = dimeApi.put as jest.Mock;

const FULL = {
  id: "u",
  email: "a@example.com",
  username: "ada",
  avatar_url: "https://api.example.com/media/avatars/u/1.png",
  currency: "INR",
  country: "IN",
  locale: "en-IN",
  timezone: "Asia/Kolkata",
};

describe("fetchMe", () => {
  beforeEach(() => get.mockReset());

  it("bounds the request to about 10 seconds", async () => {
    get.mockResolvedValue({ data: FULL });
    await expect(fetchMe()).resolves.toEqual(FULL);
    expect(get).toHaveBeenCalledWith("/api/v1/me", { timeout: ME_REQUEST_TIMEOUT_MS });
    expect(ME_REQUEST_TIMEOUT_MS).toBe(10_000);
  });

  it("fills nullable fields the server leaves out", async () => {
    get.mockResolvedValue({ data: { id: "u" } });
    await expect(fetchMe()).resolves.toEqual({
      id: "u",
      email: null,
      username: null,
      avatar_url: null,
      currency: null,
      country: null,
      locale: null,
      timezone: null,
    });
  });

  it.each([null, "<html>", 42, {}, { id: "" }, { id: 7 }])(
    "throws a typed error for a body that is not a profile (%j)",
    async (body) => {
      get.mockResolvedValue({ data: body });
      await expect(fetchMe()).rejects.toBeInstanceOf(InvalidApiResponseError);
    },
  );
});

describe("putProfile", () => {
  beforeEach(() => put.mockReset());

  it("validates the saved profile the same way", async () => {
    put.mockResolvedValue({ data: FULL });
    await expect(
      putProfile({ username: " ada ", currency: "INR", avatar_url: " https://x/y.png " }),
    ).resolves.toEqual(FULL);
    expect(put).toHaveBeenCalledWith("/api/v1/me/profile", {
      username: "ada",
      currency: "INR",
      avatar_url: "https://x/y.png",
    });
  });

  it("rejects a body that is not a profile", async () => {
    put.mockResolvedValue({ data: { nope: true } });
    await expect(putProfile({ username: "ada", currency: "INR" })).rejects.toBeInstanceOf(
      InvalidApiResponseError,
    );
  });

  it("sends the region fields only when they have a value", async () => {
    put.mockResolvedValue({ data: FULL });
    await putProfile({
      username: "José Álvarez",
      currency: "GBP",
      country: " GB ",
      locale: "en-GB",
      timezone: "Europe/London",
    });
    expect(put).toHaveBeenLastCalledWith("/api/v1/me/profile", {
      username: "José Álvarez",
      currency: "GBP",
      country: "GB",
      locale: "en-GB",
      timezone: "Europe/London",
    });
    await putProfile({ username: "ada", currency: "INR", country: null, locale: "", timezone: undefined });
    expect(put).toHaveBeenLastCalledWith("/api/v1/me/profile", { username: "ada", currency: "INR" });
  });

  it("leaves the currency out when none is given (the server keeps the stored one)", async () => {
    put.mockResolvedValue({ data: FULL });
    await putProfile({ username: "ada", country: "GB" });
    expect(put).toHaveBeenLastCalledWith("/api/v1/me/profile", { username: "ada", country: "GB" });
    await putProfile({ username: "ada", currency: null });
    expect(put).toHaveBeenLastCalledWith("/api/v1/me/profile", { username: "ada" });
  });
});

describe("parseMeResponse", () => {
  it("drops fields of the wrong type instead of passing them on", () => {
    expect(parseMeResponse({ id: "u", email: 5, username: {}, avatar_url: false })).toEqual({
      id: "u",
      email: null,
      username: null,
      avatar_url: null,
      currency: null,
      country: null,
      locale: null,
      timezone: null,
    });
  });
});
