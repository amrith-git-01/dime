import { type ReelCurrency } from "../reelCurrency";
import { buildReelStory } from "../reelStory";

const CURRENCIES: ReelCurrency[] = ["INR", "USD", "EUR", "GBP", "JPY"];

describe("the reel's October in rupees", () => {
  const story = buildReelStory("INR");

  it("counts the month total up to 18,620 with the Coffee entry", () => {
    expect(story.MONTH_TOTAL_BEFORE_QUICK_ADD).toBe(18500);
    expect(story.MONTH_TOTAL).toBe(18620);
  });

  it("splits the month total exactly across the donut categories", () => {
    const sum = Object.values(story.CATEGORY_SPEND).reduce((a, b) => a + b, 0);
    expect(sum).toBe(story.MONTH_TOTAL);
    const shares = Object.values(story.CATEGORY_SPEND).map((amount) =>
      Math.round((amount / story.MONTH_TOTAL) * 100),
    );
    expect(shares).toEqual([38, 27, 19, 16]);
  });

  it("leaves the budget card consistent with the total", () => {
    expect(Math.round((story.MONTH_TOTAL / story.MONTH_BUDGET) * 100)).toBe(62);
    expect(story.MONTH_BUDGET - story.MONTH_TOTAL).toBe(11380);
    expect(story.MONTH_TOTAL - story.MONTH_RECURRING).toBe(16220);
  });

  it("keeps the food payees within the food total", () => {
    const food = Object.values(story.REEL_PAYEES)
      .filter((payee) => payee.category === "food")
      .reduce((sum, payee) => sum + payee.amount, 0);
    expect(food).toBeLessThanOrEqual(story.CATEGORY_SPEND.food);
  });

  it("uses neutral merchants and the original rupee amounts", () => {
    expect(
      Object.values(story.REEL_PAYEES).map((p) => [p.title, p.category, p.amount]),
    ).toEqual([
      ["Lunch", "food", 250],
      ["Taxi", "transport", 45],
      ["Groceries", "shopping", 860],
      ["Bakery", "food", 480],
      ["Coffee", "food", 120],
    ]);
    expect(story.VOICE_TRANSCRIPT).toBe("250 for lunch");
  });
});

describe("the story in other currencies", () => {
  it("scales the rupee story (GBP: 0.04, two decimals on payees)", () => {
    const story = buildReelStory("GBP");
    expect(story.REEL_PAYEES.lunch.amount).toBe(10);
    expect(story.REEL_PAYEES.taxi.amount).toBe(1.8);
    expect(story.REEL_PAYEES.groceries.amount).toBe(34.4);
    expect(story.CATEGORY_SPEND).toEqual({
      food: 283,
      shopping: 201,
      transport: 142,
      other: 119,
    });
    expect(story.MONTH_BUDGET).toBe(1200);
    expect(story.VOICE_TRANSCRIPT).toBe("10.00 for lunch");
  });

  it("has no decimals in JPY (scale 2)", () => {
    const story = buildReelStory("JPY");
    expect(story.REEL_PAYEES.taxi.amount).toBe(90);
    expect(story.MONTH_BUDGET).toBe(60000);
    expect(story.VOICE_TRANSCRIPT).toBe("500 for lunch");
  });

  it.each(CURRENCIES)(
    "%s: every total agrees with the sum of its scaled parts",
    (currency) => {
      const story = buildReelStory(currency);
      const sum = Object.values(story.CATEGORY_SPEND).reduce((a, b) => a + b, 0);
      expect(story.MONTH_TOTAL).toBe(sum);
      expect(
        story.MONTH_TOTAL_BEFORE_QUICK_ADD + story.REEL_PAYEES.coffee.amount,
      ).toBe(story.MONTH_TOTAL);
      expect(Number.isInteger(story.MONTH_TOTAL)).toBe(true);
      expect(Number.isInteger(story.MONTH_BUDGET)).toBe(true);
      expect(Number.isInteger(story.MONTH_RECURRING)).toBe(true);
      expect(story.MONTH_TOTAL).toBeLessThan(story.MONTH_BUDGET);
      expect(story.MONTH_RECURRING).toBeLessThan(story.MONTH_TOTAL);
      const food = Object.values(story.REEL_PAYEES)
        .filter((payee) => payee.category === "food")
        .reduce((total, payee) => total + payee.amount, 0);
      expect(food).toBeLessThanOrEqual(story.CATEGORY_SPEND.food);
    },
  );
});
