# Dime: product map of Dime AI, Insights, Broke Report, Reminders, Notifications, Email, Settings and Profile

Scope: read-only walkthrough, built on `docs/audit/phase1-frontend-flows.md` (HEAD 4394f94, 2026-12-06).
Method: Grep and Read only. No graph: `graphify-out/` is absent and building it writes into the repo, so it was not run. Nothing was built or tested.
Convention: "Observation" = a neutral note from reading code, not a confirmed bug.

---

## 1. Dime AI (`features/agent`, `api/src/features/agent`)

**Purpose.** A chat assistant that answers questions about the user's own money (spend, budget, comparisons, payees, days). It runs a SQL agent on the server and returns text, an optional chart, and an optional deep link into Transactions.

**Entry points.**
- Floating "Open Dime Agent" FAB on the main tabs, mounted once in `frontend/src/navigation/MainTabNavigator.tsx:202` (`<AgentChatOverlay showEntryFab={shellReady} />`). Hidden while the panel is open, the add menu is open, or another tour is active (`features/agent/components/AgentChatOverlay.tsx:349`).
- Home "Ask AI" (`screens/home/useHomeScreenModel.ts:215,290`, `onAskAi`).
- Deep-link intent (`lib/deepLinks/runDeepLinkIntent.ts:58`), and the Ask AI tour (`features/appTour/utils/tourNavigation.ts:114`).
- Open/close state is a Zustand store: `frontend/src/stores/agentChatUiStore.ts` (`visible`, `limitedUntil`, `open`, `close`).

**Screens and navigation.** No route. An overlay panel over the tabs (`AgentChatOverlay.tsx:75`). The FAB expands into the panel. The header has "Take a tour of Ask AI", "Clear chat" (`AgentChatHeader.tsx:37,51`) and Close (`AgentChatOverlay.tsx:390`). Deep-link buttons call `navigateAgentDeepLink` (`AgentChatOverlay.tsx:257`), which opens `TransactionsList` only (`features/agent/utils/agentDeepLink.ts:107`).

**Flow.**
1. Tap the FAB. The panel expands (`AgentChatOverlay.tsx:181-197`).
2. Empty chat shows a header of eight suggested prompts (`constants/suggestedPrompts.ts:13-22`), shown only when there are no messages and nothing is pending (`AgentChatOverlay.tsx:353`).
3. Type or tap a prompt. Composer sends via `useAgentChat.sendMessage` (`hooks/useAgentChat.ts:44`).
4. The answer streams: `step` events show a progress label, `delta` events add text, and `final` carries blocks, `deep_link`, and a signed `memory` (`features/agent/api/agentApi.ts:211`; `utils/agentStreamEvents.ts`).
5. Chart blocks render under the answer (`components/AgentMessageRenderer.tsx:113-121`; `AgentMiniChartBlock`, donut, cashflow, compare bar).
6. Thumbs up or down per answer (`components/AgentFeedbackButtons.tsx`; `POST /agent/feedback`).
7. "Clear chat" resets at once with no confirm (`AgentChatOverlay.tsx:210-214`). A reset while an answer is in flight cancels it.

**States.**
- Thinking: `AgentThinkingBubble.tsx`, plus the step label.
- Limits: the composer caption reads "N of <limit> questions left today", or "No questions left today. Resets …" (`features/limits/utils/limitsFormat.ts:123-142`). The input is locked with the placeholder "Daily limit reached. Try again tomorrow." (`AgentChatComposer.tsx:61,95`).
- Errors (`features/agent/utils/agentErrorMessage.ts:3-13`): `daily_limit`, `agent_disabled`, `rate_limited`, `unauthorized` (session expired), `timeout`, `network`, `stream_incomplete`, and a generic line. A failed turn shows as an error bubble.
- Offline: composer locked with "Ask AI needs a connection." (`AgentChatComposer.tsx:81,95`).
- History: in memory only (`useAgentChat.ts`). Gone on app restart.

**Key files.**
- `features/agent/components/AgentChatOverlay.tsx:75` (panel), `:125-131` (hook), `:133-136` (limit gate), `:199-214` (open, close, reset).
- `features/agent/hooks/useAgentChat.ts:44` (hook), `:77-80` (reset), `:85-106` (tour stash and restore), `:157` (history), `:195-225` (stream and handlers), `:211-217` (daily_limit sets `limitedUntil`).
- `features/agent/api/agentApi.ts:211` (`streamAgentChat`).
- `features/agent/components/AgentChatComposer.tsx:39` (composer).
- `features/agent/utils/agentChatState.ts:44-45` (history: last 3 exchanges, 500 chars each).
- Backend: `api/src/features/agent/routes.ts:65` (`POST /chat`, JSON or SSE), `:50-58` (refusal: kill switch and daily token budget), `:84-87` (question quota, 429 with Retry-After), `:101` (refund on failure), `:147` (`POST /feedback`); `api/src/features/agent/tools.ts:27` (four tools), `:92` (`link_transactions`), `:101` (`show_chart`); `service.ts:55` (events); `blocks.ts:28` (only the chart block is built); `prompts.ts:21`; `memory.ts` (signed 24h memory); `api/src/core/env.ts:80-84` (6 steps, 25 s, 200 000 tokens/day, 5 questions/day).

**Backend endpoints.** `POST /api/v1/agent/chat`, `POST /api/v1/agent/feedback`, `GET /api/v1/limits` (`api/src/features/limits/routes.ts:14`).

**Observations.**
- The renderer has paths for `metric`, `category_row`, `tx_preview` and `compare_months` blocks (`AgentMessageRenderer.tsx:42,58,74,121`), but no backend code emits them. The server builds only `mini_chart` (`blocks.ts:28`). Possibly legacy.
- Two daily limits (5 questions, 200 000 tokens) return the same `daily_limit` code. The composer caption only tracks questions, so token exhaustion appears only as an error.
- Client fallback reset time is UTC midnight (`useAgentChat.ts:216`). The server's Retry-After uses the user's timezone (`routes.ts:86`). The server value is used when present.
- The client maps `rate_limited` (`agentErrorMessage.ts:8`). I did not confirm what the server sends for that.
- History is capped at three exchanges, so follow-ups beyond that rely on the signed memory.
- Clear chat has no confirm and no undo (already noted in the audit as F-14).

---

## 2. Insights tab (`features/analytics`, `screens/analytics`)

**Purpose.** A month-at-a-glance view of spending and income, with charts, and a two-month comparison.

**Entry points.** Bottom tab "Insights" (`navigation/types.ts:36`, `MainTabParamList`).

**Screens and navigation.** `screens/analytics/AnalyticsScreen.tsx` (ScrollView of cards). Drill-downs push `TransactionDetail` or `TransactionsList`, and `InsightsMonthCompare` (`navigation/types.ts:134-145`).

**Sections** (`AnalyticsScreen.tsx:108-190`; card IDs in `features/cardLayout/cardIds.ts:25-34`, arrangeable with `ArrangeCards` at line 227):
1. Month switcher (`InsightsMonthSwitcher.tsx:186-201`, prev and next arrows).
2. Month summary "THIS MONTH" with Spent, Income, Net (`InsightsMonthSummaryCard.tsx:84`).
3. Recurring costs (`InsightsFixedCostsCard.tsx`): display only, no drill-down.
4. Daily cash flow chart (`InsightsDailyCashflowChart.tsx`). Tap a day to open that day's list.
5. "WHO YOU PAID" payee donut (`InsightsCounterpartyDonutCard.tsx`). Tap a slice to open the payee list.
6. "WHO PAID YOU" income donut. Tap to open the payer list (direction credit).
7. "TOP EXPENSES" list (`InsightsTopExpensesCard.tsx:62`). Tap a row to open transaction detail.
8. "COMPARE MONTHS" launcher (`InsightsMonthCompareLauncherCard.tsx`): pick two months, then "View full comparison" (`:156`). Opens `InsightsMonthCompareScreen`.

Above the cards, `PastReportsShelf` (`AnalyticsScreen.tsx:219`) appears when reports exist (see section 3).

**Period switching.** A 12-month list, newest first (`components/bento/useBentoMonthSelection.ts:7-11`, `bentoMonthPickerTokens.ts:2`). Selection is local component state, so it resets on leaving the tab.

**Flow.** Open the tab, read the summary, then scroll. Charts load after the summary (`useDeferredHeavyCharts`, `useAnalyticsScreenModel.ts:246`). Tap a chart or row to drill down, then go back.

**States.**
- Loading: `InsightsAnalyticsSkeletons.tsx`; placeholder for heavy charts (`InsightsHeavyChartsPlaceholder.tsx`).
- Empty month: `InsightsEmptyChartCard.tsx` with "Add expense" (`AnalyticsScreen.tsx:95-96`); `utils/insightsEmptyState.ts`.
- Error: "Could not load" text (`InsightsMonthSummaryCard.tsx:90`). No retry button and no pull-to-refresh were found in `features/analytics` or `screens/analytics`.
- Offline: no dedicated copy found.

**Key files.** `screens/analytics/useAnalyticsScreenModel.ts:49-66` (month), `:170-177` (transaction detail), `:178-186` (day list), `:188-203` (payee list), `:239-241` (compare). `features/analytics/hooks/useMonthInsightsQuery.ts`; `features/analytics/api/fetchMonthInsights.ts:11`.

**Backend.** `GET /api/v1/transactions/month-insights` (`api/src/features/transactions/routes.ts:60`), response type `api/src/features/insights/schemas.ts:44` (summary, daily cash flow, counterparty spend and income, top expenses). Also `GET /transactions/month-summary` and `GET /recurring/month`.

**Observations.**
- No retry on Insights errors. Worth checking against the query's default retry settings.
- Month selection is not kept when leaving the tab (local state in `useBentoMonthSelection`).
- Top expenses and payee totals exclude recurring costs (labelled in the subtitles).

---

## 3. Broke Report (`features/brokeReport`, `screens/brokeReport`)

**Purpose.** A monthly "story" recap of the previous calendar month's spending, played as slides with a roast tone (gentle, spicy, savage). Shareable as an image.

**When it appears.**
- Generated monthly. The server builds it on IST days 1 to 3 (`api/src/features/reports/fanout.ts` header; daily cron at 02:30 UTC, `wrangler.jsonc:112,114`). A report needs at least 5 debits (`api/src/features/reports/schemas.ts:7`).
- Push and inbox notification "report_ready" when the user has report alerts on (`api/src/features/notifications/emitter.ts:170`; `api/src/features/reports/service.ts:128`).
- Home banner (`features/home/components/HomeContent.tsx:135` mounts `ReportBanner`). Shown on IST days 1 to 7, only for the newest unviewed report of the previous month, and only until dismissed (`features/brokeReport/utils/bannerRule.ts:5-35`; `hooks/useReportBanner.ts:31,39`).
- Insights "Past reports" shelf (`features/brokeReport/components/PastReportsShelf.tsx:86`).
- Settings → Broke Reports list (`screens/settings/SettingsBrokeReportsScreen.tsx`).

**Screen sections (slides), in this order** (`features/brokeReport/types.ts:19-29`, `utils/storyLogic.ts:16-60`):
1. Cover (4 s). A sparse-month flag is set when few slides remain (`storyLogic.ts:78-80`), and the cover then says so.
2. Damage (total spent).
3. Lineup (categories).
4. Regular (top payee).
5. Moment (biggest spend, busiest day).
6. Rhythm (weekday totals).
7. Win (a win kind).
8. Closing (6 s, does not auto-advance).

A slide is dropped when its data is missing (`storyLogic.ts:37-60`). Copy comes from `copy/` by roast level.

**Controls and sharing.** Tap left or right to move, swipe down to close (`storyLogic.ts:87,95`). Closing controls (`components/ClosingControls.tsx`): "Show amounts on the shared card" toggle (`:40`), "Share your Broke Report" (`:57`), "Done" (`:77`). Sharing captures the share card, writes a cache file, and opens the share sheet (`utils/shareReport.ts:20-50`). Without file sharing it falls back to text.

**Settings.** Roast level Gentle, Spicy (default), Savage (`components/ReportSettingsEditor.tsx:31-33`). Also a push toggle "A push when your report is ready" (`:62`). "Your reports" list and a "Preview" row that opens a made-up month (`ReportsListEditor.tsx:85,112,117`).

**Flow.** Open from banner, shelf, notification or settings. Story plays. Share or Done. The first real open marks the report viewed (`screens/brokeReport/useBrokeReportScreenModel.ts:50-57`).

**States** (`components/ReportStatusView.tsx:12-40`): loading skeleton; "This report isn't available" (404 or no report); "You're offline"; "Couldn't load this report" with retry.

**Key files.** `components/StoryPlayer.tsx`, `hooks/useStoryController.ts`, `utils/storyMachine.ts`, `utils/slideAccessibility.ts`, `hooks/useOpenReport.ts`, `hooks/useOpenReportSettings.ts`, `api/reportsApi.ts`, `utils/shareStats.ts`.

**Backend.** `GET /api/v1/reports` (`api/src/features/reports/routes.ts:16`), `GET /reports/:period` (`:18`), `POST /reports/:period/viewed` (`:22`). Builder `service.ts:73`. Fan-out in `fanout.ts`.

**Observations.**
- The roast level also drives reminder nudges (`ReportSettingsEditor.tsx:58` copy says so). Changing the report tone changes nudge tone too. Cross-feature coupling.
- A user with fewer than 5 debits sees "isn't available" with no reason.
- The banner is mounted on Home only (`HomeContent.tsx:135`).
- The "sample" preview is reached from Settings → Broke Reports → Preview (`ReportsListEditor.tsx:112`). Other entry points were not checked.

---

## 4. Reminders (`features/reminders`, `screens/reminders`)

**Purpose.** Track money you owe or are owed, with due dates, pay links, nudges, and a link to matching transactions when they are logged.

**Entry points.**
- Settings hub → Reminders (`SettingsScreen.tsx:98-102`).
- Budgets tab card (`screens/budget/useBudgetRecurringModel.ts:115-120`).
- Home "Upcoming" card (`screens/home/useHomeScreenModel.ts:226,234`).
- Notification tap (`screens/notifications/useNotificationsScreenModel.ts:68-72`); push handler `lib/notifications/useNotificationOpenHandler.ts:54`.

**Screens and navigation** (`navigation/MainStackNavigator.tsx:237-254`; params `navigation/types.ts:56-62`):
- `Reminders` ("Reminders"): list, grouped Overdue, Due soon, Later, and a collapsed Done group (`utils/reminderGroups.ts:5-58`). `highlightId` tints one row.
- `ReminderDetail` ("Reminder"): one reminder.
- `ReminderEditor` ("Add reminder" / "Edit reminder").
- `ReminderSettings` ("Reminder settings").

**Editor fields** (`components/ReminderEditor.tsx`): direction "I pay" or "I receive" (`:30-33`); title (max 80, `:154`); "Who you pay / who pays you (optional)" (max 80, `:159,163`); "Their UPI ID (optional)" (max 100, `:169,173`); due date (`:202`); cadence none, weekly, monthly, yearly (`:35-39`); lead days chips 0, 1, 2, 3, 5, 7 (`constants.ts:4`, `LeadDayChips.tsx:22`); reminder time (`:265`). Delete asks "Delete this reminder?" (`:107`).

**Detail actions** (`components/ReminderDetailContent.tsx`, `ReminderRow.tsx`):
- "Mark paid" or "Mark received" (`utils/reminderLabels.ts:14-16`). If a transaction matches, the detail offers "Looks like this was paid" with "Yes, that's it" (`ReminderDetailContent.tsx:188-200`) to link it.
- "Part payment" opens a dialog with "Amount paid" (`ReminderActionDialogs.tsx:50-58`).
- "Pay now" (I pay, open, with a valid UPI ID) opens the UPI app with a `upi://` link (`utils/reminderActions.ts:14-25,45-60`). Amount limit is ₹10,00,000 (`utils/payLinks.ts:83-86`).
- "Nudge" (I receive, open) shares a message, and a QR card if the user's UPI ID is set (`utils/reminderActions.ts:120`; `hooks/useReminderActions.ts:175-195`). Without a UPI ID the prompt asks to add one.
- "Skip" and "Delete". Delete has a confirm (`ReminderActionDialogs.tsx:35`); Skip's confirm was not checked.

**Reminder settings** (`features/settings/components/SettingsRemindersCard.tsx`; `screens/reminders/ReminderSettingsScreen.tsx`):
- "My UPI ID (to get paid)" (`:86`).
- Reminders on or off (`:102-104`).
- Lead days default (`LeadDayChips`, `:120`).
- "Reminder time" (`:129`).
- Overdue nudges 0 to 5 (`:144`).
- Quiet hours on or off, quiet from and to (`:156-167`).
- Save and Clear (`ReminderSettingsEditor.tsx:58`).

**Mark-paid flow.** Tap Mark paid. If a match is suggested, confirm it. The server records the payment, which can be partial. A transaction can settle at most one reminder (409 on a repeat). Deleting a linked transaction withdraws its payment (`api/src/features/reminders/service.ts:243,302`).

**States.** Empty: "No reminders yet … Add reminder" (`components/shared/emptyStateCopy.ts:31-35`). Error: "Try again". Loading: skeleton via shared components.

**Local vs server notifications.** Reminder alerts are server pushes, sent by a cron every 5 minutes (`api/src/features/reminders/sender.ts:155`). Only the daily expense reminder is scheduled on the device (`lib/notifications/dailyExpenseReminderSchedule.ts:45`).

**Backend endpoints.** `GET /api/v1/reminders`, `POST /reminders`, `PATCH /reminders/:id`, `DELETE /reminders/:id`, `POST /reminders/:id/complete`, `POST /reminders/:id/skip` (`api/src/features/reminders/routes.ts:16-37`). Settings: `GET/PATCH /api/v1/me/settings` (`api/src/features/user-settings/schemas.ts:50-58`). Pay page: public `GET /pay` (`api/src/features/reminders/pay.ts:162`, mounted at `api/src/app.ts:58`).

**Observations.**
- The editor offers lead days 0, 1, 2, 3, 5 and 7. The server accepts 0 to 30 (`api/src/features/reminders/schedule.ts:16`). Neutral note, not a bug.
- `GET /pay` is public and unauthenticated by design. It has an impersonation filter (`pay.ts:31`). Worth a security look.
- A "Hide amounts" setting exists on the server (`user-settings/schemas.ts:56`). I did not confirm where the reminder UI honours it.
- "Pay now" opens the UPI app without any record. Payment is confirmed only by the user marking it paid.

---

## 5. Notifications and push

**Inbox.** Bell in the app header (`components/layout/AppHeader.tsx:162`, `onNotificationsPress`) with an unread count. `screens/notifications/NotificationsScreen.tsx`. Filter tabs All, Unread, Read, filtered on the client (`features/notifications/components/NotificationsFilterTabs.tsx:19-23`; `utils/filterNotificationsByInbox.ts:4-12`). Tap a row to route it (`useNotificationsScreenModel.ts`, around lines 50-80). Swipe to delete, optimistic with rollback, no confirm (`features/notifications/hooks/useNotificationsFeed.ts:163-180`). Live updates via `useNotificationsRealtimeSync.ts`.

**Types the backend emits** (`api/src/features/notifications/emitter.ts:114-190`; kind enum `schemas.ts:40`):

| Kind | Trigger | Opens | Dedupe key |
|---|---|---|---|
| transaction_auto | Scan or voice auto-added a transaction | Transaction detail | `transaction_auto:<id>` |
| capture_failed | Receipt scan failed, or needs review (foreign currency) | Manual add | per source and day, or per job |
| budget_threshold | Monthly or category spend crossed warn % or 100% | Home | per threshold and period |
| report_ready | Broke Report ready | Broke Report | `report:<YYYY-MM>` |
| reminder_due | Reminder or recurring lead due | Reminder detail, or list | per reminder and step |

Budget thresholds: "warn" at the user's percent, "over" when spend exceeds the cap (`api/src/features/notifications/budget-alerts.ts:44-45`).

**Push.** Sent only when `device_notifications_enabled` is on (`emitter.ts:80`). Rows are stored regardless. Expo push via `api/src/features/notifications/push.ts`. Tokens: `PUT/DELETE /api/v1/me/push-token` (`api/src/features/push-tokens/routes.ts:16,23`; app `features/settings/api/pushTokenApi.ts`).

**Permission flow.**
- In context: the first time a budget, recurring item or reminder is saved, the app shows a reason alert "Allow notifications?" then the system dialog. At most once per device, and only while the system has never answered (`features/onboarding/utils/askNotificationsInContext.ts`; callers in `features/budgets/hooks/useBudget.ts:36`, `features/recurring/hooks/useRecurringMutations.ts:19`, `features/reminders/hooks/useReminderMutations.ts:24`).
- Onboarding permission step (`features/onboarding/utils/appPermissions.ts:44-97`).
- Settings: `screens/settings/useSettingsNotificationsScreenModel.ts:28-80`. Saves settings, then syncs the token. If permission is missing it shows an info toast ("may not work until Android system permission is allowed").

**SettingsNotifications** (`screens/settings/SettingsNotificationsScreen.tsx`): "Device notifications" (`DeviceNotificationsSection.tsx:25-26`); "Transaction added alerts" and "Capture failures" (`SettingsNotificationsEditor.tsx:71-81`); "Daily expense reminder" with time (`DailyExpenseReminderSection.tsx:80-81`, local); "Budget alerts" with monthly and category scope, warn % presets and custom % (`BudgetAlertsCard.tsx:51-68`; `BudgetAlertScopeBlock.tsx:107,114`).

**Observations.**
- Denied permission gets a toast only. No link to system settings (`Linking.openSettings` is not used anywhere in `frontend/src`). Matches audit F-08.
- A notification tap for a transaction not in the cache shows the toast "Open Transactions to view this entry" and goes to the Transactions tab (`useNotificationsScreenModel.ts`).
- The settings save error path uses `parseFastApiError` (`useSettingsNotificationsScreenModel.ts`), a leftover naming from an earlier backend.

---

## 6. Email digests (`features/settings` SettingsEmail, `api/src/features/email`)

**Settings.** `screens/settings/SettingsEmailScreen.tsx` with `features/settings/components/SettingsEmailEditor.tsx`. Two toggles: "Weekly spend letter" ("Monday 08:00 IST. Previous Monday–Sunday, even if you spent ₹0.", `:39-40`) and "Monthly spend letter" ("1st of the month at 08:00 IST. Previous calendar month, even if ₹0.", `:48-49`). Stored as `weekly_email_enabled` and `monthly_email_enabled` (`user-settings/schemas.ts`).

**Contents.** Subject "Your week in Dime" (`api/src/features/email/periods.ts:54`) or "Your <Month> in Dime" (`:67`). Body (`html.ts:352`, `renderDigestHtml`): totals for spent, income and net; payee totals ("WHO YOU PAID"); income sources ("WHO PAID YOU"); categories; top 5 expenses ("TOP EXPENSES"); budget progress ("No budget set" if none, `digest-payload.ts:115-124`); a quote from FavQs with a fixed fallback pool (`quotes.ts:4`); an "Open Insights" link. Spend is net of paybacks.

**Schedule.** Cron at 02:30 UTC (08:00 IST) fans out one message per user (`wrangler.jsonc:112`; `api/src/features/email/periods.ts:112-122`). Weekly digests fan out on Monday to Wednesday; monthly on days 1 to 3. A per-period send record stops duplicates (`email_sends`). Manual trigger: `POST /internal/email/run` (`api/src/features/email/routes.ts:47`), protected by a cron secret.

**Welcome email.** Sent once when the profile is first saved (`api/src/features/user-profile/service.ts:51`; `api/src/features/email/service.ts:93-112`, subject "You're in. This is Dime."). No settings toggle for it was found.

**Unsubscribe.** Each digest has a signed link (`service.ts:69-73`). `GET /api/v1/email/unsubscribe` (`routes.ts:27`; mounted on the API root per `api/src/app.ts:85`, public, no login) switches that digest off and returns an HTML page (`service.ts:205`; `html.ts:380`). The in-app toggle is the other way to turn it off.

**Observations.**
- The subtitle says "Monday", but the fan-out runs Monday to Wednesday. The send record prevents duplicates, so later days are catch-up runs. Neutral note.
- The Settings hub subtitle hard-codes the schedule text (`screens/settings/SettingsScreen.tsx:83`).
- The welcome email cannot be turned off in-app, as far as the code shows.
- Quote lookup has a short timeout to an external service (`quotes.ts:51`).

---

## 7. Settings hub and sub-screens (`screens/settings`, `features/settings`)

**Hub** (`screens/settings/SettingsScreen.tsx`, model `useSettingsScreenModel.ts:14-24`). Header hero with avatar and name. Sections:
- Account (`:42-51`): row to SettingsAccount.
- Appearance and feel (`:53-69`): Appearance (subtitle shows the current theme), Haptic feedback.
- Notifications (`:71-87`): "Notifications & alerts", "Email summaries" ("Weekly Monday and monthly 1st, 08:00 IST").
- Reports and reminders (`:89-105`): "Broke Reports", "Reminders".
- Help and support (`:109-139`): Glossary, Permissions, Tours (subtitle "X of Y tours done"), Send feedback.
- Sign out (`:143-154`), with a confirm that names unsynced items (`features/auth/hooks/useConfirmSignOut.ts:16-24`).

**Sub-screens (route → file → what it does).**
- `SettingsAccount` → `SettingsAccountScreen.tsx`. "Display name" (`features/settings/components/SettingsAccountEditor.tsx:56`), email read-only (`:65`), avatar editor (`features/profile/hooks/useAccountAvatarDraft.ts:25`; `components/profile/ProfileAvatarEditor.tsx:104` "New random avatar"). Save calls `PUT /me/profile`.
- `SettingsAppearance` → Theme (labels "System default", "Light", "Dark" in `frontend/src/theme/themePreference.ts:17`; picker `SettingsAppearanceEditor.tsx:39-46`), "Hide amounts on widget" (`:57-58`).
- `SettingsHaptic` → master toggle (`SettingsHapticEditor.tsx:40`), "Celebrations" (`:48-49`). Local only.
- `SettingsGlossary` → `constants/glossaryTerms.ts`, `GlossaryTermRow.tsx`. Static.
- `SettingsPermissions` → `constants/permissionHelp.ts`, sections "Capture" and "Alerts" (`:9,33`). Static explainer.
- `SettingsTours` → `SettingsToursEditor.tsx:76-94`. Replay each tour. Local.
- `SettingsFeedback` → `SettingsFeedbackEditor.tsx`. Type Bug, Idea, Enhance (`FeedbackTypeSegmentedControl.tsx:16-19`), message 1 to 1000 chars. `POST /api/v1/feedback` (`api/src/features/user-feedback/schemas.ts:4-5`; `service.ts`). Stored in `user_feedback` with the reporter's email and username.
- `SettingsNotifications`, `SettingsEmail`, `SettingsBrokeReports`, `ReminderSettings`: covered in sections 3 to 6.

**Profile and avatar.**
- Setup: `screens/onboarding/ProfileSetupScreen.tsx` and `useProfileSetupScreenModel.ts:75-102`. Username, avatar, then goal and budget. Avatar upload runs before the profile save.
- Username rule: 3 to 20 characters, letters, digits and underscore (`features/settings/utils/validateUsername.ts`; server `api/src/features/user-profile/schemas.ts:13`).
- Avatar in the UI is a DiceBear generated avatar. "New random avatar" makes a new seed (`lib/avatar/dicebearAdventurerNeutralUrl.ts:3`). Saving calls `POST /api/v1/profile/avatar/from-url` (`api/src/features/profile-avatar/routes.ts:50`). The server fetches only from an https host allowlist, with no redirects and a 5 MB cap (`profile-avatar/fetch.ts:13-29`).
- Header avatar: `components/layout/AppHeader.tsx:86`.
- Backend endpoints: `GET /api/v1/me`, `PUT /api/v1/me/profile` (`api/src/features/user-profile/routes.ts:18,29`), `GET/PATCH /api/v1/me/settings` (`api/src/features/user-settings/routes.ts:20,22`).

**Observations.**
- Account has no delete-account or data-export row (audit F-01, F-03). Privacy and terms links are absent (F-02).
- The field labelled "Display name" is the username and uses username rules.
- The app's upload endpoint `POST /api/v1/profile/avatar` (`profile-avatar/routes.ts:22`) and `uploadProfileAvatarFromFile` (`frontend/src/lib/api/uploadProfileAvatar.ts:33`) have no caller in the app. Only the URL route is used.
- The Settings hub subtitles hard-code schedules and "IST" copy (audit F-17).

---

## Unknowns and not done
- Graph not built (`graphify-out/` absent). All call paths are Grep-based.
- No tests run, no device check. TalkBack, font scale, iOS and offline behaviour not verified.
- Not traced: where `reminder_hide_amounts` is applied in the UI; glossary content; StoryPlayer gesture details beyond the storyLogic helpers; what the server returns for agent `rate_limited`; whether Skip on reminders has a confirm; the mount path of `api/src/app.ts:85` beyond the `api.route('/')` line.
- Line numbers marked with `~` are approximate.
