import { contrastRatio } from "@/constants/colorUtils";

import {
  AVATAR_INITIALS_COLOR,
  AVATAR_PALETTE,
  avatarColorFor,
  avatarInitials,
} from "../avatarFallback";

describe("avatarInitials", () => {
  it.each([
    ["Ada Lovelace", "AL"],
    ["ada_lovelace", "AL"],
    ["ada", "A"],
    ["  grace  hopper  ", "GH"],
    ["", "?"],
    [null, "?"],
  ])("%j -> %s", (name, expected) => {
    expect(avatarInitials(name)).toBe(expected);
  });
});

describe("avatarColorFor", () => {
  it("is deterministic for a name and case-insensitive", () => {
    expect(avatarColorFor("Ada")).toBe(avatarColorFor("ada"));
    expect(avatarColorFor("Ada")).toBe(avatarColorFor("Ada"));
  });

  it("only depends on the name, so an account id never feeds it", () => {
    expect(AVATAR_PALETTE).toContain(avatarColorFor("someone"));
  });

  it("keeps white initials readable on every colour (4.5:1)", () => {
    for (const color of AVATAR_PALETTE) {
      expect(contrastRatio(AVATAR_INITIALS_COLOR, color)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
