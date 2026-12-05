import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Coins,
  Repeat,
  RotateCcw,
  SkipForward,
  Smartphone,
  Trash2,
} from "lucide-react-native";
import { memo, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { Button, ProgressBar, SkeletonBlock } from "@/components/ui";
import { fontFamilies, radius, spacing } from "@/constants";
import { createThemedStyles, useTheme } from "@/theme";
import { formatInrAmount } from "@/utils/currency";

import type { Reminder, ReminderSuggestedMatch } from "../types";
import { canNudge, canPayNow } from "../utils/reminderActions";
import { formatCadenceLabel } from "../utils/reminderDates";
import { detailProgress, detailStatus, suggestionLine } from "../utils/reminderDetail";
import {
  counterpartyPhrase,
  markDoneLabel,
  payLimitHint,
} from "../utils/reminderLabels";

export type ReminderDetailContentProps = {
  reminder: Reminder;
  /** Start of the current local day, for the due-date wording. */
  today: Date;
  /** An action on this reminder is running: every button is disabled. */
  busy: boolean;
  /** The "Looks paid" suggestion still on offer (null once hidden with "Not this one", or when there is none). */
  match: ReminderSuggestedMatch | null;
  onHideMatch: () => void;
  /** `transactionId` set: the suggestion was accepted. */
  onMarkDone: (reminder: Reminder, transactionId?: string) => void;
  onPartPayment: (reminder: Reminder) => void;
  onNudge: (reminder: Reminder) => void;
  onPayNow: (reminder: Reminder) => void;
  onSkip: (reminder: Reminder) => void;
  onReopen: (reminder: Reminder) => void;
  onDeletePress: (reminder: Reminder) => void;
};

type ActionTileProps = {
  label: string;
  icon: ReactNode;
  disabled: boolean;
  onPress: () => void;
};

/** One of the equal-width secondary actions: an icon over its label, 64pt tall. */
function ActionTile({ label, icon, disabled, onPress }: ActionTileProps) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        disabled && styles.dimmed,
        pressed && !disabled && styles.pressed,
      ]}
    >
      {icon}
      <Text style={styles.tileLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * A reminder, laid out for one decision: the hero (who, how much, when), how far a part payment got, the
 * "Looks paid" suggestion, one primary action, the secondary actions in an even row, and a quiet delete.
 */
export const ReminderDetailContent = memo(function ReminderDetailContent({
  reminder,
  today,
  busy,
  match,
  onHideMatch,
  onMarkDone,
  onPartPayment,
  onNudge,
  onPayNow,
  onSkip,
  onReopen,
  onDeletePress,
}: ReminderDetailContentProps) {
  const { colors } = useTheme();
  const styles = useStyles();

  const isOpen = reminder.status === "open";
  const isReceive = reminder.direction === "receive";
  const Icon = isReceive ? ArrowDownLeft : ArrowUpRight;
  const status = detailStatus(reminder, today);
  const overdue = status.tone === "overdue";
  const repeats = reminder.cadence !== "none";
  const who = counterpartyPhrase(reminder);
  const progress = isOpen ? detailProgress(reminder) : null;
  const limitHint = payLimitHint(reminder);
  const label = markDoneLabel(reminder);

  const showNudge = canNudge(reminder);
  const showPayNow = canPayNow(reminder);
  const showPart = isOpen && reminder.amount !== null;
  const showSkip = isOpen && repeats;
  const iconColor = colors.accentText;

  return (
    <View style={styles.root}>
      <View style={[styles.hero, !isOpen && styles.heroClosed]}>
        <View style={styles.heroTop}>
          <View style={[styles.heroTile, overdue && styles.heroTileOverdue]}>
            <Icon
              size={22}
              strokeWidth={1.75}
              color={overdue ? colors.danger : colors.inkSoft}
            />
          </View>
          <View style={styles.heroMeta}>
            <Text style={styles.title} numberOfLines={3} accessibilityRole="header">
              {reminder.title}
            </Text>
            {who ? (
              <Text style={styles.who} numberOfLines={1}>
                {who}
              </Text>
            ) : null}
          </View>
        </View>

        {reminder.amount !== null ? (
          <Text
            style={[styles.amount, isReceive ? styles.credit : styles.debit]}
            accessibilityLabel={`${formatInrAmount(reminder.amount)} ${isReceive ? "to receive" : "to pay"}`}
          >
            {formatInrAmount(reminder.amount, {
              signed: true,
              type: isReceive ? "credit" : "debit",
            })}
          </Text>
        ) : null}

        <View style={styles.statusRow}>
          {status.text ? (
            <Text
              style={[styles.status, overdue && styles.statusOverdue]}
              accessibilityLiveRegion="polite"
            >
              {status.text}
            </Text>
          ) : null}
          {repeats ? (
            <View style={styles.badge}>
              <Repeat size={12} strokeWidth={2} color={colors.inkSoft} />
              <Text style={styles.badgeText}>
                {`Repeats ${formatCadenceLabel(reminder.cadence).toLowerCase()}`}
              </Text>
            </View>
          ) : null}
        </View>

        {progress ? (
          <View style={styles.progress}>
            <ProgressBar
              progress={progress.fraction}
              height={6}
              backgroundColor={colors.surfaceSunken}
              fillColor={isReceive ? colors.success : colors.accent}
            />
            <Text style={styles.progressLabel}>{progress.label}</Text>
          </View>
        ) : null}
      </View>

      {isOpen ? (
        <>
          {match ? (
            <View style={styles.match}>
              <View style={styles.matchText}>
                <Text style={styles.matchLabel}>
                  {isReceive ? "Looks like this was received" : "Looks like this was paid"}
                </Text>
                <Text style={styles.matchDetail}>{suggestionLine(reminder, match, today)}</Text>
              </View>
              <Button
                title="Yes, that's it"
                disabled={busy}
                onPress={() => onMarkDone(reminder, match.transaction_id)}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Not this one"
                onPress={onHideMatch}
                style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}
              >
                <Text style={styles.matchDismiss}>Not this one</Text>
              </Pressable>
            </View>
          ) : null}

          <Button
            title={match ? `${label} without a match` : label}
            variant={match ? "secondary" : "primary"}
            disabled={busy}
            onPress={() => onMarkDone(reminder)}
          />

          {showPart || showNudge || showPayNow || showSkip ? (
            <View style={styles.tiles}>
              {showPart ? (
                <ActionTile
                  label="Part payment"
                  disabled={busy}
                  icon={<Coins size={20} strokeWidth={1.75} color={iconColor} />}
                  onPress={() => onPartPayment(reminder)}
                />
              ) : null}
              {showNudge ? (
                <ActionTile
                  label="Nudge"
                  disabled={busy}
                  icon={<Bell size={20} strokeWidth={1.75} color={iconColor} />}
                  onPress={() => onNudge(reminder)}
                />
              ) : null}
              {showPayNow ? (
                <ActionTile
                  label="Pay now"
                  disabled={busy}
                  icon={<Smartphone size={20} strokeWidth={1.75} color={iconColor} />}
                  onPress={() => onPayNow(reminder)}
                />
              ) : null}
              {showSkip ? (
                <ActionTile
                  label="Skip"
                  disabled={busy}
                  icon={<SkipForward size={20} strokeWidth={1.75} color={iconColor} />}
                  onPress={() => onSkip(reminder)}
                />
              ) : null}
            </View>
          ) : null}

          {limitHint ? (
            <Text style={styles.hint} accessibilityLiveRegion="polite">
              {limitHint}
            </Text>
          ) : null}
        </>
      ) : (
        <Button
          title="Reopen"
          variant="secondary"
          disabled={busy}
          leadingIcon={<RotateCcw size={16} strokeWidth={2} color={colors.ink} />}
          onPress={() => onReopen(reminder)}
        />
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Delete reminder"
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        onPress={() => onDeletePress(reminder)}
        style={({ pressed }) => [
          styles.delete,
          busy && styles.dimmed,
          pressed && !busy && styles.pressed,
        ]}
      >
        <Trash2 size={16} strokeWidth={1.75} color={colors.danger} />
        <Text style={styles.deleteText}>Delete reminder</Text>
      </Pressable>
    </View>
  );
});

/** Stands in for the detail while the reminder loads. */
export function ReminderDetailSkeleton() {
  const styles = useStyles();
  return (
    <View style={styles.root}>
      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <SkeletonBlock style={styles.skeletonTile} />
          <View style={styles.heroMeta}>
            <SkeletonBlock style={styles.skeletonTitle} />
            <SkeletonBlock style={styles.skeletonWho} />
          </View>
        </View>
        <SkeletonBlock style={styles.skeletonAmount} />
        <SkeletonBlock style={styles.skeletonStatus} />
      </View>
      <SkeletonBlock style={styles.skeletonButton} />
    </View>
  );
}

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  root: {
    gap: spacing.lg,
  },
  hero: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.card,
  },
  heroClosed: {
    opacity: 0.85,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  heroTile: {
    width: 48,
    height: 48,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    backgroundColor: colors.surfaceSunken,
  },
  heroTileOverdue: {
    backgroundColor: colors.dangerTint,
  },
  heroMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 18,
    lineHeight: 24,
    color: colors.ink,
  },
  who: {
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
  },
  amount: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 32,
    lineHeight: 40,
    letterSpacing: -0.5,
    fontVariant: ["tabular-nums"],
  },
  credit: {
    color: colors.success,
  },
  debit: {
    color: colors.danger,
  },
  statusRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  status: {
    fontFamily: fontFamilies.medium,
    fontSize: 14,
    lineHeight: 20,
    color: colors.ink,
  },
  statusOverdue: {
    color: colors.danger,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceSunken,
  },
  badgeText: {
    fontFamily: fontFamilies.medium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkSoft,
  },
  progress: {
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  progressLabel: {
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
    fontVariant: ["tabular-nums"],
  },
  match: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.accentTint,
  },
  matchText: {
    gap: 2,
  },
  matchLabel: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 13,
    lineHeight: 18,
    color: colors.accentText,
  },
  matchDetail: {
    fontFamily: fontFamilies.medium,
    fontSize: 15,
    lineHeight: 21,
    color: colors.ink,
  },
  textButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  matchDismiss: {
    fontFamily: fontFamilies.medium,
    fontSize: 14,
    lineHeight: 20,
    color: colors.accentText,
  },
  tiles: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  tile: {
    flex: 1,
    minWidth: 0,
    minHeight: 64,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  dimmed: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.7,
  },
  tileLabel: {
    fontFamily: fontFamilies.medium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.ink,
  },
  hint: {
    fontFamily: fontFamilies.regular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkSoft,
  },
  delete: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    minHeight: 44,
  },
  deleteText: {
    fontFamily: fontFamilies.medium,
    fontSize: 14,
    lineHeight: 20,
    color: colors.danger,
  },
  skeletonTile: {
    width: 48,
    height: 48,
    borderRadius: radius.full,
  },
  skeletonTitle: {
    height: 16,
    width: "60%",
    borderRadius: 4,
  },
  skeletonWho: {
    height: 12,
    width: "35%",
    borderRadius: 4,
  },
  skeletonAmount: {
    height: 32,
    width: 150,
    borderRadius: 6,
  },
  skeletonStatus: {
    height: 14,
    width: 110,
    borderRadius: 4,
  },
  skeletonButton: {
    height: 52,
    borderRadius: radius.full,
  },
}));
