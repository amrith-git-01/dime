import { memo } from "react";
import { Pressable, Text, View } from "react-native";

import { SpendSplitBar } from "@/components/shared";
import { ContentReveal, SkeletonBlock } from "@/components/ui";
import { fontFamilies } from "@/constants/fonts";
import { radius } from "@/constants/radius";
import { spacing } from "@/constants/spacing";
import { tourTargetIds } from "@/constants/tourTargetIds";
import { useTourTarget } from "@/hooks/useTourTarget";
import { createThemedStyles } from "@/theme";
import {
  HERO_COMMITTED_HEIGHT,
  HERO_CTA_HEIGHT,
  HERO_SPLIT_HEIGHT,
  heroLoadingRows,
} from "./heroLoadingLayout";
import { formatInrCompact } from "@/utils/currency";

type HeroMonthCardProps = {
  monthLabel: string;
  /** Month spent; what is left of the budget is the third column under the bar. */
  heroAmount: string;
  hasBudget: boolean;
  /** Monthly budget (rupees); 0 when none is set. The bar is the budget when there is one. */
  budgetAmount?: number;
  /** Budget left, signed (negative = over budget), from the server; null without a budget. */
  budgetLeft?: number | null;
  /** Fixed spend outside the budget (rupees); a quiet line says so when there is some. */
  committed?: number;
  /** Recurring / flexible spend (rupees) for the bar; hidden when there is no budget and no recurring spend. */
  fixedSpent?: number;
  flexibleSpent?: number;
  isLoading?: boolean;
  onAddBudget: () => void;
};

export const HeroMonthCard = memo(function HeroMonthCard({
  monthLabel,
  heroAmount,
  hasBudget,
  budgetAmount = 0,
  budgetLeft = null,
  committed = 0,
  fixedSpent = 0,
  flexibleSpent = 0,
  isLoading = false,
  onAddBudget,
}: HeroMonthCardProps) {
  const styles = useStyles();
  const tourTarget = useTourTarget(tourTargetIds.homeMonthCard);
  const loadingRows = heroLoadingRows({ hasBudget, committed });
  return (
    <View {...tourTarget} style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.eyebrow}>THIS MONTH</Text>
        <Text style={styles.monthLabel}>{monthLabel}</Text>
      </View>

      {/* The figures fade in over a skeleton of the same rows, so the card keeps its height. */}
      <ContentReveal
        loading={isLoading}
        style={styles.body}
        skeleton={
          <>
            <SkeletonBlock style={styles.heroSkeleton} />
            {loadingRows.split ? (
              <View style={styles.splitSkeleton}>
                <SkeletonBlock style={styles.barSkeleton} />
                <SkeletonBlock style={styles.columnsSkeleton} />
              </View>
            ) : null}
            {loadingRows.committed ? (
              <SkeletonBlock style={styles.committedSkeleton} />
            ) : null}
            {loadingRows.cta ? <SkeletonBlock style={styles.ctaSkeleton} /> : null}
          </>
        }
      >
        {/* Hero amount: what was spent, with a quiet "spent" label */}
        <View style={styles.heroRow}>
          <Text style={styles.heroAmount} numberOfLines={1} adjustsFontSizeToFit>
            {heroAmount}
          </Text>
          <Text style={styles.heroSuffix}>spent</Text>
        </View>

        <SpendSplitBar
          fixed={fixedSpent}
          flexible={flexibleSpent}
          budget={hasBudget ? budgetAmount : 0}
          left={hasBudget ? budgetLeft : null}
        />
        {committed > 0 ? (
          <Text style={styles.committedLine}>
            {`+${formatInrCompact(committed)} committed (rent, EMI) not in your budget`}
          </Text>
        ) : null}

        {/* The breakdown (with what is left) lives in the bar; without a budget there is a link to set one. */}
        {hasBudget ? null : (
          <Pressable
            accessibilityRole="button"
            onPress={onAddBudget}
            hitSlop={4}
          >
            <Text style={styles.ctaLine}>Set a budget ›</Text>
          </Pressable>
        )}
      </ContentReveal>
    </View>
  );
});

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    gap: spacing.sm,
    ...shadows.cardElevated,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  eyebrow: {
    fontFamily: fontFamilies.medium,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.7,
    textTransform: "uppercase",
    color: colors.inkFaint,
  },
  monthLabel: {
    fontFamily: fontFamilies.medium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkSoft,
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.sm,
    marginTop: 4,
  },
  heroAmount: {
    flexShrink: 1,
    fontFamily: fontFamilies.bold,
    fontSize: 40,
    lineHeight: 48,
    letterSpacing: -0.8,
    color: colors.accentText,
    fontVariant: ["tabular-nums"],
  },
  heroSuffix: {
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
  },
  // The card's rows below the header, grouped so they can fade in together; same 8 gap as the card.
  body: {
    gap: spacing.sm,
  },
  heroSkeleton: {
    height: 48,
    width: "65%",
    borderRadius: 6,
    marginTop: 4,
  },
  ctaLine: {
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.ink,
  },
  committedLine: {
    fontFamily: fontFamilies.regular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkFaint,
  },
  splitSkeleton: {
    gap: spacing.sm,
  },
  barSkeleton: {
    height: 6,
    borderRadius: radius.full,
  },
  columnsSkeleton: {
    height: HERO_SPLIT_HEIGHT - 6 - spacing.sm,
    borderRadius: 6,
  },
  committedSkeleton: {
    height: HERO_COMMITTED_HEIGHT,
    width: "80%",
    borderRadius: 4,
  },
  ctaSkeleton: {
    height: HERO_CTA_HEIGHT,
    width: "40%",
    borderRadius: 4,
  },
}));
