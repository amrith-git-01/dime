import type { NavigatorScreenParams } from "@react-navigation/native";

import type { RecurringItem, RecurringKind } from "@/features/recurring/types";
import type { Reminder } from "@/features/reminders/types";
import type { TransactionRow } from "@/features/transactions/types";
import type { MonthListKind } from "@/features/transactions/utils/monthListFilter";

export type TransactionsTabParams = {
  mode?: "calendar" | "list";
  year?: number;
  monthIndex0?: number;
  kind?: MonthListKind;
  categoryId?: string;
  payee?: string;
};

export type BudgetsScrollTarget = "recurring" | "categories";

export type BudgetsTabParams = {
  recurringKind?: RecurringKind;
  scrollTo?: BudgetsScrollTarget;
};

export type MainTabParamList = {
  Home: undefined;
  /**
   * `mode: "list"` opens the list view (the default is the calendar), seeded with the month and
   * optional filters; they only seed it and the user can change all of them. `payee` is a text search.
   */
  Transactions: TransactionsTabParams | undefined;
  /**
   * `scrollTo`: scroll to the Recurring or "All categories" section and show the current month
   * (from Home). `recurringKind` is the older form of `scrollTo: "recurring"` and still works.
   */
  Budgets: BudgetsTabParams | undefined;
  Insights: undefined;
};

/** What a region picker page chooses between. */
export type RegionPickerKind = "country" | "currency" | "timeZone";

/** The form a picker page returns to (it is a screen of the same stack). */
export type RegionPickerOrigin = "ProfileSetup" | "SettingsAccount";

export type RegionPickerParams = {
  kind: RegionPickerKind;
  /** The current value (country code, currency code, zone id): its row is checked and shown first. */
  selected: string;
  origin: RegionPickerOrigin;
};

/** A choice handed back to the form that opened the picker; the form applies it once and clears it. */
export type RegionPick = {
  kind: RegionPickerKind;
  value: string;
  /** Tells two picks of the same value apart, so each one is applied. */
  nonce: number;
};

/** Params of the screens that host the region fields (profile setup, Settings -> Account). */
export type RegionReturnParams = { regionPick?: RegionPick } | undefined;

export type MainStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  Settings: undefined;
  SettingsAccount: RegionReturnParams;
  SettingsEmail: undefined;
  SettingsFeedback: undefined;
  SettingsHaptic: undefined;
  SettingsAppearance: undefined;
  SettingsGlossary: undefined;
  SettingsPermissions: undefined;
  SettingsNotifications: undefined;
  SettingsTours: undefined;
  SettingsBrokeReports: undefined;
  Notifications: undefined;
  /** Country / Currency / Time zone list, opened from Settings -> Account; returns the choice to it. */
  RegionPicker: RegionPickerParams;
  /** `periodKey`: `YYYY-MM` of a stored Broke Report. */
  BrokeReport: { periodKey: string };
  /** `highlightId`: a reminder to scroll to and tint (from a notification or Home). */
  Reminders: { highlightId?: string } | undefined;
  /** One reminder, with everything to do with it (from the Budgets card, Home's Upcoming card and notifications). */
  ReminderDetail: { reminderId: string };
  /** When reminders fire, quiet hours, My UPI ID (from the Reminders list, the nudge prompt and the Settings hub). */
  ReminderSettings: undefined;
  /** `reminder`: the one to edit; omit to add a new one. */
  ReminderEditor: { reminder?: Reminder };
  ManualAddTransaction:
    | {
        /** `yyyy-MM-dd` day the new transaction is dated to (a past day opens at 12:00). */
        presetDate?: string;
        /** Open with the amount keypad focused (quick add from the home-screen widget). */
        focusAmount?: boolean;
        createdCategoryId?: string;
        createdCategoryName?: string;
        /** A payee to start with (what a capture read). */
        presetPayee?: string;
        /** A note to start with (a foreign-currency capture says what it read: the rupee amount is still to be typed). */
        presetNote?: string;
      }
    | undefined;
  EditTransaction: {
    transaction?: TransactionRow;
    createdCategoryId?: string;
    createdCategoryName?: string;
  };
  CreateCustomCategory:
    | { origin?: "budget" | "manual-add" | "edit-transaction" }
    | undefined;
  EditCategory: { categoryId: string };
  EditMonthlyBudget:
    | {
        mode?: "create" | "edit";
        selectedYear?: number;
        selectedMonthIndex0?: number;
      }
    | undefined;
  /** `openPaidBack`: open the "Paid back" picker at once (after saving money received from a person). */
  TransactionDetail: { transaction: TransactionRow; openPaidBack?: boolean };
  RecurringEditor: { kind: RecurringKind; item?: RecurringItem };
  TransactionsList:
    | {
        filter: "day";
        year: number;
        monthIndex0: number;
        dayKey: string;
      }
    | {
        filter: "payee";
        year: number;
        monthIndex0: number;
        /** Exact counterparty_normalized from the database (preferred). */
        payeeId: string;
        /** @deprecated Alias for payeeId — kept for older deep links. */
        payeeKey?: string;
        payeeKeysTop: string[];
        payeeDisplayName: string;
        /** `credit` lists what a payer sent you (Who paid you); defaults to `debit`. */
        direction?: "debit" | "credit";
        fromIso?: string;
        toIso?: string;
      }
    | {
        filter: "category";
        year: number;
        monthIndex0: number;
        categoryId: string;
        categoryDisplayName: string;
        fromIso?: string;
        toIso?: string;
      }
    | {
        /** Every transaction a recurring item posted, all time (no month). */
        filter: "recurring";
        recurringItemId: string;
        recurringDisplayName: string;
        kind: RecurringKind;
      };
  InsightsMonthCompare: {
    monthA: {
      year: number;
      monthIndex0: number;
      label: string;
    };
    monthB: {
      year: number;
      monthIndex0: number;
      label: string;
    };
  };
};

export type RootStackParamList = {
  Bootstrapping: undefined;
  BootstrapRetry: undefined;
  Auth: undefined;
  ProfileSetup: RegionReturnParams;
  /** Country / Currency / Time zone list, opened from profile setup; returns the choice to it. */
  RegionPicker: RegionPickerParams;
  Main: NavigatorScreenParams<MainStackParamList>;
};

declare global {
  namespace ReactNavigation {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
