import { NAME_ERROR_MESSAGE, NAME_MAX_LENGTH, validateName } from "../validateName";

describe("validateName (the server's rule: 1-40 characters, any script, spaces allowed)", () => {
  it.each([
    "A",
    "ada",
    "José Álvarez",
    "山田太郎",
    "Zoë O’Brien-Smith",
    "Åsa 🙂",
    "x".repeat(40),
    "😀".repeat(40),
  ])("accepts %s", (name) => {
    expect(validateName(name)).toEqual({ message: "", isValid: true });
  });

  it("trims before checking", () => {
    expect(validateName("  ada  ").isValid).toBe(true);
    expect(validateName("   ").isValid).toBe(false);
  });

  it("counts characters, not UTF-16 units", () => {
    expect(NAME_MAX_LENGTH).toBe(40);
    expect(validateName("😀".repeat(41)).isValid).toBe(false);
  });

  it.each([
    ["", "empty"],
    ["x".repeat(41), "41 characters"],
    ["ad\u0007a", "a control character"],
    ["ad\na", "a newline"],
    ["ad\ta", "a tab"],
    ["ad a", "a line separator"],
  ])("rejects %j (%s) with the one message", (name) => {
    expect(validateName(name)).toEqual({ message: NAME_ERROR_MESSAGE, isValid: false });
    expect(NAME_ERROR_MESSAGE).toBe("Enter a name");
  });

  describe("invisible format characters", () => {
    const RLO = String.fromCodePoint(0x202e);
    const ZWSP = String.fromCodePoint(0x200b);
    const ZWJ = String.fromCodePoint(0x200d);
    const BOM = String.fromCodePoint(0xfeff);

    it.each([
      [`ada${RLO}`, "a right-to-left override"],
      [`ad${ZWSP}a`, "a zero-width space"],
      [`ad${BOM}a`, "a byte order mark"],
    ])("rejects %j (%s)", (name) => {
      expect(validateName(name)).toEqual({ message: NAME_ERROR_MESSAGE, isValid: false });
    });

    it("rejects a name with nothing visible in it", () => {
      expect(validateName(ZWJ).isValid).toBe(false);
      expect(validateName(`${ZWJ} ${ZWJ}`).isValid).toBe(false);
    });

    it("accepts the zero-width joiner inside an emoji sequence", () => {
      const family = ["👩", "👧"].join(ZWJ);
      expect(validateName(`Mum ${family}`).isValid).toBe(true);
      expect(validateName(family).isValid).toBe(true);
    });
  });
});
