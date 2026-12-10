import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LayoutChangeEvent } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";

import { SkeletonBlock } from "@/components/ui";
import { radius } from "@/constants/radius";
import { motion, springs } from "@/constants/motion";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { createThemedStyles } from "@/theme";

import { sameOrder } from "../normalizeCardOrder";

import { CardSlotContext } from "./CardSlot";

/**
 * Cards slide to their new place with a spring when the order changes (Done in the Arrange sheet).
 * Only then: the transition is on the wrappers just for the length of a reorder, so cards that grow,
 * appear or collapse while data loads never spring.
 */
const CARD_LAYOUT_TRANSITION = LinearTransition.springify()
  .damping(springs.smooth.damping)
  .stiffness(springs.smooth.stiffness)
  .mass(springs.smooth.mass);

const LOADING_HEIGHTS = [176, 112, 144] as const;

export type OrderedCardsProps<T extends string> = {
  order: readonly T[];
  /**
   * What each card renders. A card that is absent, null or false has no wrapper at all (the
   * screen decided it shows nothing in this state); a card that renders null itself reports it
   * through `useCardSlotEmpty`.
   */
  cards: Partial<Record<T, ReactNode>>;
  /** False while a new device waits for the saved order: the card area shows a loading state. */
  ready?: boolean;
  /** A card's wrapper was laid out: its `y` is measured in the parent (e.g. the scroll content). */
  onCardLayout?: (id: T, event: LayoutChangeEvent) => void;
};

type CardSlotProps = {
  /** The layout transition is on (a reorder is under way). */
  transition: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
  children: ReactNode;
};

/** One wrapper type, with or without the transition, so cards never remount when it is armed or the motion setting flips. */
function CardSlot({ transition, onLayout, children }: CardSlotProps) {
  const styles = useStyles();
  const [empty, setEmpty] = useState(false);
  return (
    <CardSlotContext.Provider value={setEmpty}>
      <Animated.View
        layout={transition ? CARD_LAYOUT_TRANSITION : undefined}
        style={empty ? styles.empty : undefined}
        onLayout={onLayout}
      >
        {children}
      </Animated.View>
    </CardSlotContext.Provider>
  );
}

/**
 * Renders a screen's cards in the user's order, each in a keyed wrapper. When the order changes
 * after the first one is shown, the cards spring to their new places (no animation under reduced
 * motion); other changes in size or presence are instant, except that any layout change in the
 * ~700ms the transition stays armed after a reorder springs too. Renders as siblings, so the
 * parent's `gap` spaces them.
 *
 * A reorder runs in two steps so the transition is in place before anything moves: first the
 * wrappers get the transition while the old order is still shown, then (next frame) the new order
 * is applied; the transition is removed again once the spring has settled.
 */
export function OrderedCards<T extends string>({
  order,
  cards,
  ready = true,
  onCardLayout,
}: OrderedCardsProps<T>) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const [shown, setShown] = useState<readonly T[]>(order);
  const [armed, setArmed] = useState(false);
  const [wasReady, setWasReady] = useState(ready);

  // The first order (mount, or the saved order arriving) is shown as it is, never animated.
  if (wasReady !== ready) {
    setWasReady(ready);
    setShown(order);
  }
  const reordering = ready && wasReady && !sameOrder(shown, order);
  if (reordering && reduceMotion) {
    setShown(order);
  } else if (reordering && !armed) {
    setArmed(true);
  }

  // Armed, old order still on screen: move on to the new one in the next frame. Keyed on the order's
  // contents, not its identity, so a parent re-render does not restart the frame.
  const orderKey = order.join(",");
  const latestOrder = useRef(order);
  useEffect(() => {
    latestOrder.current = order;
  });
  useEffect(() => {
    if (!armed || !reordering || reduceMotion) {
      return;
    }
    const frame = requestAnimationFrame(() => setShown(latestOrder.current));
    return () => cancelAnimationFrame(frame);
  }, [armed, reordering, reduceMotion, orderKey]);

  // New order on screen: switch the transition off once the cards have settled.
  useEffect(() => {
    if (!armed || reordering) {
      return;
    }
    const timer = setTimeout(() => setArmed(false), motion.reorderSettleMs);
    return () => clearTimeout(timer);
  }, [armed, reordering]);

  if (!ready) {
    return (
      <>
        {LOADING_HEIGHTS.map((height) => (
          <SkeletonBlock key={height} style={[styles.loading, { height }]} />
        ))}
      </>
    );
  }

  return (
    <>
      {shown.map((id) => {
        const card = cards[id];
        if (card === undefined || card === null || card === false) {
          return null;
        }
        return (
          <CardSlot
            key={id}
            transition={armed && !reduceMotion}
            onLayout={onCardLayout ? (event) => onCardLayout(id, event) : undefined}
          >
            {card}
          </CardSlot>
        );
      })}
    </>
  );
}

const useStyles = createThemedStyles(() => ({
  empty: {
    display: "none",
  },
  loading: {
    borderRadius: radius.lg,
  },
}));
