# Dime mobile app: frontend flows audit (read-only discovery)

Repo: `C:\Dime\frontend` (HEAD `4394f94`, branch main). Date: 2026-12-05.
Method: Glob/Grep/Read over `src/navigation`, `src/screens`, `src/features`, `src/components`, `src/lib/api`, `src/lib/auth`. Handover docs read: `C:\Dime\docs\HANDOVER-ONBOARDING.md`, `HANDOVER-REMINDERS.md`, `HANDOVER-BROKE-REPORT.md`.
Code graph: `graphify` is on PATH but there is no `graphify-out/` in the repo. Not built (it writes cache into the repo, which this audit does not do), so all "who calls X" answers below are Grep-based.
No repo file was edited. Confirmed = read in source at the cited line. Suspected = needs a device, a server check, or a runtime check.

## 1. Screen inventory

Root routing: `src/navigation/RootNavigator.tsx:93-107` (Bootstrapping, Auth, ProfileSetup, Main). Routes typed in `src/navigation/types.ts:24-158`.

| Route | Screen file | Purpose | Feature modules (direct imports) | API endpoints called |
|---|---|---|---|---|
| Bootstrapping | `navigation/RootNavigator.tsx:35-43` | Neutral spinner while the profile check runs | profile, auth stores | GET `/api/v1/me` |
| Auth | `screens/auth/AuthScreen.tsx` | Welcome reel + "Continue with Google" | auth, onboarding | POST `/api/v1/auth/google` (`lib/auth/session.ts:132`) |
| ProfileSetup | `screens/onboarding/ProfileSetupScreen.tsx` | Username, avatar, then goal and optional monthly budget | auth, budgets, onboarding, profile | PUT `/api/v1/me/profile`; POST `/api/v1/profile/avatar/from-url` (`lib/api/uploadProfileAvatar.ts:24`); PATCH `/api/v1/budget` |
| MainTabs / Home | `screens/home/HomeScreen.tsx` | Month overview, upcoming, recent, get-started card | budgets, home, outbox, recurring, reminders, transactions | GET `/api/v1/transactions/home`, `/transactions/month-summary`, `/budget`, `/recurring/month`, `/reminders`, `/me/onboarding-progress`, `/notifications/unread-count`, `/reports` |
| MainTabs / Transactions | `screens/transactions/TransactionsScreen.tsx` (calendar and list) | Browse, filter, search | categories, outbox, payees, recurring, transactions | GET `/api/v1/transactions`, `/transactions/month-summary`, `/transactions/scheduled`, `/categories`, `/payees/suggestions` |
| MainTabs / Budgets | `screens/budget/BudgetScreen.tsx` | Monthly budget, category limits, recurring, reminders card | budgets, categories, recurring, reminders, transactions | GET `/api/v1/budget`, `/budget/categories`, `/limits`, `/transactions/month-summary`, `/recurring` |
| MainTabs / Insights | `screens/analytics/AnalyticsScreen.tsx` | Month insights and charts | analytics, budgets, recurring, transactions, brokeReport | GET `/api/v1/transactions/month-insights` (`features/analytics/api/fetchMonthInsights.ts:11`), `/transactions/month-summary`, `/recurring/month` |
| Dime AI overlay | `features/agent/components/AgentChatOverlay.tsx` (mounted from `navigation/MainTabNavigator.tsx`) | Chat with the agent, feedback | agent | POST `/api/v1/agent/chat` (SSE, `features/agent/api/agentApi.ts:24,67`), POST `/api/v1/agent/feedback` (`:25,276`) |
| Settings (hub) | `screens/settings/SettingsScreen.tsx` | Hub: account hero, sections, Sign out | settings, appTour, auth, brokeReport, limits | GET `/api/v1/me` via `hooks/useUserProfile.ts:27` |
| SettingsAccount | `screens/settings/SettingsAccountScreen.tsx` | Display name, email (read-only), avatar | settings, profile | PUT `/api/v1/me/profile`; POST `/api/v1/profile/avatar` (`lib/api/uploadProfileAvatar.ts:44`) |
| SettingsAppearance / Haptic / Glossary / Permissions / Tours | `screens/settings/Settings{Appearance,Haptic,Glossary,Permissions,Tours}Screen.tsx` | Device preferences, help, tour replay | settings, appTour | none (local MMKV and stores) |
| SettingsNotifications | `screens/settings/SettingsNotificationsScreen.tsx` | Push, daily reminder, budget alerts, reminder defaults | settings, notifications | GET/PATCH `/api/v1/me/settings`; PUT/DELETE `/api/v1/me/push-token` (`features/settings/api/pushTokenApi.ts:4,15`) |
| SettingsEmail | `screens/settings/SettingsEmailScreen.tsx` | Weekly and monthly summary emails | settings | GET/PATCH `/api/v1/me/settings` |
| SettingsFeedback | `screens/settings/SettingsFeedbackScreen.tsx` | Send feedback | settings | POST `/api/v1/feedback` (`features/settings/api/feedbackApi.ts:8`) |
| SettingsBrokeReports | `screens/settings/SettingsBrokeReportsScreen.tsx` | List of past monthly reports, sample | brokeReport | GET `/api/v1/reports` (`features/brokeReport/api/reportsApi.ts:270`) |
| Notifications | `screens/notifications/NotificationsScreen.tsx` | Inbox with filter tabs, mark read, swipe delete | notifications, toast | GET `/api/v1/notifications`; PATCH `/notifications/:id/read`; DELETE `/notifications/:id`; GET `/notifications/unread-count` |
| BrokeReport | `screens/brokeReport/BrokeReportScreen.tsx` | Story player for one month | brokeReport, settings | GET `/api/v1/reports/:periodKey`; POST `/reports/:periodKey/viewed` |
| ManualAddTransaction | `screens/transactions/ManualAddTransactionScreen.tsx` | Add expense or income by hand | categories, outbox, payees, recurring, transactions, toast | POST `/api/v1/transactions` (`submitTransactionApi.ts:306`); GET `/categories`, `/payees/suggestions`, `/brands/search` |
| EditTransaction | `screens/transactions/EditTransactionScreen.tsx` | Edit a transaction | categories, outbox, payees, recurring, transactions | PATCH `/api/v1/transactions/:id` (`transactionsApi.ts:143`) |
| TransactionDetail | `screens/transactions/TransactionDetailScreen.tsx` | Detail, receipt, paid-back links, mark reviewed, delete | categories, outbox, payees, recurring, transactions | GET `/transactions/:id`; DELETE `/transactions/:id` (`:156`); POST `/transactions/:id/restore` (`:170`); GET `/transactions/:id/offsets`, `/payback-candidates`; POST/DELETE `/transactions/offsets[/:id]` |
| TransactionsList | `screens/transactions/TransactionsListScreen.tsx` | Filtered list (day, payee, category, recurring) | same as above | GET `/api/v1/transactions` (`transactionsApi.ts:54`) with filter params |
| InsightsMonthCompare | `screens/analytics/InsightsMonthCompareScreen.tsx` | Two months side by side | analytics, budgets, recurring, transactions | GET `/transactions/month-insights` |
| CreateCustomCategory | `screens/categories/CreateCustomCategoryScreen.tsx` | New custom category (max 40 chars) | budgets, categories, toast | POST `/api/v1/categories` (`categoriesApi.ts:23`) |
| EditCategory | `screens/categories/EditCategoryScreen.tsx` | Rename, budget, delete with impact sheet | budgets, categories, toast | PATCH `/categories/:id`; GET `/categories/:id/delete-impact`; DELETE `/categories/:id`; PUT/DELETE `/budget/categories/:id` |
| EditMonthlyBudget | `screens/budget/EditMonthlyBudgetScreen.tsx` | Monthly total and per-category limits | budgets, categories, recurring, reminders, settings, transactions | PATCH `/api/v1/budget`; PUT/DELETE `/budget/categories/:id` |
| RecurringEditor | `screens/recurring/RecurringEditorScreen.tsx` | Recurring income or expense (name max 80) | recurring | POST/PATCH/DELETE `/api/v1/recurring[/:id]`; POST `/recurring/:id/link` |
| Reminders | `screens/reminders/RemindersScreen.tsx` | Open and done reminders | reminders, settings, toast | GET `/api/v1/reminders` (`features/reminders/api/remindersApi.ts:146`) |
| ReminderDetail | `screens/reminders/ReminderDetailScreen.tsx` | One reminder: pay, partial, skip, delete | reminders, settings, toast | POST `/reminders/:id/complete` (`:187`), `/skip` (`:193`); DELETE `/reminders/:id` (`:166`) |
| ReminderEditor | `screens/reminders/ReminderEditorScreen.tsx` | Create or edit reminder | reminders, settings, toast | POST `/api/v1/reminders` (`:153`); PATCH `/reminders/:id` (`:161`) |
| ReminderSettings | `screens/reminders/ReminderSettingsScreen.tsx` | When reminders fire, quiet hours, UPI ID | reminders, settings, toast | GET/PATCH `/api/v1/me/settings` |

Non-route surfaces that call the API: receipt and voice upload (`features/transactions/api/submitTransactionApi.ts:47,375,385`, multipart, Idempotency-Key, outbox-backed); job poll GET `/api/v1/ingest/jobs/:id` (`features/widgetActions/api/ingestJobApi.ts:40`); realtime WebSocket `/api/v1/realtime` (`lib/realtime/realtimeClient.ts`); auth refresh and sign-out (`lib/auth/session.ts:149,254`); category budgets, limits and payees as in the table above.

Not present anywhere in src or api: account deletion, data export, privacy policy or terms (see F-01 to F-03).

## 2. Journey walkthrough

**Fresh install → Welcome.** `RootNavigator.tsx:93-107` shows Bootstrapping until the profile resolves, then Auth. AuthScreen has a looping feature reel (`AuthScreen.tsx:57-64`) and a single Google button. Loading: the button shows "Signing in" (`AuthScreen.tsx:97`). Error: `model.googleError` text (`AuthScreen.tsx:91-93`). Missing: no privacy or terms links (F-02). `useGoogleSignIn.ts:17-22` shows raw SDK error text (F-22).

**Google sign-in.** `features/auth/hooks/useGoogleSignIn.ts:29-55`. Cancel is silent (good). Server 5xx or 429 gives "Sign-in is unavailable right now" (`lib/auth/session.ts:135-137`). Session is persisted before exposure (`session.ts:58-69`). Looks sound.

**Username and profile setup.** `screens/onboarding/useProfileSetupScreenModel.ts`. Username rule: 3 to 20 chars, `[a-zA-Z0-9_]` (`features/settings/utils/validateUsername.ts:1,22`). Inline validation message, Continue disabled when invalid. Finish path: avatar upload first (`:75-76`), then budget upsert, then profile save (`:98-102`). Avatar upload failure blocks the whole finish (F-10). Currency hard-coded INR (`:100`). Profile step passes `fieldError={null}` (`ProfileSetupScreen.tsx:17`), so server errors appear only on the goal step (F-11). Hardware back on the profile step opens the sign-out confirm (`:43-58`), which is reasonable.

**First-run tour.** Auto-starts after the Home query succeeds (`features/appTour/hooks/useAppTourAutoStart.ts:36`), 600 ms delay, once per user. Each step can be skipped ("Skip tour", `TourCard.tsx:316-324`, "Not now" `:430-437`), and back is handled (`AppTourOverlay.tsx:194-210`). Empty-state waits are bounded (`:260`). Gap: if Home fails, the tour silently never starts (F-21). Handover notes TalkBack is not yet tested (`HANDOVER-ONBOARDING.md:174`).

**Add transaction manually.** `features/transactions/components/bento/ManualAddTransactionEditor.tsx`, `screens/transactions/useManualAddTransactionScreenModel.ts`, `features/transactions/hooks/useManualAddTransactionForm.ts`.
- Amount: strict parser `utils/paise.ts:25-33`. Rejects negatives, letters, a third decimal, zero, and anything above 1,00,00,000 (`MAX_AMOUNT_PAISE` at `:6`). Commas stripped. Good. Keyboard is decimal-pad with autoFocus (`ManualAddAmountSection.tsx:99-108`).
- Validation feedback is weak: Save is disabled only when the amount is empty or zero (`ManualAddTransactionEditor.tsx:133-135`). Any other problem (empty counterparty, too-large amount) falls through to a generic alert, "Check fields / Enter a positive amount and a counterparty name" (`useManualAddTransactionScreenModel.ts:217-221`). The amount section supports an inline error (`ManualAddAmountSection.tsx:114`) but the editor never passes it. The too-large message exists (`paise.ts:36`) and is used by recurring and reminder forms (`recurringForm.ts:154`) but not here (F-06).
- Date picker: Android system dialog with min and max bounds (`useManualAddTransactionScreenModel.ts:165-177`). iOS inline mode (`:193-200`). Good.
- Category: optional for expenses, chips plus "Add" (max custom categories enforced, `:140-155`). Good.
- Counterparty and note: no maxLength (F-20). Counterparty and note inputs have no accessibilityLabel (F-09).
- Save: loading via `submitMutation.isPending`, toast on success, offline "Saved offline" toast, error toast with Retry (`:244-258`). Good.
- Unsaved input: no guard on back, and the form resets on first focus with no draft (F-05).

**Receipt scan.** FAB action → `useReceiptCameraTransaction.ts`. Camera permission is requested after a rationale (`:35-47`). Denial shows an alert with no way to open Settings (F-08). Upload is idempotent (one key per photo, `:65-67`) and goes through the outbox. Busy overlay `ReceiptScanBusyOverlay.tsx`. Job poll `pollIngestJob.ts`. Looks sound.

**Voice.** `useVoiceCaptureSession.ts`. Mic permission requested (`:137`), denial alert with no Settings link (F-08). Recording stops only on user action; no duration cap or auto-stop (F-19). Upload uses a 60 s timeout (`submitTransactionApi.ts:36`).

**List, filter, search, edit, delete.**
- List: states present. Loading skeleton, error with retry (`TransactionsListScreen.tsx:69-80`), empty copy (`listEmptyCopy.ts`), infinite paging with error guard (`useTransactionsListScreenModel.ts:246-261`).
- Search: debounced text search with clear button and labelled input (`features/transactions/components/filters/TransactionFilterBar.tsx:153,181-200`). Good.
- Edit: stale-row (409) handling via `useStaleTransactionHandler` (`useEditTransactionScreenModel.ts:292-294`). No unsaved-change guard (F-05).
- Delete: confirm modal "Delete transaction?" (`TransactionDetailScreen.tsx:267`), then optimistic removal from list caches with undo (`useDeleteTransactionMutation.ts:35-85`), offline queued. Good.
- Paid-back unlink: one tap, no confirm (`PaidBackSection.tsx:101-110`, `:151`) (F-13).

**Budgets and category limits.** Parsing is strict and shared (`budgets/components/bento/budgetEditorPresets.ts:70-72`, `categories/utils/parseBudgetAmount.ts:7-9`). Loading, error (`BudgetScreen.tsx:143` `summaryFailed`) and empty states are present. Category delete uses a sheet with an impact preview (`EditCategoryScreen.tsx`, `useEditCategoryScreenModel.ts:186-191`). Budget-limit inputs live on a stack screen, which is keyboard-aware (`StackScreenShell.tsx:59-69`). A category-budget delete hook exists with no callers (F-15).

**Analytics and insights.** Error and empty states present (`useAnalyticsScreenModel.ts:108,248`; `InsightsMonthSummaryCard.tsx:43`). Compare screen uses its own compact ₹ formatter (F-16).

**Dime AI chat.** Streams over SSE with a 60 s ceiling and friendly error copy per code (`features/agent/utils/agentErrorMessage.ts:3-13`). A 401 triggers a token refresh (`agentApi.ts:236-241`). Daily limit shows the server's own wording. Clear chat is immediate with no confirm (F-14). History is in memory (`useAgentChat.ts`), so it is lost on app restart. That is probably intended; confirm with product.

**Notifications and reminders.** Inbox has loading, error, empty and filter-empty states (`screens/notifications/useNotificationsScreenModel.ts:22-30`). Swipe delete is optimistic with rollback (`features/notifications/hooks/useNotificationsFeed.ts:163-180`) and has no confirm, which is acceptable for an inbox. Reminder delete has a confirm (`ReminderActionDialogs.tsx:35`, `ReminderEditor.tsx:107`). Reminder fields are length-capped (`ReminderEditor.tsx:154,163,173`).

**Settings.** Present: appearance, haptics, notifications, email summaries, reminders, broke reports, glossary, permissions explainer, tours, feedback, sign out. Missing: delete account (F-01), data export (F-03), privacy policy and terms (F-02). Sign-out confirm names unsynced entries that will be deleted (`features/auth/hooks/useConfirmSignOut.ts:16-24`). Good. But the loading flag never shows (F-12).

**Session expiry.** Refresh is single-flight and rotates tokens (`lib/auth/session.ts:147-205`). A server-rejected refresh (401) clears the session (`session.ts:163-167`). The auth store emits null (`stores/authSessionStore.ts:20-22`), and the root navigator swaps to Auth. Problems: no explanation is shown on Auth (`AuthScreen.tsx:91` only shows `googleError`), and the transition wipes all local data including the unsynced outbox (`lib/userTransitionWipe.ts:15-17`, `lib/userDataWipe.ts:35-36`). The sign-out dialog warns about unsynced entries, but expiry never does (F-04).

## 3. Cross-cutting checks

- **Loading, empty, error:** present on Home, Transactions (list and month), Budgets, Insights, Notifications, Reminders, Broke Report, Auth. Retry exists on most lists (`features/*/components/*`, grep: about 27 files).
- **Destructive confirms:** present for transaction delete, category delete (sheet with impact), reminder delete, recurring delete, sign-out, outbox discard. Absent for paid-back unlink, agent clear-chat, notification swipe delete (acceptable).
- **Optimistic and rollback:** notifications (`useNotificationsFeed.ts:134-180`) and transaction delete (`useDeleteTransactionMutation.ts:85`) are the clear examples. Reminder actions also use mutations with busy ids.
- **Keyboard and safe area:** `components/layout/StackScreenShell.tsx:59-69` uses KeyboardAwareScrollView for stack screens. Tab screens use `TabScreenShell` (no scroll wrapper, `components/layout/TabScreenShell.tsx`), with tab content in their own ScrollViews. Hardware back dismisses keyboard and blurs input (`hooks/useBlurFocusedInputOnKeyboardHide.ts`). Only 18 files use safe-area insets; each screen handles its own.
- **Accessibility:** 211 `accessibilityLabel` and 171 `accessibilityRole` in non-test tsx. About 156 touchables; 19 touchable files have no `accessibilityLabel` at all, most of them text rows that read their children. Header, tab bar and FAB controls are labelled (`components/layout/AppHeader.tsx:86-165`, `components/navigation/DimeTabBarFabActions.tsx:138-187`). `maxFontSizeMultiplier` is set in only 5 files. `useReduceMotion` is used in 13 files. TalkBack and largest-font checks are not done (handover docs).
- **Hardcoded strings and locale:** INR and `en-IN` grouping are used consistently through `utils/currency.ts`. Hardcoded: INR default (`useProfileSetupScreenModel.ts:100`, `useSettingsAccountScreenModel.ts:84`), "IST" copy (`SettingsScreen.tsx:83`, `SettingsEmailEditor.tsx:40,49`), `₹` prefix in amount input. English-only copy throughout.

## 4. Findings

Priority: Critical, High, Medium, Low. Status: CONFIRMED (read in source) or SUSPECTED (needs device, server or runtime check).

| ID | Pri | Status | file:line | Why | Fix |
|---|---|---|---|---|---|
| F-01 | Critical | CONFIRMED (absence; no delete endpoint in `api/src` either) | `screens/settings/SettingsScreen.tsx:42-52` (Account section has only the hero), `:143-150` (Sign out only) | No in-app account deletion. Google Play's account-deletion policy requires an in-app path for apps that let users create accounts (from knowledge; not re-checked against the live policy). Also a data-rights gap. | Add "Delete account" (type-to-confirm) in SettingsAccount; add server endpoint that erases user data; on success run `wipeUserData` and clear the session. |
| F-02 | High | CONFIRMED | `screens/auth/AuthScreen.tsx:77-110` (no links), `screens/settings/SettingsScreen.tsx:109-140` (Help section), `app.json` / `app.config.js` (no privacy URL) | No privacy policy or terms anywhere in the app. Google sign-in collects personal data, and the store listing needs a privacy URL. | Add footer links on Auth and a "Privacy and terms" row in Help; open with `Linking.openURL` or an in-app web view; add the URL to the Play listing. |
| F-03 | High | CONFIRMED (absence) | `screens/settings/SettingsScreen.tsx` (no export row); no export call in `features/*/api` | No way to export data (CSV or JSON). Expected for a finance app and needed for data-rights requests. | Server export endpoint returning a file; share sheet on the client. |
| F-04 | High | CONFIRMED (code path) | `lib/auth/session.ts:163-167` (401 clears session), `lib/userTransitionWipe.ts:15-17` (A to none wipes), `lib/userDataWipe.ts:35-36` (deletes outbox and its files), `screens/auth/AuthScreen.tsx:91-93` (no expiry message) | When the refresh token is rejected, the user is sent to sign-in with no explanation and all local data is wiped, including any unsynced transactions. The sign-out dialog warns about this (`features/auth/hooks/useConfirmSignOut.ts:16-24`); expiry does not. | Before wiping on expiry, keep or export the outbox, or warn. Show "Your session expired" on Auth (a store flag set in `refreshSession`). Consider keeping the outbox per user across expiry. |
| F-05 | Medium | CONFIRMED | `features/transactions/hooks/useManualAddScreenLifecycle.ts:50-52` (beforeRemove only notifies the tour), `:60-88` (reset on first focus), no draft store in `features/transactions` | Leaving the add or edit form, or the reminder, budget or category editors, drops typed input with no prompt. The add form also resets on first focus. | Add a "Discard changes?" prompt when the form is dirty (`beforeRemove` with `preventDefault`), or persist a draft. |
| F-06 | Medium | CONFIRMED | `screens/transactions/useManualAddTransactionScreenModel.ts:217-221` ("Check fields"), `features/transactions/components/bento/ManualAddTransactionEditor.tsx:133-135` (save gate checks amount only), `ManualAddAmountSection.tsx:114` (inline error never passed), `utils/paise.ts:39` (`isAmountAboveMax` not used here; used at `features/recurring/utils/recurringForm.ts:154`) | Over-limit amounts and empty counterparty names get a generic alert with no field marked. Inline errors exist in the component but are not wired. | Compute field errors in `buildPayload`; pass `errorMessage` to `ManualAddAmountSection`; use `AMOUNT_TOO_LARGE_MESSAGE`; mark the counterparty field. |
| F-07 | Medium | CONFIRMED (behaviour; may be intended) | `features/transactions/utils/transactionDisplay.ts:123-125` (`maximumFractionDigits: 0`), `features/transactions/components/bento/TransactionDetailHeroTile.tsx:64` | A ₹250.50 entry shows ₹251 in list and detail, while the edit form shows 250.50. | Show paise in the detail hero (and in rows where paise matter); keep whole rupees only for totals, and say so in code. |
| F-08 | Medium | CONFIRMED | `features/transactions/hooks/useReceiptCameraTransaction.ts:41-47`, `features/transactions/hooks/useVoiceCaptureSession.ts:137-146`, `features/widgetActions/hooks/usePickedCapture.ts:87-99` | After a permanent denial the user is told to allow access but has no button to do it. No `Linking.openSettings` anywhere in src. | If `canAskAgain` is false, show an alert with "Open settings" (`Linking.openSettings()`). |
| F-09 | Medium | CONFIRMED | `features/transactions/components/bento/ManualAddAmountSection.tsx:99-112` (no label on amount), `ManualAddTransactionEditor.tsx:267-276` (note, no label), counterparty input in `features/payees/components/CounterpartySearchField.tsx` (label only on a button, `:78-79`) | Screen readers announce the main money field and note without a name. | Add `accessibilityLabel` to each input ("Amount in rupees", "Counterparty name", "Note"); add `accessibilityHint` where helpful. |
| F-10 | Medium | CONFIRMED (path); frequency SUSPECTED | `screens/onboarding/useProfileSetupScreenModel.ts:75-76` (avatar upload first), `:98-102` (profile save after) | If the avatar upload fails, the user cannot finish setup even with no avatar change, because the upload runs unconditionally. | Upload only when the avatar changed from a user source; otherwise skip. Or save the profile first and make the avatar upload non-blocking with a retry. |
| F-11 | Low | CONFIRMED | `screens/onboarding/ProfileSetupScreen.tsx:17` (`fieldError={null}`) | Server errors (for example, a taken username) only appear on the goal step, after the user has tapped Continue. | Save or validate the username at the profile step, or pass the error through. |
| F-12 | Low | CONFIRMED | `features/auth/hooks/useSignOut.ts:19` (`setLoading(true)`), `:56-57` (`finally` clears it), no `await` between | The loading flag is set and cleared in the same synchronous run, so the Sign out button never shows a busy state. | Remove the flag, or set it around the awaited steps. |
| F-13 | Low | CONFIRMED | `features/transactions/components/PaidBackSection.tsx:101-110` (unlink), `:151` (one tap) | Removing a payback link is one tap with no confirm; reversible only by re-linking. | Add a short confirm, as for other deletes. |
| F-14 | Low | CONFIRMED | `features/agent/components/AgentChatOverlay.tsx:210-214`, `features/agent/components/AgentChatHeader.tsx:51` | "Clear chat" wipes the conversation at once. | Confirm, or offer undo. |
| F-15 | Low | CONFIRMED (no callers found by grep) | `features/budgets/hooks/useCategoryBudgetMutations.ts:33` | `useDeleteCategoryBudgetMutation` is never called. Either the remove-limit UI is missing or the hook is dead code. | Wire it to the category-limit remove action, or delete it. |
| F-16 | Low | CONFIRMED | `features/analytics/components/compare/CompareSnapshotCard.tsx:21-25` | Ad hoc ₹ formatter duplicates `utils/currency.ts` and has a different style (L and K suffixes). | Use the shared formatter. |
| F-17 | Low | CONFIRMED | `screens/onboarding/useProfileSetupScreenModel.ts:100`, `screens/settings/useSettingsAccountScreenModel.ts:84`, `screens/settings/SettingsScreen.tsx:83`, `features/settings/components/SettingsEmailEditor.tsx:40,49` | Currency (INR) and "08:00 IST" are hard-coded. Fine for an India-only product; the IST copy matches the server schedule. | Keep for now; centralise if multi-currency or localisation is planned. |
| F-18 | Low | SUSPECTED | `features/transactions/utils/transactionDisplay.ts:124`, `utils/currency.ts:18` (`en-IN` Intl) | If Hermes on Android falls back to en-US grouping, amounts show 100,000 instead of 1,00,000. Tests run in Node, so they would not catch it. | Check on a device (a 1,00,000 amount). |
| F-19 | Low | SUSPECTED | `features/transactions/hooks/useVoiceCaptureSession.ts` (stops only on user action; no timer), `features/transactions/api/submitTransactionApi.ts:36` (60 s upload timeout) | A long voice note may exceed the upload timeout or server limit with no warning. Server limit not checked. | Add a max duration with a countdown; confirm the server's size limit. |
| F-20 | Low | CONFIRMED | `features/transactions/components/bento/ManualAddTransactionEditor.tsx:267-276` (note), counterparty field | No maxLength on note or counterparty. Other editors cap at 40 to 100 chars (`ReminderEditor.tsx:154,163,173`, `CustomCategoryEditor.tsx:97`). Server limit not checked. | Add maxLength matching the server validation. |
| F-21 | Low | SUSPECTED | `features/appTour/hooks/useAppTourAutoStart.ts:36` (`homeLoaded` requires Home success) | If the Home query fails, the first-run tour never starts and nothing says why. | Start on Home settled (success or error), or retry. |
| F-22 | Low | SUSPECTED | `features/auth/hooks/useGoogleSignIn.ts:17-22` | Raw SDK error text can reach the user. | Map known codes to plain copy; fall back to the generic line. |
| F-23 | Low | SUSPECTED | `features/transactions/components/bento/ManualAddAmountSection.tsx:104` (decimal-pad, no Return key) | On iOS, decimal-pad has no Done key; dismissal depends on tapping outside. App ships Android only today (handover). | Add an input accessory or a Done button if iOS ships. |
| F-24 | Low | CONFIRMED (absence) | no `LocalAuthentication` or app-lock code in src | No app lock for a finance app that shows balances and chat. Product decision. | Ask product; optional biometric lock with a setting. |

## 5. Journey gaps summary (for the caller)

- Blocking for store release: F-01 (in-app account deletion), F-02 (privacy and terms), likely F-03 (export). These also need API work.
- Data-loss risks: F-04 (expiry wipes outbox silently), F-05 (form input lost on back).
- Trust and clarity: F-06 (validation), F-07 (paise dropped), F-08 (permission dead end).

## 6. Unknowns

- Device behaviour not tested: TalkBack, largest font scale, both themes, small screens, iOS. The handover docs say these are not done.
- Server limits for note and counterparty length, voice upload size, and the account-deletion policy (none exists in `api/src`).
- Whether dropping paise in list rows is intended (F-07).
- Hermes `Intl` coverage for `en-IN` (F-18).
- Whether the avatar upload fails often enough to matter (F-10).
- Code graph not used (no `graphify-out/`); all call-site answers are Grep-based.
