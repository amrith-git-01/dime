# Dime frontend: India assumptions audit (read-only)

Scope: `C:\Dime\frontend` (Expo SDK 54, RN 0.81, TypeScript). Date of audit: 2026-12-06.
Method: Grep and targeted Read across `frontend/src`, `app.config.js`, `app.json`, `package.json`, `android/app/src/main/AndroidManifest.xml`. Test files and `node_modules` excluded from counts unless stated.
Confidence tags: **[confirmed]** seen in source; **[inferred]** follows from code but not run; **[unknown]** not verified.

---

## 0. Headline

The app is built for India at the formatting layer, the timezone layer, the reminder layer and the copy layer. The data layer is mostly neutral: money is integer paise and timezones are IANA names. Nothing lets a user choose a currency, country, timezone or language. The profile currency field exists but is hard-wired to `"INR"` and never displayed.

Counts (non-test):
- 40 files contain a literal `₹`; 53 files import the `formatInr*` helpers.
- 331 literal `label`/`title`/`subtitle`/`placeholder`/`accessibilityLabel` string props in 304 TSX files.
- 0 i18n libraries, 0 `date-fns/locale` imports, 0 `I18nManager`/`isRTL`/`writingDirection` references, 0 `expo-localization`.

---

## 1. Currency

### 1a. Helpers and the ₹ literal
- **[confirmed]** `src/utils/currency.ts:2` `INR_AMOUNT_SEPARATOR = "\u202F"`. Lines 6-8 build `₹${sep}${formatted}`, so the symbol is fixed.
- **[confirmed]** `src/utils/currency.ts:18`, `:38`, `:76` all call `Intl.NumberFormat("en-IN", …)`. Grouping is lakh-style (1,00,000) for every user.
- **[confirmed]** `src/utils/currency.ts:46-67` `formatInrChartAxis` emits `₹…L` (lakh) and `₹…k`. No crore tier here.
- **[confirmed]** `src/features/brokeReport/utils/reportFormat.ts:60-80` has a second compact formatter with `k`, `L` and `Cr` (line 77: `₹${tenthsLabel(...)}Cr`), plus an "Indian grouping" accessibility formatter at line 80.
- **[confirmed]** `src/features/analytics/utils/cashflowClusterScale.ts:6` and `:28`: "INR ceilings" are hard-coded tier steps (100 to 500,000), which are wrong for a currency with different magnitudes.

### 1b. Bypasses (call sites that skip or duplicate the helpers)
- **[confirmed]** `src/features/transactions/utils/transactionDisplay.ts:124`: `Math.abs(amount).toLocaleString("en-IN", …)`, then `+\u20B9` at `:127-128`. A second, inline ₹ path for the transaction list totals.
- **[confirmed]** `src/features/reminders/utils/nudgeMessage.ts:51-62`: its own `Intl.NumberFormat("en-IN")` plus `` `₹${formatted}` ``.
- **[confirmed]** `src/features/analytics/components/compare/CompareSnapshotCard.tsx:21-26` `formatAmount`: its own `₹…L`, `₹…K`, `₹…` with no grouping.
- **[confirmed]** Literal ₹ glyphs in JSX: `src/features/budgets/components/bento/BudgetLimitAmountInput.tsx:35` (`<Text>₹</Text>` as the input prefix), `src/features/onboarding/components/reel/scenes/QuickAddScene.tsx:112`, `src/features/brokeReport/components/slides/CoverSlide.tsx:40`, `src/features/analytics/components/InsightsMonthSummaryCard.tsx:99` (fallback `"₹\u202F0"`).
- **[confirmed]** Masking is ₹-only: `src/widgets/dimeWidgetModel.ts:74` `text.replace(/₹\s?[\d,.]+/g, HIDDEN_AMOUNT)`. A capture in another currency would not be masked on the home-screen widget. `src/widgets/widgetFormat.ts:2` `HIDDEN_AMOUNT = "₹ ••••"`; `dimeWidgetModel.ts:49` `NO_AMOUNT = "₹—"`.
- **[confirmed]** Hard-coded ₹ in UI copy: `src/features/profile/components/bento/ProfileGoalStep.tsx:67` label `"Monthly budget in ₹ (optional)"`; `src/features/settings/components/SettingsAppearanceEditor.tsx:58` `"Show ₹ •••• instead of your amounts…"`; `src/features/settings/components/SettingsEmailEditor.tsx:40,49`.
- **[confirmed]** Hard-coded limits in copy: `src/utils/paise.ts:36` `"Amount can be at most ₹1,00,00,000."`; `src/features/reminders/utils/payLinks.ts:83` `PAY_LIMIT_LABEL = "\u20b910,00,000"`.
- **[confirmed]** Sample data is ₹: `src/features/tourPreview/utils/buildSampleMonth.ts:48-49` and `:128-150` (₹18,620 against ₹30,000). Also `src/features/agent/utils/scriptedTourChat.ts:25-26`.

Estimate: about 40 files would need touching for a symbol change, and about 5 of those are formatter bypasses. Most others only need to switch to the helper.

### 1c. Currency setting
- **[confirmed]** No picker exists. No currency/country/language control in any settings component (grep for `currency` in `src` finds only the profile and widget paths listed here).
- **[confirmed]** The profile has a currency field: `src/features/profile/types.ts:7` `currency: string | null`; `src/features/profile/api/meApi.ts:20,29` sends it via `PUT /api/v1/me/profile`.
- **[confirmed]** It is always `"INR"` on write: `src/screens/onboarding/useProfileSetupScreenModel.ts:100` `currency: "INR"`; default at `src/features/profile/hooks/useSaveProfileMutation.ts:21` `vars.currency ?? "INR"`; `src/screens/settings/useSettingsAccountScreenModel.ts:84` `profile?.currency ?? "INR"`.
- **[confirmed]** It is never read for display. The only reads are the save path above.
- **[confirmed]** Foreign-currency captures are handled as "needs review": `src/features/widgetActions/utils/captureText.ts:9-19` `foreignAmountText` / `needsReviewText`; the comment says "only the user can say what it is in rupees".
- **[confirmed]** UPI pay link hard-codes the currency: `src/features/reminders/utils/payLinks.ts:133` `parts.push("cu=INR")`.

### 1d. Amount inputs
- **[confirmed]** One parser for all money fields: `src/utils/paise.ts:25-33` `parseAmountInputToPaise`. It strips every comma (line 26), accepts at most 2 decimals with `.` (line 3 regex), and caps at `MAX_AMOUNT_PAISE = 1_000_000_000` (line 6, which is ₹1 crore).
- **[confirmed]** Behaviour: `1,00,000` and `1,000,000` both parse to 100000. `1.234,56` is refused (null), not misread. Comma-decimal users get a rejection, not a wrong amount.
- **[confirmed]** Keyboards: `decimal-pad` in `src/features/transactions/components/bento/ManualAddAmountSection.tsx:104`, `src/features/budgets/components/bento/BudgetLimitAmountInput.tsx:52`, `src/features/categories/components/CategoryBudgetSection.tsx:43`, `src/features/reminders/components/ReminderActionDialogs.tsx:61`. `number-pad` (no decimal key) for the monthly budget at `src/features/profile/components/bento/ProfileGoalStep.tsx:70` and `src/features/settings/components/BudgetAlertScopeBlock.tsx:117`.
- **[inferred]** On a comma-decimal device, `decimal-pad` shows `,`, which the parser then refuses. The result is a "can't read this amount" message for those users.
- **[confirmed]** Onboarding goal input caps digits with an Indian-grouping example: `src/features/onboarding/utils/goalInput.ts:11` `(₹ 9,99,99,999 …)` (comment only).

### 1e. Charts
- **[confirmed]** Chart axes use `formatInrChartAxis`: `src/features/agent/components/AgentCashflowBarChart.tsx:121`, `src/features/analytics/components/CashflowChartChrome.tsx:6`, `src/features/analytics/components/compare/CompareCashflowColumn.tsx:11`.
- **[confirmed]** Compact labels everywhere go through `formatInrCompact` (53 importing files).

---

## 2. Locale formatting

- **[confirmed]** No locale is passed to date-fns anywhere. `grep "date-fns/locale"` returns 0. All month and day labels are English: `src/utils/buildMonthOptions.ts:18` `"MMMM yyyy"`; `src/screens/home/useHomeScreenModel.ts:141`; `src/features/reminders/utils/reminderDates.ts:70` `"EEEE d MMMM yyyy"`; `src/features/transactions/components/bento/ManualAddDateField.tsx:70` `"MMM d, yyyy"`.
- **[confirmed]** Date order is mixed: US-style `"MMM d, yyyy"` / `"MMMM d, yyyy"` (`ManualAddDateField.tsx:70`, `TransactionsDayBar.tsx:30`, `TransactionDetailScreen.tsx:37`) and day-first `"d MMM"` / `"d MMM yyyy"` (9 `"d MMM"` uses, e.g. `reminderActions.ts` due-date note). No DD/MM vs MM/DD numeric dates appear in the codebase.
- **[confirmed]** Clock format is fixed 12-hour in display: `"h:mm a"` at `src/utils/dateTime.ts:36`, `src/features/transactions/utils/transactionDisplay.ts:92`, `src/features/settings/components/SettingsTimeRow.tsx:44`, `src/features/limits/utils/limitsFormat.ts:25`, and 6 more. Storage is `"HH:mm"` (`SettingsTimeRow.tsx:14`, `useReminderEditorModel.ts:48`). No 24-hour display option.
- **[confirmed]** Week starts on Monday, hard-coded: `src/features/transactions/components/TransactionCalendarCard.tsx:19` comment "Week starts on Monday for Indian locale"; `:20` `WEEKDAY_LABELS = ["M","T","W","T","F","S","S"]`; `:23-25` `toMondayFirst`.
- **[confirmed]** Weekday names are English constants: `src/features/brokeReport/utils/reportFormat.ts:21-30` (`"Monday"`…, `WEEKDAY_SHORT`).
- **[confirmed]** Month cycle is the calendar month everywhere (`monthRangeIso`, `dates.ts:29-36`). No custom budget cycle start day was found. The `cycle` grep hits were animation progress bars, not budgets.
- **[confirmed]** `Intl` is used in 8 non-test places, all with `en-IN` except `src/utils/clockZone.ts:43` (`en-US`, internal zone parsing, which is fine).
- **[unknown]** Hermes `Intl.NumberFormat("en-IN")` support on Android was not verified against the Hermes or RN 0.81 docs. The code shows awareness of Hermes gaps: `src/features/reminders/utils/payLinks.ts:12-14` says "Hermes may not have [Unicode property escapes]". The `en-IN` grouping relies on Intl working; a device test is needed.

---

## 3. Timezone

- **[confirmed]** Stored zone overrides device zone: `src/utils/clockZone.ts:11` `storedZone`; `:23-25` `setStoredTimezone`; `:28-30` `clockTimezone()` returns `storedZone ?? getDeviceIanaTimezone()`. The file's header comment (lines 5-9) states the server decides scheduling in the stored zone.
- **[confirmed]** Device zone is sent to the backend: `src/features/settings/utils/syncDeviceTimezone.ts:13-24` writes `getDeviceIanaTimezone()` to settings when it differs. Called at `src/lib/appBootstrap.ts:233`. Setting type: `src/features/settings/types.ts:62-63` "IANA timezone the device last reported".
- **[confirmed]** Stored zone is applied on day change: `src/lib/dayChange.ts:24`, `:30`.
- **[confirmed]** Device zone is sent for analytics and recurring/reminder writes: `src/features/analytics/hooks/useMonthInsightsQuery.ts:21`; `src/features/recurring/hooks/useRecurringSheetModel.ts:139`; `src/features/reminders/hooks/useReminderEditorModel.ts:119,257`; `src/features/agent/api/agentApi.ts:230`.
- **[confirmed]** Month and day ranges are built from device-local dates: `src/utils/dates.ts:29-36` `monthRangeIso` (`formatISO(start)` of `new Date(year, m, 1)`), `:39-44` `dayRangeIso`. Sent as `from`/`to` at `src/features/transactions/api/transactionsApi.ts:57-58`, `monthPagesQueryOptions.ts:36`, `transactionListCache.ts:24`.
- **[inferred]** Mismatch: "today" uses the clock zone (`clockZone.ts`), but the month list and day filter use device-local boundaries. For a user whose device zone differs from their stored zone (travel, or a non-India device), the month edges and "today" can disagree by up to a day.
- **[confirmed]** Hard-coded Asia/Kolkata fallbacks: `src/features/brokeReport/api/reportsApi.ts:212` `text(item.timezone, "Asia/Kolkata")`; `src/features/reminders/api/remindersApi.ts:115` `nonEmpty(item.timezone) ?? "Asia/Kolkata"`. Fixtures `src/features/brokeReport/__fixtures__/reportFixtures.ts:12,66`.
- **[confirmed]** The Broke Report is IST by design: `src/features/brokeReport/utils/reportFormat.ts:117` `const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000`; `:119-125` `istParts`; `:135-136` `msUntilNextIstDay`. The hook is `src/features/brokeReport/hooks/useIstNow.ts:10-11` ("India midnight").
- **[confirmed]** The Home banner window is IST day 1-7: `src/features/brokeReport/utils/bannerRule.ts:4,9`. Also `src/features/brokeReport/hooks/useReportBanner.ts:16`.
- **[confirmed]** Settings copy says IST: `src/features/settings/components/SettingsEmailEditor.tsx:40` "Monday 08:00 IST", `:49` "1st of the month at 08:00 IST". `src/screens/settings/SettingsScreen.tsx:83` (IST).
- **[confirmed]** Device-zone helper has an IST comment only: `src/utils/deviceTimezone.ts:1` `/** IANA timezone … (e.g. Asia/Kolkata). */`.

---

## 4. Region features

### UPI
- **[confirmed]** `upi://pay` deep link: `src/features/reminders/utils/payLinks.ts:140-143` `buildUpiUri` returns `` `upi://pay?${queryString(query)}` ``. Query includes `cu=INR` (`:133`).
- **[confirmed]** UPI ID validation is `name@bank`: `src/features/reminders/constants.ts:28-29` `UPI_ID_PATTERN = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/`. Also `src/features/reminders/utils/reminderForm.ts:59-61` `parseUpiId`.
- **[confirmed]** Pay-now opens the link without a check: `src/features/reminders/utils/reminderActions.ts:40-44` ("`canOpenURL` is not used … the open is simply tried"). This is UPI-agnostic; no package names.
- **[confirmed]** Android manifest has no UPI app queries: `android/app/src/main/AndroidManifest.xml:10-16` declares only an https `VIEW` intent. No GPay, PhonePe, Paytm, BHIM package names. The app's pay path relies on the OS resolving `upi://`.
- **[confirmed]** UI copy: `src/features/reminders/components/ReminderEditor.tsx:169` `"Their UPI ID (optional)"`, `:182-188` ("…Pay now opens your UPI app"); `src/features/settings/components/SettingsRemindersCard.tsx:86` `"My UPI ID (to get paid)"`; `src/features/reminders/utils/nudgeQrCard.ts:105` `"Scan with any UPI app"`.
- **[confirmed]** Nudge tone copy: `src/features/reminders/utils/nudgeMessage.ts:37` "The UPI app is right there, just saying."
- **[confirmed]** Auto-detected source is labelled UPI: `src/features/transactions/detectedViaLabel.ts:15` `case "notification": return "UPI";`. A notification-detected transaction is assumed to be UPI.
- **[confirmed]** Narrative copy in the Broke Report: `src/features/brokeReport/copy/savage.ts:44`, `spicy.ts:44`, `copy/types.ts:10`.
- **[confirmed]** Impersonation guard names an Indian brand: `src/features/reminders/utils/payLinks.ts:35` `(?:[ ._-]?(?:app|pay|official|support|team|india))?`.

### Banks, phone, IDs
- **[confirmed]** Bank names in one placeholder: `src/features/transactions/components/bento/ManualAddTransactionEditor.tsx:87` `"e.g. ICICI to HDFC savings"`.
- **[confirmed]** No Aadhaar, PAN, IFSC, Razorpay or other Indian-ID logic (single grep, no hits).
- **[confirmed]** No phone-number parsing or formatting in `src` (17 files match "phone", all in other senses such as "weak phones").

### Sample data and onboarding
- **[confirmed]** Indian merchants in sample and reel data: Swiggy, Zomato, Zepto, Rapido, Blinkit, BigBasket, Ola, IRCTC, Apollo, Myntra, "Chai". Files: `src/features/tourPreview/utils/buildSampleMonth.ts`, `src/features/onboarding/components/reel/reelStory.ts`, `…/reel/scenes/VoiceScene.tsx`, `…/reel/scenes/QuickAddScene.tsx`, `src/features/appTour/constants/featureTours.ts`, `src/features/outbox/utils/pendingStatus.ts`, `src/widgets/dimeWidgetModel.ts`.
- **[confirmed]** Onboarding copy has no "India" wording. Only "IST" and "Indian grouping" in comments.

---

## 5. Localisation readiness

### Library and runtime
- **[confirmed]** No i18n library in `frontend/package.json` dependencies: no `i18next`, `react-i18next`, `@lingui`, `expo-localization`, `@formatjs`, `intl`.
- **[confirmed]** No `i18n`, `useTranslation` or `t("…")` in `src` (grep, 0 hits).
- **[confirmed]** `app.json` has no `locales` key; `app.config.js` has no locale config. Android resources: only `values` and `values-night` (`android/app/src/main/res`), no `values-xx`.
- **[confirmed]** No Play Store metadata folders in the repo (`fastlane/`, `metadata/`, `store*` absent).

### Hard-coded English
- **[confirmed]** 331 literal `label`/`title`/`subtitle`/`placeholder`/`accessibilityLabel` props in non-test TSX. Plus JSX text and template strings (not counted).
- **[estimate]** Total user-facing English strings, including JSX text and template literals: roughly 1,000 or more. Sampling of screens suggests strings sit in components directly, not in a constants file.
- **[confirmed]** Accessibility labels are English: 191 literal `accessibilityLabel=` props (sampled: `src/components/app/SplashBrandedShell.tsx:33` "Dime"; `src/components/categories/AddCategoryTrigger.tsx:23` "Add custom category").

### Pluralisation
- **[confirmed]** Hand-written two-form ternaries, English only: `src/features/auth/hooks/useConfirmSignOut.ts:22` (`"1 unsynced entry"` vs `…entries`); `src/features/brokeReport/components/ReportsListEditor.tsx:30`; `src/features/brokeReport/copy/seed.ts:30`, `:40`; `src/features/brokeReport/components/slides/WinSlide.tsx:63` ("day, not a rupee").
- **[inferred]** Languages with more plural forms (Arabic, Polish, Russian) will need ICU plural rules, not `=== 1`.

### String concatenation that breaks translation
- **[confirmed]** Sentences assembled from fragments with an amount in a fixed slot. The sentence shapes below are the ones documented in source comments (the runtime builders sit in the same files):
  - `src/features/widgetActions/utils/captureText.ts:25` doc "Added ₹250 · Swiggy";
  - `src/features/reminders/utils/reminderDetail.ts:43` doc "₹270 of ₹700 received · ₹430 left";
  - `src/features/reminders/utils/partPayment.ts:22-28` doc "₹300 paid · ₹700 left";
  - `src/widgets/dimeWidgetModel.ts:34` doc "₹X left of ₹Y" / "₹X over ₹Y";
  - `src/features/reminders/utils/reminderActions.ts:35` is runtime: `` `${title} (due ${format(due, "d MMM")})` ``.
- **[confirmed]** Joined with `" · "` and `" of "` in several places. Word order is fixed to English.

### RTL
- **[confirmed]** No RTL handling: 0 references to `I18nManager`, `isRTL`, `writingDirection`.
- **[confirmed]** Physical-side styles dominate. Directional keys in `src` (non-test): `left:` about 103 and `right:` about 57 (mostly absolute positioning), `marginLeft` 18, `marginRight` 10, `paddingLeft` 9, `paddingRight` 13, border-corner radii about 26. Only about 34 `start`/`end` keys (some are not style props).
- **[inferred]** Under RTL, the bento cards, the tab bar, chart labels and the Skia report slides would all mirror wrongly.

### Fit with longer text
- **[confirmed]** Skia-drawn text in the nudge QR card has fixed sizes and maximum line counts: `src/features/reminders/utils/nudgeQrCard.ts:102-108` (`paragraph(input.title, INK, 68, Bold, 2)`, note max 3 lines, UPI ID max 2). Long German or Finnish strings would clip.
- **[confirmed]** Shared report images (`src/features/brokeReport/utils/shareReport.ts`) render text through Skia. A translation would need the slide layout to be re-checked.

### Accessibility
- **[confirmed]** Slide accessibility text is English and uses Indian grouping: `src/features/brokeReport/utils/slideAccessibility.ts:13-14` ("₹ 18,620, not ₹18.6k").

---

## 6. Settings and onboarding

- **[confirmed]** No currency, country, timezone or language picker in Settings. Settings sections are reminders, email, appearance, account (`src/features/settings/components/*`, `src/screens/settings/*`).
- **[confirmed]** First-sign-in defaults: currency literal `"INR"` (`useProfileSetupScreenModel.ts:100`); timezone is the device IANA zone, auto-synced at launch (`syncDeviceTimezone.ts`, `appBootstrap.ts:233`); reminder defaults `src/features/settings/types.ts:86-101`: daily expense reminder `"20:00"` (line 89), money reminder `"09:00"` (line 97), quiet hours `"22:00"`-`"08:00"` (lines 100-101). These are wall-clock values with no zone, and assume an Indian daily rhythm.
- **[confirmed]** The profile setup goal copy says "Monthly budget in ₹ (optional)" (`ProfileGoalStep.tsx:67`).
- **[confirmed]** `app.json`: `"name": "Dime"`, `"versionCode": 8`, no locale or region keys. `app.config.js` adds only permissions, cleartext, OTA URL and signing; no locale or region settings.

---

## 7. Notifications

- **[confirmed]** Exactly one local scheduling call: `src/lib/notifications/dailyExpenseReminderSchedule.ts:45-58` `Notifications.scheduleNotificationAsync` with a `DAILY` trigger, `hour` and `minute` from the user's setting. Copy is English (lines 48-50: "Log today's expenses").
- **[inferred]** `expo-notifications` DAILY triggers fire on the device's local clock. If the user's stored zone differs from the device, the reminder time follows the device, not the stored timezone. Not verified against the library docs (Context7 not called).
- **[confirmed]** Money reminders carry a zone per reminder: `src/features/reminders/types.ts:38`, `:53`, `:69` (`timezone`). The server fires them; the client only has `remindersApi.ts:115` with the Asia/Kolkata fallback.
- **[confirmed]** Notification times use 12-hour `h:mm a`: `src/utils/dateTime.ts:35-36` `formatNotificationTime`.
- **[unknown]** Whether server-side push timing (quiet hours, reminder times) uses the stored zone was not checked; that lives in `api/`, which is out of scope.

---

## Patterns to follow (for a multi-region change)

- Money: route every display through `src/utils/currency.ts`. Add a currency-aware variant and migrate the 6 bypasses listed in 1b first.
- Input: `parseAmountInputToPaise` already refuses rather than guesses. A locale-aware decimal separator would need to sit in front of it, not replace it.
- Time: `clockZone.ts` is the right seam. Move `monthRangeIso`/`dayRangeIso` (`dates.ts:29-44`) onto `clockTimezone()` so "today" and the range agree.
- Fallbacks: remove the `"Asia/Kolkata"` literals (`reportsApi.ts:212`, `remindersApi.ts:115`) and `"INR"` literals (`useProfileSetupScreenModel.ts:100`, `useSaveProfileMutation.ts:21`, `useSettingsAccountScreenModel.ts:84`).
- Copy: no i18n library exists. Pick one (`expo-localization` for the locale plus an ICU-capable library) before extracting strings. The 331 literal props are the first batch.

## Unknowns
- Hermes `Intl` behaviour with `en-IN` on Android (needs a device test or a docs check).
- Whether the API (`api/`) also assumes INR or IST in its defaults and in the agent's SQL views. Out of scope for this audit.
- Whether `expo-notifications` DAILY triggers are device-local (inferred only).
- Total string count (estimate only).
- Whether any non-test ₹ literal is unreachable (not checked).
