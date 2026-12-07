import { redactPii } from "../reportError";

describe("redactPii", () => {
  it("masks user ids inside a query key context", () => {
    expect(
      redactPii('QueryCache fetch failed, key: ["profile","current","3f2b8c1e-9a4d-4e7b-8c55-0a1b2c3d4e5f"]'),
    ).toBe('QueryCache fetch failed, key: ["profile","current","[id]"]');
  });

  it("masks email addresses", () => {
    expect(redactPii("failed for ada.l+x@example.co.uk today")).toBe("failed for [email] today");
  });

  it("leaves other text alone", () => {
    expect(redactPii("Sign-out request failed.")).toBe("Sign-out request failed.");
  });
});
