import { AxiosError } from "axios";

import { classifyProfileSaveError } from "../profileSaveError";

function axiosFailure(status: number, data: unknown): AxiosError {
  return new AxiosError("failed", "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    data,
    statusText: "",
    headers: {},
    config: {} as never,
  });
}

describe("classifyProfileSaveError", () => {
  it("sends a 422 validation error about the username body field to the username field", () => {
    const error = axiosFailure(422, {
      detail: [
        {
          type: "string_pattern_mismatch",
          loc: ["body", "username"],
          msg: "String should match pattern '^[a-zA-Z0-9_]{3,20}$'",
        },
      ],
    });
    expect(classifyProfileSaveError(error)).toEqual({
      field: "username",
      message: "String should match pattern '^[a-zA-Z0-9_]{3,20}$'",
    });
  });

  it("recognises a 422 about avatar_url, and 400 / 409 messages that name the username", () => {
    expect(
      classifyProfileSaveError(
        axiosFailure(422, {
          detail: [{ loc: ["body", "avatar_url"], msg: "Invalid avatar URL", type: "value_error" }],
        }),
      ).field,
    ).toBe("avatar");
    expect(
      classifyProfileSaveError(axiosFailure(400, { detail: "Username is invalid." })).field,
    ).toBe("username");
    expect(
      classifyProfileSaveError(axiosFailure(409, { detail: "That username is taken." })).field,
    ).toBe("username");
  });

  it("leaves other failures without a field", () => {
    expect(classifyProfileSaveError(axiosFailure(500, { detail: "Boom" })).field).toBeNull();
    expect(classifyProfileSaveError(axiosFailure(422, { detail: [{ loc: ["body", "currency"], msg: "bad" }] })).field).toBeNull();
    expect(classifyProfileSaveError(new Error("offline"))).toEqual({ field: null, message: "offline" });
  });
});
