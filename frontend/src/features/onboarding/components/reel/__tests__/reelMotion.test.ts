import { COUNT_UP_STEPS, quantizedCount } from "../reelMotion";

describe("quantizedCount", () => {
  it("starts at 0 and ends exactly on the target", () => {
    expect(quantizedCount(18_000, 0)).toBe(0);
    expect(quantizedCount(18_000, 1)).toBe(18_000);
  });

  it("shows at most COUNT_UP_STEPS + 1 distinct values over a whole run, not one per frame", () => {
    const seen = new Set<number>();
    // 1.8 s at 60 fps
    for (let frame = 0; frame <= 108; frame += 1) {
      seen.add(quantizedCount(18_000, frame / 108));
    }
    expect(seen.size).toBeLessThanOrEqual(COUNT_UP_STEPS + 1);
    expect(seen.size).toBeGreaterThan(10);
  });

  it("never goes backwards as progress grows", () => {
    let last = -1;
    for (let i = 0; i <= 200; i += 1) {
      const value = quantizedCount(2_345, i / 200);
      expect(value).toBeGreaterThanOrEqual(last);
      last = value;
    }
  });
});
