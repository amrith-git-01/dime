import { AxiosError } from "axios";

import { completeErrorMessage } from "../utils/completeError";

function httpError(status: number, data: unknown): AxiosError {
  return new AxiosError("failed", "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    data,
    statusText: "",
    headers: {},
    config: {} as never,
  });
}

describe("completeErrorMessage", () => {
  it("shows the server's own sentence for a 409 (money already used to pay back a spend)", () => {
    const error = httpError(409, {
      detail: "That money is already used to pay back a spend.",
    });
    expect(completeErrorMessage(error, "fallback")).toBe(
      "That money is already used to pay back a spend.",
    );
  });

  it("falls back to the settled-another-reminder line when a 409 carries no detail", () => {
    expect(completeErrorMessage(httpError(409, {}), "fallback")).toBe(
      "That payment already settled another reminder.",
    );
  });

  it("uses the fallback for everything else", () => {
    expect(
      completeErrorMessage(httpError(500, { detail: "boom" }), "fallback"),
    ).toBe("fallback");
    expect(completeErrorMessage(new Error("x"), "fallback")).toBe("fallback");
  });
});
