import { validateUsername } from "../validateUsername";

describe("validateUsername (the same rule as the server: 3-20 letters, digits or _)", () => {
  it.each(["abc", "a_b_c", "User_123", "x".repeat(20)])("accepts %s", (name) => {
    expect(validateUsername(name)).toEqual({ message: "Looks good.", isValid: true });
  });

  it("trims before checking", () => {
    expect(validateUsername("  abc  ").isValid).toBe(true);
  });

  it.each([
    ["", "Enter 3–20 characters."],
    ["ab", "At least 3 characters."],
    ["x".repeat(21), "At most 20 characters."],
    ["has space", "No spaces or special characters."],
    ["emoji😀ok", "No spaces or special characters."],
    ["dash-name", "No spaces or special characters."],
  ])("rejects %j", (name, message) => {
    expect(validateUsername(name)).toEqual({ message, isValid: false });
  });
});
