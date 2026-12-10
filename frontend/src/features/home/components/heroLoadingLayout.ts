import { spacing } from "@/constants/spacing";

/** Which rows below the amount the loaded hero card will have, as far as it can be known. */
export type HeroLoadingRows = {
  /** The split bar and its columns (a budget is set). */
  split: boolean;
  /** The quiet "+X committed" line. */
  committed: boolean;
  /** The "Set a budget" link (no budget). */
  cta: boolean;
};

// Heights of the loaded card's parts (see HeroMonthCard and SpendSplitBar).
const CARD_PADDING = spacing.xl * 2;
const HEADER = 16;
const AMOUNT = 52; // 4 top margin + 48 line
const SPLIT = 51; // 6 bar + 8 gap + 37 columns
const COMMITTED = 16;
const CTA = 18;

export const HERO_SPLIT_HEIGHT = SPLIT;
export const HERO_COMMITTED_HEIGHT = COMMITTED;
export const HERO_CTA_HEIGHT = CTA;

/**
 * The rows to reserve while the figures load. What is known (a budget, committed spend from an
 * earlier answer) decides them; with nothing known it is a new user's card: no budget, so the
 * "Set a budget" link under the amount, no bar.
 */
export function heroLoadingRows({
  hasBudget,
  committed = 0,
}: {
  hasBudget: boolean;
  committed?: number;
}): HeroLoadingRows {
  return { split: hasBudget, committed: committed > 0, cta: !hasBudget };
}

/** Card height for those rows: padding, header and amount, plus each row with the card's 8 gap. */
export function heroLoadingHeight(rows: HeroLoadingRows): number {
  const gap = spacing.sm;
  return (
    CARD_PADDING +
    HEADER +
    gap +
    AMOUNT +
    (rows.split ? gap + SPLIT : 0) +
    (rows.committed ? gap + COMMITTED : 0) +
    (rows.cta ? gap + CTA : 0)
  );
}
