import { ChevronDown, ChevronUp, Plus } from "lucide-react-native";
import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { SkeletonBlock } from "@/components/ui";
import { fontFamilies, radius, spacing } from "@/constants";
import { triggerHaptic } from "@/lib/haptics/nativeHaptics";
import { createThemedStyles, useTheme } from "@/theme";

import type { Reminder } from "../types";
import { ReminderRow } from "./ReminderRow";

export type RemindersCardData = {
  /** Open reminders, soonest due first (overdue ones lead). */
  open: Reminder[];
  /** Done and dismissed reminders, the most recently closed first. */
  done: Reminder[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  /** The "Done" group is showing its reminders. */
  doneExpanded: boolean;
  onToggleDone: () => void;
};

export type RemindersCardProps = RemindersCardData & {
  /** Start of the current local day, for the due-date wording. */
  today: Date;
  /** Opens the new-reminder form. */
  onAdd: () => void;
  /** Row tap: that reminder's detail screen. */
  onReminderPress: (reminder: Reminder) => void;
};

const SKELETON_ROWS = 2;

/**
 * The Budgets tab's Reminders card: the open reminders as tappable rows (soonest due first), and a
 * collapsed "Done" group of the closed ones. A tap opens the reminder's detail screen.
 */
export const RemindersCard = memo(function RemindersCard({
  today,
  open,
  done,
  isLoading,
  isError,
  onRetry,
  doneExpanded,
  onToggleDone,
  onAdd,
  onReminderPress,
}: RemindersCardProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const isEmpty = !isLoading && !isError && open.length === 0 && done.length === 0;
  const addDisabled = isLoading || isError;

  const renderRow = (reminder: Reminder) => (
    <View key={reminder.id}>
      <View style={styles.divider} />
      <ReminderRow
        reminder={reminder}
        today={today}
        variant="compact"
        onPress={onReminderPress}
      />
    </View>
  );

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.cardHeaderText}>
          <Text style={styles.kicker}>Reminders</Text>
          {isEmpty ? (
            <Text style={styles.hint}>
              Bills to pay and money to collect, with a nudge before they are due.
            </Text>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add reminder"
          accessibilityState={{ disabled: addDisabled }}
          disabled={addDisabled}
          hitSlop={8}
          onPress={() => {
            void triggerHaptic();
            onAdd();
          }}
          style={({ pressed }) => [
            styles.addBtn,
            addDisabled && styles.addBtnDisabled,
            pressed && !addDisabled && styles.addBtnPressed,
          ]}
        >
          <Plus size={14} color={colors.accentText} strokeWidth={2.5} />
          <Text style={styles.addBtnText}>Add</Text>
        </Pressable>
      </View>

      {isError ? (
        <View style={styles.errorBlock}>
          <Text style={styles.error}>Could not load reminders.</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            onPress={onRetry}
            hitSlop={8}
          >
            <Text style={styles.retry}>Try again</Text>
          </Pressable>
        </View>
      ) : isLoading ? (
        Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <View key={i}>
            <View style={styles.divider} />
            <View style={styles.skeletonRow}>
              <SkeletonBlock style={styles.skeletonTile} />
              <View style={styles.skeletonMeta}>
                <SkeletonBlock style={styles.skeletonPrimary} />
                <SkeletonBlock style={styles.skeletonSecondary} />
              </View>
              <SkeletonBlock style={styles.skeletonAmount} />
            </View>
          </View>
        ))
      ) : (
        <>
          {open.map(renderRow)}
          {open.length === 0 && done.length > 0 ? (
            <View>
              <View style={styles.divider} />
              <Text style={styles.caughtUp}>Nothing open right now.</Text>
            </View>
          ) : null}
          {done.length > 0 ? (
            <View>
              <View style={styles.divider} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${doneExpanded ? "Hide" : "Show"} done reminders, ${done.length}`}
                accessibilityState={{ expanded: doneExpanded }}
                onPress={onToggleDone}
                style={({ pressed }) => [styles.doneToggle, pressed && styles.addBtnPressed]}
              >
                <Text style={styles.doneToggleText}>{`Done (${done.length})`}</Text>
                {doneExpanded ? (
                  <ChevronUp size={16} color={colors.inkSoft} strokeWidth={1.75} />
                ) : (
                  <ChevronDown size={16} color={colors.inkSoft} strokeWidth={1.75} />
                )}
              </Pressable>
              {doneExpanded ? done.map(renderRow) : null}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
});

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    overflow: "hidden",
    ...shadows.card,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  cardHeaderText: {
    flex: 1,
    minWidth: 0,
    gap: spacing.xs,
  },
  kicker: {
    fontFamily: fontFamilies.medium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkSoft,
  },
  hint: {
    fontFamily: fontFamilies.regular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkSoft,
  },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    backgroundColor: colors.accentTint,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  addBtnDisabled: {
    opacity: 0.4,
  },
  addBtnPressed: {
    opacity: 0.7,
  },
  addBtnText: {
    fontFamily: fontFamilies.medium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.accentText,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
    marginHorizontal: spacing.lg,
  },
  errorBlock: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.xs,
  },
  error: {
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.danger,
  },
  retry: {
    fontFamily: fontFamilies.medium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.accentText,
  },
  caughtUp: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
  },
  doneToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
    paddingHorizontal: spacing.lg,
  },
  doneToggleText: {
    fontFamily: fontFamilies.medium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
  },
  skeletonRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  skeletonTile: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
  },
  skeletonMeta: {
    flex: 1,
    gap: 6,
  },
  skeletonPrimary: {
    height: 14,
    width: "55%",
    borderRadius: 4,
  },
  skeletonSecondary: {
    height: 11,
    width: "35%",
    borderRadius: 4,
  },
  skeletonAmount: {
    height: 14,
    width: 56,
    borderRadius: 4,
  },
}));
