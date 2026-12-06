import { getLegalLinks } from "../legal";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

const KEYS = [
  "EXPO_PUBLIC_TERMS_URL",
  "EXPO_PUBLIC_PRIVACY_URL",
  "EXPO_PUBLIC_TERMS_VERSION",
  "EXPO_PUBLIC_PRIVACY_VERSION",
] as const;

afterEach(() => {
  for (const key of KEYS) {
    delete process.env[key];
  }
});

describe("getLegalLinks", () => {
  it("is null until both URLs are set", () => {
    expect(getLegalLinks()).toBeNull();
    process.env.EXPO_PUBLIC_TERMS_URL = "https://example.com/terms";
    expect(getLegalLinks()).toBeNull();
    delete process.env.EXPO_PUBLIC_TERMS_URL;
    process.env.EXPO_PUBLIC_PRIVACY_URL = "https://example.com/privacy";
    expect(getLegalLinks()).toBeNull();
  });

  it("ignores URLs that are not https", () => {
    process.env.EXPO_PUBLIC_TERMS_URL = "http://example.com/terms";
    process.env.EXPO_PUBLIC_PRIVACY_URL = "https://example.com/privacy";
    expect(getLegalLinks()).toBeNull();
  });

  it("returns the links with default versions", () => {
    process.env.EXPO_PUBLIC_TERMS_URL = "https://example.com/terms";
    process.env.EXPO_PUBLIC_PRIVACY_URL = "https://example.com/privacy";
    expect(getLegalLinks()).toEqual({
      termsUrl: "https://example.com/terms",
      privacyUrl: "https://example.com/privacy",
      termsVersion: "2026-12-06",
      privacyVersion: "2026-12-06",
    });
  });

  it("uses configured versions", () => {
    process.env.EXPO_PUBLIC_TERMS_URL = "https://example.com/terms";
    process.env.EXPO_PUBLIC_PRIVACY_URL = "https://example.com/privacy";
    process.env.EXPO_PUBLIC_TERMS_VERSION = "2027-01-01";
    process.env.EXPO_PUBLIC_PRIVACY_VERSION = "2027-02-02";
    expect(getLegalLinks()).toMatchObject({ termsVersion: "2027-01-01", privacyVersion: "2027-02-02" });
  });
});
