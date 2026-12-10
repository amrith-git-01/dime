import { isAwaitingFirstData } from "../isAwaitingFirstData";

describe("isAwaitingFirstData", () => {
  it("is true only for a query with no data whose first fetch is running", () => {
    expect(isAwaitingFirstData({ isPending: true, fetchStatus: "fetching" })).toBe(true);
  });

  it("is false once there is data, or when nothing is coming", () => {
    expect(isAwaitingFirstData({ isPending: false, fetchStatus: "fetching" })).toBe(false);
    expect(isAwaitingFirstData({ isPending: true, fetchStatus: "paused" })).toBe(false);
    expect(isAwaitingFirstData({ isPending: true, fetchStatus: "idle" })).toBe(false);
  });
});
