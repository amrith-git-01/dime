import type { MeResponse } from "@/features/profile/types";
import { getMoneyLocale } from "@/utils/currency";
import { resetMockMmkv } from "@/test-utils/mockMmkv";

import { useCurrentUserStore } from "../currentUserStore";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));

const profile = (over: Partial<MeResponse> = {}): MeResponse => ({
  id: "u1",
  email: "a@example.com",
  username: "Ada",
  avatar_url: null,
  currency: "INR",
  country: "IN",
  locale: "en-IN",
  timezone: "Asia/Kolkata",
  ...over,
});

const store = () => useCurrentUserStore.getState();

beforeEach(() => {
  resetMockMmkv();
  store().clearProfile();
});

describe("currentUserStore: the currency and locale amounts are shown in", () => {
  it("applies the first profile of a session", () => {
    store().setProfile(profile({ currency: "GBP", locale: "en-GB" }));
    expect(getMoneyLocale()).toEqual({ currency: "GBP", locale: "en-GB" });
  });

  it("applies the profile setup save before the main screens mount", () => {
    store().setProfile(profile({ username: null, currency: null, locale: null }));
    expect(getMoneyLocale()).toEqual({ currency: "INR", locale: "en-IN" });
    store().setProfile(profile({ currency: "EUR", locale: "de-DE" }));
    expect(getMoneyLocale()).toEqual({ currency: "EUR", locale: "de-DE" });
  });

  it("keeps the defaults for a profile with no stored currency or locale", () => {
    store().setProfile(profile({ currency: null, locale: null }));
    expect(getMoneyLocale()).toEqual({ currency: "INR", locale: "en-IN" });
  });

  it("applies the profile of another account at once", () => {
    store().setProfile(profile());
    store().setProfile(profile({ id: "u2", currency: "JPY", locale: "ja-JP" }));
    expect(getMoneyLocale()).toEqual({ currency: "JPY", locale: "ja-JP" });
  });

  it("goes back to INR / en-IN on sign-out, so the next account never inherits it", () => {
    store().setProfile(profile({ currency: "GBP", locale: "en-GB" }));
    store().clearProfile();
    expect(getMoneyLocale()).toEqual({ currency: "INR", locale: "en-IN" });
    expect(store().profile).toBeNull();
  });
});
