import { Plus } from "lucide-react-native";
import { View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { CategoryLucideIcon } from "@/components/categories/CategoryLucideIcon";
import { radius, withAlpha } from "@/constants";
import { createThemedStyles, useTheme } from "@/theme";

import {
  REEL_CATEGORIES,
  ReelPayeeRow,
  ReelText,
  type ReelSceneProps,
} from "../ReelParts";
import { reelCurrencySymbol, REEL_DECIMALS } from "../reelCurrency";
import { easeOut, easeOutBack, quantizedCount, seg } from "../reelMotion";
import {
  formatStoryAmount,
  MONTH_TOTAL,
  MONTH_TOTAL_BEFORE_QUICK_ADD,
  REEL_MONEY,
  REEL_PAYEES,
} from "../reelStory";
import { ROW_HEIGHT, useReelStyles } from "../reelStyles";
import { useClockValue } from "@/hooks/useClockValue";

// The amount is typed like a keypad: in minor units, so 4.80 reads 0.04, 0.48, 4.80.
const ENTRY_MINOR_UNITS = 10 ** REEL_DECIMALS[REEL_MONEY.currency];
const ENTRY_DIGITS = String(
  Math.round(REEL_PAYEES.coffee.amount * ENTRY_MINOR_UNITS),
);
const START_TOTAL = MONTH_TOTAL_BEFORE_QUICK_ADD;
const FINAL_TOTAL = MONTH_TOTAL;

// "+" is pressed, the entry slides in and its amount is typed, the category lands, the total
// counts up. Animations are done by ~3.3 s; the rest is the hold.
const PRESS_START = 250;
const PRESS_END = 600;
const SLOT_START = 600;
const SLOT_END = 1200;
const TYPE_STEP_MS = 200;
const TYPE_START = 1250;
const TITLE_START = 1900;
const TITLE_END = 2200;
const CHIP_START = 2250;
const CHIP_END = 2700;
const COUNT_START = 2500;
const COUNT_END = 3300;

/** The counted total, in about 30 steps: the text is React state, so it must not change every frame. */
function readTotal(ms: number): number {
  "worklet";
  const eased = easeOut(seg(ms, COUNT_START, COUNT_END));
  return Math.round(
    START_TOTAL + quantizedCount(FINAL_TOTAL - START_TOTAL, eased),
  );
}

function readTypedDigits(ms: number): number {
  "worklet";
  if (ms < TYPE_START) {
    return 0;
  }
  return Math.min(
    ENTRY_DIGITS.length,
    1 + Math.floor((ms - TYPE_START) / TYPE_STEP_MS),
  );
}

/** Scene 3: tap "+", type an amount, the entry lands in the list and the month total counts up. */
export function QuickAddScene({ clock, initialMs }: ReelSceneProps) {
  const styles = useReelStyles();
  const local = useStyles();
  const { colors } = useTheme();
  const food = REEL_CATEGORIES.food;

  const total = useClockValue(clock, readTotal, initialMs);
  const typed = useClockValue(clock, readTypedDigits, initialMs);

  const plusStyle = useAnimatedStyle(() => {
    const ms = clock.value;
    const down = easeOut(seg(ms, PRESS_START, PRESS_START + 110));
    const up = easeOutBack(seg(ms, PRESS_START + 110, PRESS_END));
    return { transform: [{ scale: 1 - 0.14 * down + 0.14 * up }] };
  });
  const rippleStyle = useAnimatedStyle(() => {
    const p = easeOut(seg(clock.value, PRESS_START, PRESS_END + 200));
    return {
      opacity: p === 0 || p === 1 ? 0 : 0.9 * (1 - p),
      transform: [{ scale: 1 + p * 0.8 }],
    };
  });
  // The new row's slot is always one row tall; the whole stack slides down into view (a
  // transform) instead of the slot growing (a layout pass every frame). The list clips what is above.
  const stackStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY:
          (easeOut(seg(clock.value, SLOT_START, SLOT_END)) - 1) * ROW_HEIGHT,
      },
    ],
  }));
  const entryStyle = useAnimatedStyle(() => {
    const p = easeOut(seg(clock.value, SLOT_START, SLOT_END));
    return { opacity: p, transform: [{ translateY: (p - 1) * 24 }] };
  });
  const plusGlyphStyle = useAnimatedStyle(() => ({
    opacity: 1 - seg(clock.value, TITLE_START, TITLE_END),
  }));
  const categoryGlyphStyle = useAnimatedStyle(() => ({
    opacity: seg(clock.value, TITLE_START, TITLE_END),
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: seg(clock.value, TITLE_START, TITLE_END),
  }));
  const chipStyle = useAnimatedStyle(() => {
    const p = seg(clock.value, CHIP_START, CHIP_END);
    return {
      opacity: Math.min(1, p * 3),
      transform: [{ scale: 0.4 + easeOutBack(p) * 0.6 }],
    };
  });

  const amountLabel =
    typed === 0
      ? reelCurrencySymbol(REEL_MONEY.currency)
      : formatStoryAmount(
          Number(ENTRY_DIGITS.slice(0, typed)) / ENTRY_MINOR_UNITS,
        );

  return (
    <View style={styles.scene}>
      <View style={local.headerRow}>
        <View style={styles.header}>
          <ReelText style={styles.headerLabel}>This month</ReelText>
          <ReelText style={styles.headerTotal}>
            {formatStoryAmount(total, { whole: true })}
          </ReelText>
        </View>
        <View style={local.plusWrap}>
          <Animated.View style={[local.ripple, rippleStyle]} />
          <Animated.View style={[local.plusButton, plusStyle]}>
            <Plus size={18} color={colors.onAccent} strokeWidth={2.4} />
          </Animated.View>
        </View>
      </View>

      <View style={styles.list}>
        <Animated.View style={stackStyle}>
          <View style={styles.slot}>
            <Animated.View style={[styles.entry, entryStyle]}>
              <View style={[styles.tile, styles.tileEntry]}>
                <Animated.View style={[styles.tileGlyph, plusGlyphStyle]}>
                  <Plus size={18} color={colors.inkSoft} strokeWidth={2} />
                </Animated.View>
                <Animated.View
                  style={[
                    styles.tileGlyph,
                    { backgroundColor: withAlpha(food.color, colors.categoryTileAlpha) },
                    categoryGlyphStyle,
                  ]}
                >
                  <CategoryLucideIcon
                    iconName={food.icon_name}
                    color={food.color}
                    size={18}
                    strokeWidth={2}
                  />
                </Animated.View>
              </View>
              <View style={styles.rowText}>
                <Animated.View style={titleStyle}>
                  <ReelText style={styles.rowTitle}>{REEL_PAYEES.coffee.title}</ReelText>
                </Animated.View>
                <Animated.View style={[styles.chip, chipStyle]}>
                  <ReelText style={styles.chipText}>{food.name}</ReelText>
                </Animated.View>
              </View>
              <ReelText style={styles.rowAmount}>{amountLabel}</ReelText>
            </Animated.View>
          </View>

          {/* Newest first: the rows the Voice and Receipt scenes added. */}
          <ReelPayeeRow payee={REEL_PAYEES.bakery} />
          <ReelPayeeRow payee={REEL_PAYEES.lunch} />
          <ReelPayeeRow payee={REEL_PAYEES.taxi} />
        </Animated.View>
      </View>
    </View>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  plusWrap: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  plusButton: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
  },
  ripple: {
    position: "absolute",
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.accentHeat2,
  },
}));
