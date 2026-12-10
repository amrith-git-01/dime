import { memo } from "react";
import { StyleSheet, View } from "react-native";

import { SkeletonBlock } from "@/components/ui";
import { radius } from "@/constants/radius";
import { spacing } from "@/constants/spacing";
import { createThemedStyles } from "@/theme";

import { heroLoadingHeight, heroLoadingRows } from "./heroLoadingLayout";

/** MonthStatRow: a 13 + 2 + 20 line stack. */
const STAT_ROW_HEIGHT = 35;
/** A section header row (the 26 high "View all" pill) and the gap under it. */
const SECTION_HEADER_HEIGHT = 26;
/** A Top categories row: 46 tile inside the row's own 12 + 12 padding. */
const LIST_ROW_HEIGHT = 70;
const LIST_ROW_COUNT = 3;

type HomeSkeletonProps = {
  /** What is known of the month; the hero block is as tall as the card will be (see `heroLoadingRows`). */
  hasBudget?: boolean;
  committed?: number;
};

/**
 * Home's first paint while the data that decides which cards show is on its way: a hero card, the
 * stat row and one list section, as tall as the real ones, so the cards fade in where these were
 * instead of springing in one by one. Spaced by the parent's `gap`, like the real stack.
 */
export const HomeSkeleton = memo(function HomeSkeleton({
  hasBudget = false,
  committed = 0,
}: HomeSkeletonProps) {
  const styles = useStyles();
  const heroHeight = heroLoadingHeight(heroLoadingRows({ hasBudget, committed }));
  return (
    <View
      style={styles.root}
      accessible
      accessibilityLabel="Loading your month"
      accessibilityState={{ busy: true }}
    >
      <SkeletonBlock style={[styles.hero, { height: heroHeight }]} />
      <View style={styles.statRow}>
        {[0, 1, 2].map((i) => (
          <SkeletonBlock key={i} style={styles.stat} />
        ))}
      </View>
      <View>
        <View style={styles.sectionHeader}>
          <SkeletonBlock style={styles.sectionTitle} />
        </View>
        <View style={styles.listCard}>
          {Array.from({ length: LIST_ROW_COUNT }, (_, i) => (
            <View key={i}>
              {i > 0 && <View style={styles.divider} />}
              <View style={styles.listRow}>
                <SkeletonBlock style={styles.tile} />
                <View style={styles.meta}>
                  <SkeletonBlock style={styles.primary} />
                  <SkeletonBlock style={styles.secondary} />
                </View>
                <SkeletonBlock style={styles.amount} />
              </View>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
});

const useStyles = createThemedStyles(({ colors }) => ({
  root: {
    gap: spacing.xl,
  },
  hero: {
    borderRadius: radius.xl,
  },
  statRow: {
    flexDirection: "row",
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
  },
  stat: {
    flex: 1,
    height: STAT_ROW_HEIGHT,
    borderRadius: 6,
  },
  sectionHeader: {
    height: SECTION_HEADER_HEIGHT,
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  sectionTitle: {
    height: 18,
    width: 120,
    borderRadius: 4,
  },
  listCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
    marginHorizontal: spacing.lg,
  },
  listRow: {
    height: LIST_ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  tile: {
    width: 46,
    height: 46,
    borderRadius: radius.sm,
  },
  meta: {
    flex: 1,
    gap: 6,
  },
  primary: {
    height: 14,
    width: "60%",
    borderRadius: 4,
  },
  secondary: {
    height: 11,
    width: "40%",
    borderRadius: 4,
  },
  amount: {
    height: 14,
    width: 48,
    borderRadius: 4,
  },
}));
