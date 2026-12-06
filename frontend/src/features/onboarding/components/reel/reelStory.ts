/**
 * The one October the reel tells. It is written in rupees and scaled to the device's currency by
 * `buildReelStory`. Every scene imports its numbers and payees from here, so the month total, the
 * budget card, the donut and the chat answer always agree. Pure data; the device lookup is the one
 * `getDeviceReelMoney()` call at the bottom.
 */
import {
  formatReelAmount,
  getDeviceReelMoney,
  REEL_DECIMALS,
  scaleReelAmount,
  type ReelCurrency,
} from "./reelCurrency";

export type ReelCategoryKey = "food" | "shopping" | "transport";

export type ReelPayee = {
  title: string;
  category: ReelCategoryKey;
  amount: number;
};

export type ReelPayeeKey = "lunch" | "taxi" | "groceries" | "bakery" | "coffee";

/**
 * Builds the story in `currency`. Payee amounts keep the currency's decimals; the category split,
 * the month totals, the budget and the recurring amount are whole units, and the totals are summed
 * from the scaled parts so no scene can disagree with another.
 */
export function buildReelStory(currency: ReelCurrency) {
  const price = (rupees: number) => scaleReelAmount(rupees, currency);
  const whole = (rupees: number) => scaleReelAmount(rupees, currency, 0);

  /** The transactions the list grows by, scene by scene (Voice, Receipt, Quick add). */
  const REEL_PAYEES: Record<ReelPayeeKey, ReelPayee> = {
    lunch: { title: "Lunch", category: "food", amount: price(250) },
    taxi: { title: "Taxi", category: "transport", amount: price(45) },
    groceries: { title: "Groceries", category: "shopping", amount: price(860) },
    bakery: { title: "Bakery", category: "food", amount: price(480) },
    // Whole units: Quick add types this amount, and the month total jumps by exactly it.
    coffee: { title: "Coffee", category: "food", amount: whole(120) },
  };

  /** Where the month's money went (sums to MONTH_TOTAL); the donut derives its shares from it. */
  const CATEGORY_SPEND = {
    food: whole(7076),
    shopping: whole(5030),
    transport: whole(3540),
    other: whole(2974),
  };

  const MONTH_TOTAL =
    CATEGORY_SPEND.food +
    CATEGORY_SPEND.shopping +
    CATEGORY_SPEND.transport +
    CATEGORY_SPEND.other;
  /** The month total before Quick add's entry (whole units); MONTH_TOTAL is what Budget shows as spent. */
  const MONTH_TOTAL_BEFORE_QUICK_ADD =
    MONTH_TOTAL - REEL_PAYEES.coffee.amount;

  return {
    REEL_PAYEES,
    CATEGORY_SPEND,
    MONTH_TOTAL,
    MONTH_TOTAL_BEFORE_QUICK_ADD,
    MONTH_BUDGET: whole(30000),
    MONTH_RECURRING: whole(2400),
    /** What the Voice scene "hears": the amount as plain digits, then the payee's title. */
    VOICE_TRANSCRIPT: `${REEL_PAYEES.lunch.amount.toFixed(REEL_DECIMALS[currency])} for lunch`,
  };
}

export type ReelStory = ReturnType<typeof buildReelStory>;

/** Looked up once: a locale change needs an app restart, as with most of the app. */
export const REEL_MONEY = getDeviceReelMoney();

export const {
  REEL_PAYEES,
  CATEGORY_SPEND,
  MONTH_TOTAL,
  MONTH_TOTAL_BEFORE_QUICK_ADD,
  MONTH_BUDGET,
  MONTH_RECURRING,
  VOICE_TRANSCRIPT,
} = buildReelStory(REEL_MONEY.currency);

/** An amount of this reel's story in the device currency. `whole` for totals and hero numbers. */
export function formatStoryAmount(
  amount: number,
  options?: { whole?: boolean },
): string {
  return formatReelAmount(amount, REEL_MONEY, options);
}
