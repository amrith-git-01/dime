/** `GET /api/v1/me/onboarding-progress`: what the user has done, computed from their data. */
export type OnboardingProgress = {
  first_expense: boolean;
  voice_or_scan: boolean;
  budget: boolean;
  recurring: boolean;
  asked_ai: boolean;
};

/** Rows of the Home "Get started" checklist. */
export type ChecklistItemId =
  | "firstExpense"
  | "voiceOrScan"
  | "budget"
  | "recurring"
  | "widget"
  | "askAi";
