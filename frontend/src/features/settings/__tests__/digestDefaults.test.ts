import { mapDto } from "../api/settingsApi";
import { DEFAULT_USER_SETTINGS } from "../types";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));

describe("email digests are opt-in", () => {
  it("defaults to off in the client defaults", () => {
    expect(DEFAULT_USER_SETTINGS.weeklyEmailEnabled).toBe(false);
    expect(DEFAULT_USER_SETTINGS.monthlyEmailEnabled).toBe(false);
  });

  it("reads a server that sends no digest flags as off, and keeps explicit values", () => {
    expect(mapDto({} as never)).toMatchObject({
      weeklyEmailEnabled: false,
      monthlyEmailEnabled: false,
    });
    expect(
      mapDto({ weekly_email_enabled: true, monthly_email_enabled: false } as never),
    ).toMatchObject({ weeklyEmailEnabled: true, monthlyEmailEnabled: false });
  });
});
