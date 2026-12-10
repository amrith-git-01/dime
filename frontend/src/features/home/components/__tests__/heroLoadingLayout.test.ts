import { heroLoadingHeight, heroLoadingRows } from "../heroLoadingLayout";

const height = (hasBudget: boolean, committed = 0) =>
  heroLoadingHeight(heroLoadingRows({ hasBudget, committed }));

describe("the hero card's loading rows", () => {
  it("default to a new user's card: no budget, so the set-a-budget row and no bar", () => {
    expect(heroLoadingRows({ hasBudget: false })).toEqual({
      split: false,
      committed: false,
      cta: true,
    });
    expect(height(false)).toBe(150);
  });

  it("reserve the split bar, and no link, when a budget is known", () => {
    expect(heroLoadingRows({ hasBudget: true })).toEqual({
      split: true,
      committed: false,
      cta: false,
    });
    expect(height(true)).toBe(183);
  });

  it("add the committed line when committed spend is known", () => {
    expect(height(true, 5000)).toBe(183 + 8 + 16);
    // No budget and committed money: the committed line and the link.
    expect(heroLoadingRows({ hasBudget: false, committed: 5000 })).toEqual({
      split: false,
      committed: true,
      cta: true,
    });
    expect(height(false, 5000)).toBe(150 + 8 + 16);
  });
});
