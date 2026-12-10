import type { CategorySpendRowData } from "@/components/categories/CategorySpendBentoRow";
import type { RecurringItem } from "@/features/recurring/types";
import type { Reminder } from "@/features/reminders/types";
import type { UpcomingEntry } from "@/features/reminders/utils/upcomingMerge";
import type { TransactionRow } from "@/features/transactions/types";

export type HomeTopCategoryItem = CategorySpendRowData;

export type HomeBentoContentProps = {
  isError: boolean;
  isPending: boolean;
  /**
   * Something that decides which cards show, or how tall they are, has not answered yet (overview,
   * month summary, upcoming lists, Get started progress, the report list). Home holds its first
   * paint, briefly, until this is false. Absent means nothing is awaited.
   */
  awaitingFirstData?: boolean;

  // Month hero card
  monthLabel: string;
  /** Formatted total spent this month — hero amount. */
  spentMonthDisplay: string;
  hasMonthlyBudget: boolean;
  /** Recurring spend that counts toward the budget (rupees), for the split bar under the hero amount; 0/absent hides it. */
  monthFixedSpent?: number;
  /** Flexible spend this month (rupees). */
  monthFlexibleSpent?: number;
  /** Budget left, SIGNED (negative = over, shown as "X over"); null without a budget. The server's figure. */
  monthBudgetLeft?: number | null;
  /** Fixed spend outside the budget (rent, EMI), in rupees; 0/absent hides the line. */
  monthCommitted?: number;

  // Stat row
  netDisplay: string;
  netValue: number;
  incomeValue: number;
  spentMonthValue: number;
  /** Month credits — Income cell on MonthStatRow. */
  creditedDisplay: string;

  // Sections
  topCategories: HomeTopCategoryItem[];
  monthlyBudgetAmount: number;
  recentTransactions: TransactionRow[];
  showRecentEmpty: boolean;
  incomePending: boolean;

  // Upcoming recurring income / bills and open reminders (next 30 days, overdue reminders too); empty hides the card
  upcomingEntries: UpcomingEntry[];
  upcomingToday: Date;
  onUpcomingPress: (item: RecurringItem) => void;
  onReminderPress: (reminder: Reminder) => void;
  /** Header "See all": the Recurring section of Budgets. */
  onSeeAllUpcoming: () => void;
  /** Header "+": the new-reminder form. */
  onAddReminder: () => void;

  /** "Updated 3 hours ago" while offline (from the home query's last successful fetch); null online. */
  updatedLabel: string | null;

  // Navigation
  onNavigateBudgets: () => void;
  onNavigateTransactions: () => void;
  onAddMonthlyBudget: () => void;
  onCategoryPress: (item: HomeTopCategoryItem) => void;
  onTransactionPress: (tx: TransactionRow) => void;
  onManualAdd: () => void;
  onReceipt: () => void;
  onVoice: () => void;
  /** "Get started" checklist rows that open a feature Home has no other button for. */
  onAddRecurring: () => void;
  onAskAi: () => void;

  // Unused in new design (kept for compat during migration)
  last7DaysSpend: { date: string; total: number }[];
  debitedDisplay: string;
};
