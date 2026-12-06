# Dime: money features, product walkthrough (WS3)

Repo: `C:\Dime` (HEAD `4394f94`, branch `main`). Date: 2026-12-06. Read-only; no repo file was edited.
Method: Grep and Read over `frontend/src` and `api/src`. No code graph: `graphify-out/` does not exist and building it writes into the repo, so every "who calls X" answer below is Grep-based.
Built on: `C:\Dime\docs\audit\phase1-frontend-flows.md` (screen inventory and F-01 to F-24). Corrections and new findings are in section 9.

Evidence conventions: `path:line` is the cited location. "Observation" means something a designer or PM may want to look at; it is not a confirmed bug unless marked CONFIRMED in code.

---

## 0. Words the user sees vs. the code

| User-facing word | Code meaning | Where |
|---|---|---|
| Expense / Money out | debit (`type = debit`) | `ManualAddAmountSection.tsx:40,56` |
| Income / Money in | credit (`type = credit`) | `ManualAddAmountSection.tsx:41,57` |
| Spend, Income, Transfer, Payback | `kind`: how a row counts. Only Spend, Income and Transfer are offered on add. Payback appears only on an existing payback row | `ManualAddAmountSection.tsx:44-52,123`; `features/transactions/types.ts:10` |
| Recurring (list filter) | a debit whose category has a recurring scope (rent, subscriptions). It is NOT "a recurring item" | `features/transactions/utils/monthListFilter.ts:83,96-106` |
| Flexible (list filter) | a debit with an everyday (spend) or no category | `monthListFilter.ts:96-106` |
| Scheduled | a row dated after the user's today. It counts nowhere until its day | `features/transactions/utils/scheduled.ts:26-30` |
| Upcoming | a recurring occurrence not yet posted; drawn as a ghost row on the calendar, never counted | `screens/transactions/useTransactionsScreenModel.ts:110-160` |
| Paid back / Pays back | an offset link between a spend and a credit | `features/transactions/components/PaidBackSection.tsx:117-118` |
| Needs review | a flag on a row (captures only, plus manual edits that clear it) | `api/src/features/transactions/service.ts:525`; `TransactionDetailScreen.tsx:190-197` |

---

## 1. Transactions tab (calendar and list)

**Purpose.** The ledger: browse money in and out by day and by month, filter, and open a transaction.

**Entry points.**
- Bottom tab "Transactions": `navigation/MainTabNavigator.tsx:174-180`.
- Home links in with `mode: "list"` and a month (`screens/home/useHomeScreenModel.ts:204-207`).
- Budgets category row opens a category list (`screens/budget/useBudgetScreenModel.ts:167-170`).
- Insights opens a day list and payee lists (`screens/analytics/useAnalyticsScreenModel.ts:181,193,213`).
- Agent deep links: `features/agent/utils/agentDeepLink.ts:48,63,82`.
- Route params (`navigation/types.ts:8-15`): `mode`, `year`, `monthIndex0`, `kind`, `categoryId`, `payee`. They only seed the view; the user can change everything.

**Screens and navigation.**
- Root: `screens/transactions/TransactionsScreen.tsx`. A segmented control "List | Calendar" sits above the body (`:34-38`, `:126-141`). List is the first option.
- List mode: `TransactionsMonthList` (`:143-162`).
- Calendar mode: a FlashList with the calendar card as its header, the selected day's rows below, and a day footer (`:164-224`).
- Tapping a row pushes `TransactionDetail` (`screens/transactions/TransactionsScreen.tsx:115`, `useTransactionsScreenModel.ts`).

**Step-by-step flow.**
1. Open the tab. The view mode comes from `stores/transactionsViewStore.ts:12` (default `list`). The current month is shown.
2. Switch view with the segmented control. The mode, month and list filters are kept while the user switches back and forth (`useTransactionsScreenModel.ts:294-296`).
3. Change month with the arrows. The window is the last 12 months (`features/transactions/constants/transactionsCalendar.ts:2`). `canGoNextMonth` is false on the current month (`hooks/useTransactionsCalendarSelection.ts:138`), so no future month can be browsed.
4. Calendar: tap a day to select it. Each day shows spend intensity (`utils/computeMonthSpendIntensities.ts`). Days with upcoming recurring items get a marker. The card line "Upcoming ₹X this month" is at `components/TransactionCalendarCard.tsx:103`.
5. The selected day lists its rows. The header shows the net total and an add button (`TransactionDayCardHeader`, `TransactionsScreen.tsx:194-201`). The footer shows count, income, expense and upcoming total (`:213-221`).
6. List: a filter bar sits under the month header (`screens/transactions/TransactionsMonthList.tsx:128`). Chips, in order: Type (All, Expense, Income, Recurring, Flexible), Category, Payee, Amount (range slider), Sort (Newest, Oldest, Highest amount), and a search field placeholder "Search payee or note" (`features/transactions/components/filters/TransactionFilterBar.tsx:149-200,264`). "Clear all filters" appears when any filter is set (`:441`).
7. Filters do not apply in calendar mode. The calendar branch has no filter bar (`TransactionsScreen.tsx:164-224`).

**Scheduled and upcoming rows.**
- Scheduled rows appear as the first section of the list, only for the current month. Their source is `GET /transactions/scheduled`, which is not month-bounded, so every future-dated row shows there (`screens/transactions/useTransactionsMonthListModel.ts:127-137`; `features/transactions/utils/monthListFilter.ts:378-384`).
- Upcoming ghost rows come from `GET /recurring/month`. They appear on today and future days in the calendar (`useTransactionsScreenModel.ts:110-125`). Tapping one opens the item's editor, not the occurrence (`:144-160`).

**List variants (stack screen `TransactionsList`).** Route union at `navigation/types.ts:96-133`. Screen `screens/transactions/TransactionsListScreen.tsx:25`, model `useTransactionsListScreenModel.ts`.
- `day`: every row on one date, newest first (`:206-210`). From Insights.
- `payee`: one payee. `direction: "debit"` reads "Who you paid"; `"credit"` reads "Who paid you" (`navigation/types.ts:113-114`). From Insights (two entries, one per direction).
- `category`: one category, with a month summary card when no date range is set (`:89`, `:217`). From Budgets and Home.
- `recurring`: every row one recurring item has posted, all time (`:213-215`). From the Budgets recurring rows.
- Title and subtitle: category or payee or recurring name, then "N transactions · Month" (`:296-308`).

**States.**
- Month list loading: spinner (`TransactionsMonthList.tsx:52-57`). Calendar: month and day loading placeholders (`useTransactionsScreenModel.ts:442-449`).
- Month list error with no rows: an EmptyState with no retry button (`TransactionsMonthList.tsx:58-63`).
- Empty: copy depends on the filter (`screens/transactions/listEmptyCopy.ts`). "Clear filters" is offered when filters are active (`TransactionsMonthList.tsx:66-75`).
- Calendar empty day: a placeholder with an "Add expense" button (`TransactionsScreen.tsx:204-212`).
- Paging: footer loader and footer error (`TransactionsMonthList.tsx:94-110`).
- Offline: a banner for the whole app (`MainTabNavigator.tsx:139`). Queued rows show a "waiting to sync" pill.

**Backend.** `GET /api/v1/transactions` (filters), `GET /transactions/month-summary`, `GET /transactions/scheduled`, `GET /recurring/month`, `GET /recurring?kind=` (to resolve an upcoming row to its item), `GET /categories`. Route definitions: `api/src/features/transactions/routes.ts:52-94`.

**Observations.**
- Default view is inconsistent in the code. The store defaults to list (`stores/transactionsViewStore.ts:12`) and the screen comment says list is the default (`TransactionsScreen.tsx:34`). The route type comment says "the default is the calendar" (`navigation/types.ts:27`).
- The Type filter "Recurring" means a recurring-scoped category, not a recurring item. Users who set up a recurring income or bill may expect it to match the Recurring section on Budgets. Naming risk.
- A scheduled one-off dated next month appears in the current month's list under Scheduled, but not in the calendar. There is no calendar view of it.
- Calendar mode has no filters, and the summary error flag is returned by the model (`useTransactionsScreenModel.ts:504`) but nothing in `TransactionsScreen.tsx` uses it. A failed month summary is therefore not surfaced in calendar mode (observation; not seen on a device).
- The list-mode error branch has no retry (`TransactionsMonthList.tsx:58-63`). The category and payee list screen does have one (`TransactionsListScreen.tsx:147-152`).
- Dead code: `TransactionsBentoHeader` and `TransactionsMonthBentoCard` are exported (`features/transactions/components/bento/index.ts`) but no screen renders them (Grep, confirmed).

---

## 2. Adding a transaction

**Purpose.** Record one expense or income by hand, with the amount, kind, counterparty, category, note, and date.

**Entry points.**
- FAB action "Add transaction": `components/navigation/DimeTabBarFabActions.tsx:138-152`; handler `navigation/MainTabNavigator.tsx:81-83`.
- Day add button in the calendar header and empty day (`TransactionsScreen.tsx:200,209`; `hooks/useTransactionQuickAddActions.ts:32`). Passes `presetDate`.
- Widget "add" card and deep link `dime://add?focus=amount&payee=&note=&date=` (`lib/deepLinks/runDeepLinkIntent.ts:27-30`; `lib/deepLinks/deepLinkUrls.ts:22-30`). Presets: `focusAmount`, `presetDate`, `presetPayee`, `presetNote`.
- Foreign-currency capture review (widget): `features/widgetActions/utils/openCaptureReview.ts:13-17` opens the form with payee and note "Read as USD 12.00".
- Notification action `manual_add` (`api/src/features/notifications/emitter.ts:131`; `lib/notifications/useNotificationOpenHandler.ts:37-39`). Opens the blank form, no presets.

**Screens.** Stack screen `ManualAddTransaction` (`navigation/MainStackNavigator.tsx:184-187`; params `navigation/types.ts:63-76`). Editor component `features/transactions/components/bento/ManualAddTransactionEditor.tsx`. Screen model `screens/transactions/useManualAddTransactionScreenModel.ts`. Form state `features/transactions/hooks/useManualAddTransactionForm.ts`.

**Card order on the form** (`ManualAddTransactionEditor.tsx`):
1. Amount card: kind segmented control and the amount field.
2. Category card, shown only for expenses or a recurring-locked row (`:160`).
3. Counterparty card: search field and type chips Shop, Person, Transfer, Unknown (`:77-82`).
4. Note.
5. Date and time (`components/bento/ManualAddDateField.tsx`).
6. Save.

**Step-by-step flow.**
1. **Amount.** Native decimal keyboard, auto-focused, with a ₹ prefix (`ManualAddAmountSection.tsx:99-112`). The parser rejects negatives, letters, a third decimal, zero, and amounts above 1,00,00,000 (`utils/paise.ts:6,25-33`; audit F-06 covers the messages). The amount colour follows the kind: red for spend, green for income, grey for transfer (`ManualAddAmountSection.tsx:80-90`).
2. **Kind** (`ManualAddAmountSection.tsx:44-48`). Spend sets money out. Income sets money in. Transfer keeps whichever direction is chosen and shows "Money out" or "Money in" (`:55-58`). The form's `setKind` and `setTxType` keep kind and direction in step (`useManualAddTransactionForm.ts:50-70`).
3. **Category** (expenses only).
   - Chips of the user's everyday categories (`features/transactions/utils/manualAddCategoryUtils.ts:122-130`). The system "Income" category is hidden from this list by name.
   - Income gets its category automatically (`manualAddCategoryUtils.ts:6-10`).
   - "Add" creates a custom category inline. Capped at 15 (`screens/transactions/useManualAddTransactionScreenModel.ts:140-155`; `features/categories/constants/limits.ts:1`).
4. **Counterparty.** A text field with suggestions. The user's own payees come first, then catalogue brands. Picking one fills the name, brand and counterparty type, and fills the category only if the form is an expense with no category yet (`features/payees/hooks/useCounterpartySelect.ts:38`). Picking the Transfer chip also sets kind to Transfer (`useManualAddTransactionForm.ts`, `setCounterpartyType`). Detail is in section 6.
5. **Note.** Free text, no length cap (audit F-20).
6. **Date and time.** Date picker bounds: earliest 1 Jan 2000 (`utils/dates.ts:17`), latest the end of today plus two calendar months (`utils/dates.ts:24-26`). The server enforces the same two months: `SCHEDULE_AHEAD_MONTHS = 2` (`api/src/core/timezone.ts:115`) and the message "A transaction can be dated at most 2 months ahead." (`api/src/features/transactions/schemas.ts:99,113-116`). A future date shows the hint "Scheduled · counts from <day>" (`features/transactions/utils/scheduled.ts`).
7. **Save.** Posts to `POST /api/v1/transactions` (`features/transactions/api/submitTransactionApi.ts:306`). The body always includes `kind`.
8. **After save**, one follow-up hint is picked by priority (`features/transactions/hooks/useManualSaveFollowUps.ts:20-46`):
   - possible duplicate: "Undo deletes it";
   - possible recurring match: "is this your <item> bill?" (links the row to the occurrence);
   - income from a person: "paying you back for something?" (opens the Paid back picker).
9. **Toasts.** "Transaction added", "Scheduled for 5 Dec" (`useManualAddTransactionScreenModel.ts:235-240`), or "Saved offline. It will sync when you're back online."

**Validation.** Save is disabled only when the amount is empty or zero (`ManualAddTransactionEditor.tsx:133-135`). Any other problem shows the generic alert "Check fields" (`useManualAddTransactionScreenModel.ts:217-221`). Audit F-06 has the detail.

**States.** Saving: the Save button shows loading. Error: a toast with Retry (`useManualAddTransactionScreenModel.ts`). Offline: queued into the outbox. Unsaved input is dropped when the user leaves, with no prompt (audit F-05).

**Backend.** `POST /api/v1/transactions`. Server path: `api/src/features/transactions/service.ts:559-566` (`manualKind`) then `createTransaction` (`:455-545`).

**Observations.**
- **Kind inference is bypassed by the form.** The server reads "refund", "cashback", "reversal" and "chargeback" on a credit as Payback, and "ATM", "self transfer" and card-bill phrases as Transfer (`api/src/features/transactions/kind-rules.ts:4-25`). It does this only when the request has no `kind` (`service.ts:559-562`). The manual form always sends `kind`, defaulting to `"spend"` (`useManualAddTransactionForm.ts:25`, payload at `:138`). So a manual refund typed on a credit becomes Income unless the user picks a kind, and Payback cannot be picked at all (see section 3).
- A duplicate check runs on every manual save (same type, amount, payee and day), but for manual rows it only reports `possible_duplicate_of`. It flags the row for review only for captures (`service.ts:525`, `CAPTURE_SOURCES` at `:455`).
- Idempotency covers exact retries only (`service.ts:456-459`).

---

## 3. Transaction detail, edit, delete and undo, paid back and refunds

### 3a. Detail

**Entry.** Tap a row in any list. Notifications resolve a transaction from the cache (`lib/notifications/useNotificationOpenHandler.ts:62-72`). Route `TransactionDetail: { transaction, openPaidBack? }` (`navigation/types.ts:94`; `MainStackNavigator.tsx:194-202`).

**Layout** (`screens/transactions/TransactionDetailScreen.tsx`).
- Header: category icon, merchant name, close button (`:103-149`).
- Hero (from `:150`): amount coloured by kind (credit, debit, or grey for transfer), category chip, badges (`:150-190`; badge rules in `features/transactions/utils/transactionDisplay.ts:48-60`).
- "Needs review" card with "Looks right" when `needs_review` is true (`:190-197`).
- Meta rows: Date, Time, Source (how it was captured), Notes (`:211-231`).
- Paid back section, hidden for scheduled rows (`:235-241`).
- Actions: Edit and Delete (`:244-260`).

### 3b. Paid back (offsets)

Component: `features/transactions/components/PaidBackSection.tsx`.
- Shown for a spend (expense, kind spend) or for a credit (kind income or payback). Hidden for sample tour rows and optimistic rows (`:47-56`).
- Spend: heading "PAID BACK". Lists linked credits with an Unlink button, then "Link money you got back" (`:117-118,130-164`).
- Credit: heading "PAYS BACK". Lists linked spends, then "Link to a spend".
- Picker: titled "Who paid you back?" or "What did this pay back?" (`:172`). Candidates load on open. Empty copy: "Nothing to link yet. Candidates are money received (or spends) within 45 days." (`:177`).
- Each credit gets a summary sentence: "₹X pays back spends · the other ₹Y counts as income" (or "…lowers your spend" for a payback, or "…so it isn't income" when nothing is left) (`features/transactions/utils/paybackSummary.ts:9-29`).
- Link calls `POST /transactions/offsets`. Unlink calls `DELETE /transactions/offsets/:id`. Unlink is one tap with no confirm (audit F-13).

**Candidate rule** (server, `api/src/features/transactions/offsets.ts:62,191-205`). For a credit: spends in the 45 days before it (plus one day after) with enough unlinked amount, meaning at least what is left on the credit or within 10% of it. For a spend: credits in the 45 days after (plus one day before). The UI copy does not mention the amount rule.

### 3c. Refunds: the two routes

The app has two ways to record money back for a purchase. They do not produce the same totals.

- **Route A (the in-app picker).** Record the refund as Income, then link it to the original spend with "Link money you got back". The linked part is "not income", and it lowers spend in the spend's own month (`paybackSummary.ts`; `offsets.ts`).
- **Route B (kind Payback).** A credit with kind `payback` lowers spend directly. It is created only by the AI capture parse (`api/src/features/ingest/pipeline.ts:92-97`) or by a client that sends no kind (`kind-rules.ts:25`). The manual form cannot choose it. The Payback segment appears only when the row is already a payback (`ManualAddAmountSection.tsx:123`).

**Observation.** The manual form offers no way to create a payback, and the keyword inference that would create one is skipped (section 2). Designers should decide which route the UI teaches, and whether a typed "refund" should become Payback.

### 3d. Edit

- Screen `EditTransaction` (`navigation/MainStackNavigator.tsx:189-192`; params `navigation/types.ts:77-81`). Model `screens/transactions/useEditTransactionScreenModel.ts`. Same editor as Add, pre-filled.
- Recurring-posted rows lock the category: a read-only chip "Recurring category" with a Change link (`useEditTransactionScreenModel.ts:129-141`; `ManualAddTransactionEditor.tsx:160-170`).
- Save sends only changed fields, guarded by the `updated_at` the edit started from (`useEditTransactionScreenModel.ts:248-275`; `PATCH /api/v1/transactions/:id`).
- Stale (409): the app shows the current version and closes the editor (`:292-295`).
- Invalid form: "Check fields / Enter a positive amount and a counterparty name." (`:262-266`).
- Sample tour rows are never saved; Save just closes (`:249-252`).
- No unsaved-change guard (audit F-05).

### 3e. Delete and undo

1. Tap Delete. Confirm sheet "Delete transaction?" with body "This removes it from Home, Insights, and budgets. You can undo it for a few seconds afterwards." (`TransactionDetailScreen.tsx:267-275`).
2. Confirm calls `DELETE /api/v1/transactions/:id`. The server soft-deletes (`api/src/features/transactions/service.ts:738-765`).
3. The screen closes and a toast "Transaction deleted" offers Undo for 5 seconds (`useTransactionDetailScreenModel.ts:24,78-93`).
4. Undo calls `POST /transactions/:id/restore` (`service.ts:767-790`). The row returns with its paybacks and its budget effect. Toast "Transaction restored".
5. Offline: the delete is queued, and Undo discards the queued delete (`features/transactions/hooks/useDeleteTransactionMutation.ts:30`; restore variables at `useRestoreTransactionMutation.ts:16-22`).

**Recurring side effect.** Deleting a row that came from a recurring item records a skip, so the poster never posts that occurrence again (`service.ts:751-752`). Undo removes the skip (`service.ts:779`).

**Observations.**
- If restore hits a recurring occurrence that now has a row again, the server returns 409 with "That recurring occurrence has a transaction again. Remove it to restore this one." (`service.ts:775-778`). The app shows only "Could not restore it." (`useTransactionDetailScreenModel.ts:92`).
- After the 5-second toast, the server still accepts restore (no time limit found in the restore path). The undo window is a UI rule only.
- **Receipt and voice are not visible anywhere in the app today (Grep, confirmed).** `TransactionDetailMetaCard` renders the receipt image and voice player (`features/transactions/components/bento/TransactionDetailMetaCard.tsx:57-107`), but no screen imports it. `TransactionDetailHeroTile` is also unrendered. The attachment components (`TransactionAttachmentMedia.tsx`, `ReceiptImageViewer.tsx`) are reachable only through that card. Commit `4bbc042` (2026-06-21, "Refactor navigation and enhance analytics screens") removed the card from `TransactionDetailScreen.tsx`. The owner should confirm this was intended.
- "Looks right" marks a flagged row as checked. It sends an empty edit, which clears `needs_review` on the server (`useTransactionDetailScreenModel.ts:121-131`).

---

## 4. Receipt and voice capture

### 4a. How a capture starts

| Start | Where | Gallery | Notes |
|---|---|---|---|
| FAB "Add transaction from photo" | `components/navigation/DimeTabBarFabActions.tsx:157-172` → `features/transactions/hooks/useReceiptCameraTransaction.ts` | No: camera only (`:50`, `launchCameraAsync`) | Blocked state shows a badge and a toast with the reset time |
| FAB "Add transaction with voice" | `DimeTabBarFabActions.tsx:188-200` → `features/transactions/hooks/useVoiceCaptureSession.ts` | Not applicable | Mic recording |
| Home-screen widget: scan, gallery, voice, add | `features/widgetActions/components/WidgetActionsRoot.tsx:36-44`; modes in `utils/parseCardUrl.ts:13` | Yes, only here (`features/widgetActions/hooks/usePickedCapture.ts:87-99`) | Widget polls the job and shows status |
| Deep link `dime://scan` | `navigation/MainTabNavigator.tsx:102-123` | No | Opens the camera unless today's limit is used up |

**Permissions.**
- Camera: a rationale screen is shown before the system dialog (`useReceiptCameraTransaction.ts:37-47`). On denial, an alert "Camera access needed" with no Settings button (audit F-08).
- Microphone: asked on the voice path (`useVoiceCaptureSession.ts`; audit F-08 covers the dead end).

**Daily limits.** The FAB reads `GET /api/v1/limits`. Receipt and voice each have a daily count (`features/limits/utils/limitsFormat.ts:78-107`). Copy when used up: "You've used all N … for today. Resets …". Pause copy: "Paused for now". Server defaults: 10 receipts and 10 voice notes per user per day (`api/src/core/env.ts:70-71`). Deployed values may differ.

### 4b. Recording and upload

- **Receipt.** Camera, then "Preparing photo…" and "Uploading receipt…" on the busy overlay (`ReceiptScanBusyOverlay.tsx`; `useReceiptCameraTransaction.ts:78-90`). One idempotency key per photo (`:70`). Upload `POST /api/v1/transactions/receipt` (multipart, 202 with `job_id`), `features/transactions/api/submitTransactionApi.ts:375`. Server route `api/src/features/ingest/routes.ts:78-108`.
- **Voice.** Recording with a "Listening — tap stop when you are done" line (`useVoiceCaptureSession.ts:307-309`). No time limit or auto-stop (audit F-19). Discard asks "Discard recording?" (`:89-100`). Upload `POST /api/v1/transactions/voice`, `submitTransactionApi.ts:385`; server route `ingest/routes.ts:111-153`. Refuses CAF audio (the server cannot decode it).
- **Size limits.** Receipt 10 MB, voice 15 MB (`api/src/core/env.ts:53-54`). Client upload timeout 60 s (`features/transactions/api/submitTransactionApi.ts:44`).
- **Formats.** Receipt: JPEG, PNG, WebP or HEIC (magic-byte sniffed, `ingest/routes.ts:33,95`).
- **Offline.** The capture is queued (`enqueueCapture`). The app says "Saved. It will be read when you're back online." (`useReceiptCameraTransaction.ts:117-119`). Queued captures appear as a Pending chip on Home, with Retry and Discard (`features/outbox/components/PendingSheet.tsx`; `HomeContent.tsx:61`).

### 4c. Processing (server)

- The queue consumer claims the job, runs the AI parse, and then posts (`api/src/features/ingest/consumer.ts:103-160`; `pipeline.ts:118-170`).
- Non-INR amounts are never converted. The job ends with a review result and no row (`pipeline.ts:121`, `needsRupees` at `:103-115`).
- A parse with low confidence is saved but flagged `needs_review` (`pipeline.ts:156`).
- Kind comes from the AI parse. A cash withdrawal becomes Spend only if the user's setting counts ATM cash as spend (`pipeline.ts:92-97`).
- A printed date is the day at local noon (`pipeline.ts:127-132`). A date more than two months ahead is replaced by the capture time, and a date within the window becomes a scheduled row flagged for review (`service.ts:486-496,525`).
- Category: the AI's category id or name is used only if it matches a visible spend category (`service.ts:339-357`).
- Duplicate: same type, amount, payee and day as another row. The row is saved and flagged `needs_review` (`service.ts:525`; `repository.ts:159-170`).
- Exact retries do not duplicate (job identity hash, `pipeline.ts:154`).

### 4d. Results the user sees

- **Success.** A row appears through realtime (`useReceiptCameraTransaction.ts:121-124`). A notification says what was added. Its body mentions a possible duplicate or low confidence (`pipeline.ts:161-170`). Row badges show "review" (`features/transactions/utils/transactionDisplay.ts:62`). The app has no review queue or review filter (the Type chips in `monthListFilter.ts:83` do not include one).
- **Foreign currency.** Nothing is posted. Notification "This amount is not in rupees", body "…add it manually with the rupee amount." Tapping it opens a blank manual form (`pipeline.ts:103-115`, `emitter.ts:131`). In the widget, the card says "That receipt is in USD 12.00. Enter the rupee amount" (`features/widgetActions/utils/captureText.ts:17-22`; `settleCapture.ts:89-96`) and opens the form with the payee and "Read as USD 12.00" (`openCaptureReview.ts`).
- **Failure.** After retries, a notification "We couldn't read this receipt. Try again or add manually." (or the voice equivalent) (`consumer.ts:72-73`). The widget says "Couldn't read that. Try again or add it by hand" (`captureText.ts:6`). A dead-lettered job is also failed and notified (`consumer.ts:209-229`).
- **Widget progress.** The widget polls `GET /api/v1/ingest/jobs/:id` (`features/widgetActions/utils/pollIngestJob.ts`; `ingestJobApi.ts:40`; `api/src/features/ingest/routes.ts:155`). The `needs_review` status is sent only to clients that announce the `review` capability (`routes.ts`, `clientSupportsReview`).

**States, end to end.** Blocked by limit (FAB caption and toast), paused, idle, launching, uploading (overlay), queued offline (outbox chip), processing (widget only), success, needs review, failed.

**Observations.**
- The in-app camera path shows no processing state after "Receipt added for processing" (`useReceiptCameraTransaction.ts:122`). Only the widget shows progress.
- The foreign-currency notification opens an empty form. Only the widget opens it pre-filled.
- Gallery import exists only in the widget. Not in the FAB.
- A captured receipt cannot be viewed in the app (section 3e).

---

## 5. Categories

**Purpose.** Group everyday spending, and set a monthly cap per category.

**Model.**
- **Default (system) categories.** Everyday: Bills & Utilities, Education, Entertainment, Food & Dining, Health, Income, Other, Shopping, Transport, Travel (`api/migrations/0001_init.sql:37-47`). Recurring: Rent, Subscriptions, Utilities, Internet & phone, EMI & loans, Insurance, Investments & SIP, Fees & tuition, Other expense (recurring expense); Salary, Freelance, Rental income (recurring income) (`api/migrations/0007_recurring_categories.sql:10-22`).
- **Scopes.** `spend` (everyday), `recurring_expense`, `recurring_income` (`api/src/features/categories/schemas.ts:39-46`). The list endpoint defaults to `spend`.
- **Custom categories.** Created as everyday (spend) categories. The create schema has no scope field (`api/src/features/categories/schemas.ts:10-12`). Name 1 to 40 characters (`schemas.ts:10`; UI `CustomCategoryEditor.tsx:97`). Maximum 15 per user (`api/src/features/categories/schemas.ts:5`; `frontend/src/features/categories/constants/limits.ts:1`).
- **Icons and colours.** 21 Lucide icons (`frontend/src/features/categories/constants/customCategoryPresets.ts:4-25`) and a colour palette, default the first colour (`:31-35`).

**Entry points.**
- Budgets "All categories" header, "Add" (`screens/budget/BudgetScreen.tsx:166-171`, `handleAddCustomCategory`).
- Category row on Budgets, edit (`screens/budget/useBudgetScreenModel.ts:160-163`).
- Inline "Add" chip in the transaction form, with `origin: "manual-add"` (`navigation/types.ts:82-84`).

**Screens.** `CreateCustomCategory` (`navigation/MainStackNavigator.tsx:214-217`), `EditCategory` (`:219-222`). Models `screens/categories/useCreateCustomCategoryScreenModel.ts`, `screens/categories/useEditCategoryScreenModel.ts`.

**Step-by-step flow.**
1. **Create.** Name, icon, colour, and an optional monthly budget. At the limit, the alert "Limit reached: You can add up to 15 custom categories." (`useCreateCustomCategoryScreenModel.ts:35,50-53`). The budget is saved with `PUT /budget/categories/:id` (`:67`).
2. **Edit.** Rename, icon, colour, budget. One PATCH carries the field changes and the budget change (`screens/categories/useEditCategoryScreenModel.ts:112-125`). Clearing the budget removes it (`budget_amount: null`, `:125`). Bad budget: alert "Invalid budget" (`:112-114`).
3. **System categories.** Fields are disabled (`useEditCategoryScreenModel.ts:94`). Delete is not offered (`:186-188`).
4. **Delete.** A sheet shows the impact: `GET /categories/:id/delete-impact` gives the transaction count and whether a budget goes with it (`api/src/features/categories/service.ts:190-198`). The user must pick a category to move the transactions to. Without one, the server refuses: "Choose a category to move transactions to before deleting." (`service.ts:211-212`). Then `DELETE /categories/:id` with the reassign target.

**States.** Category pickers show loading. Category lists have an empty state. Error states for these screens were not traced in depth.

**Backend.** `GET /categories?scope=`, `POST /categories`, `PATCH /categories/:id`, `GET /categories/:id/delete-impact`, `DELETE /categories/:id`, `PUT /budget/categories/:id`, `DELETE /budget/categories/:id` (`api/src/features/categories/routes.ts:18-37`; `api/src/features/budgets/routes.ts:28,46`).

**Observations.**
- The "Income" category is recognised by its name (`manualAddCategoryUtils.ts:10,22,130`). This works only because system categories cannot be renamed (`fieldsDisabled`).
- Delete always needs a reassign target, even when the transaction count is zero (`service.ts:211-212` has no count check). Designers may want the sheet to skip the picker in that case.
- Custom categories cannot be recurring. Recurring categories are created through the recurring editor only (`features/recurring/utils/recurringForm.ts:33`).

---

## 6. Payees (counterparties)

**Purpose.** Pick who or what a transaction is with, reuse earlier names, and attach a brand (logo and category).

**Concept.** A "payee" is a counterparty name grouped by a normalised key. The user sees names as they were typed. The grouping is invisible. "SWIGGY", "swiggy " and "Swiggy" count as one payee in payee filters and payee lists.
- Normaliser: lower-case, then every run of characters that is not a letter, combining mark or digit becomes one space (`api/src/features/transactions/dedupe.ts:7-13`). The client mirrors it (`frontend/src/features/transactions/utils/payeeKey.ts:17-25`), and keeps Tamil and Hindi vowel signs.
- Empty name becomes "unknown" (`payeeKey.ts:27-36`).
- Counterparty type: merchant, person, self_transfer, unknown (`api/src/features/transactions/dedupe.ts`; `components/CounterpartySearchField.tsx`).

**Search field.** `features/payees/components/CounterpartySearchField.tsx:124`.
- Typing shows results in two groups. "YOURS" comes first: the user's own payees, grouped by brand or name (`:359-374`). Then "BRANDS": catalogue brands, not already in the first group (`:376-392`; merge rule `features/payees/utils/mergeCounterpartyResults.ts:25-40`).
- A "Use <typed text>" option is offered when no shown result is exactly the typed text (`mergeCounterpartyResults.ts`, `showUseTyped`).
- Brand data attribution: "Brand data © OpenStreetMap contributors, Wikidata" (`:49`, shown at `:393`).
- Compact mode in the transaction form shows at most four results (`:58`).

**Ranking.** Your payees: frequency, with the last 90 days counting double, then recency (`api/src/features/brands/service.ts:106-110`). Scheduled rows are excluded from suggestions (`service.ts:116`).

**Brand search.** `GET /brands/search` (`api/src/features/brands/routes.ts:15`). Starts at one character. Debounce 200 ms. Eight results (`frontend/src/features/payees/hooks/useBrandSearch.ts:8-24`). Previous results stay on screen while a new query loads (`placeholderData: keepPreviousData`).

**Your payees.** `GET /payees/suggestions?type=debit|credit&q=` (`api/src/features/brands/routes.ts:25`; `service.ts:109-125`). Type decides the direction: debit for "who you paid", credit for "who paid you".

**What picking does** (`features/payees/hooks/useCounterpartySelect.ts`).
- Fills the name, brand id and counterparty type (merchant for a brand).
- Fills the category only when the form is an expense, no category is chosen yet, and the payee or brand has a category that is one of the user's everyday categories (`:38`).

**Server brand matching on save.** The server attaches a brand by the normalised name when the request has no brand id (`api/src/features/transactions/service.ts` `pickBrand`; `api/src/features/brands/service.ts:83-88` `resolveBrandId`, alias lookup in `brand_aliases`). The user is not told this happened.

**States.** New user with no history: the search shows only the typed text. Brand search has no results: the "Use typed" option is the only choice.

**Backend.** `GET /payees/suggestions`, `GET /brands/search`, `POST /transactions` (brand and counterparty fields in the body).

**Observations.**
- Category is not learned from past manual entries. Searching for `lastCategory`, `categoryForPayee`, `suggestCategory` and similar in both `frontend/src` and `api/src` returned nothing. The category is pre-filled only from a payee or brand's stored category, and only when the user has not chosen one.
- Counterparty names have no length cap on the form (audit F-20).
- The payee filter in the transaction list groups by the server's `counterparty_normalized` and falls back to the client normaliser (`payeeKey.ts:27-36`). The two normalisers must stay in step; the comment says they match.

---

## 7. Budgets tab

**Purpose.** A monthly spending cap, optional caps per category, a view of recurring money, and the alert and counting settings.

**Entry points.** Tab "Budgets" (`navigation/MainTabNavigator.tsx:181-187`). Home links in with `scrollTo: "recurring" | "categories"` (`navigation/types.ts:17-22`). Recurring rows, category rows and the "Set budget" action go to their own screens.

**Screen.** `screens/budget/BudgetScreen.tsx`. Four cards, arranged by the user (`BudgetScreen.tsx:131-200`; ids in `features/cardLayout/cardIds.ts`): `budgets.summary`, `budgets.recurring`, `budgets.categories`, `budgets.alerts`. Month navigator for the summary and category rows, window of twelve months (`screens/budget/useBudgetScreenModel.ts:55-62`).

**Card 1. Summary** (`BudgetSummaryCard`).
- Month label and arrows. Spent against the monthly cap. Left or over amount.
- With no cap: a suggested amount (from profile setup, if the user typed one) and "Set budget". Opens `EditMonthlyBudget` with mode create (`useBudgetScreenModel.ts:136-143`).
- Data: `GET /budget` (current cap) and `GET /transactions/month-summary?year=&month=`, which returns that month's own cap and spend (`api/src/features/transactions/service.ts:9`, `budgets/history.ts`).

**Card 2. Recurring** (`RecurringSection`, `features/recurring/components/RecurringSection.tsx:53-90`). Two cards, "Recurring income" and "Recurring expenses". Each has a monthly total, an Add button, rows, and an empty state. Plus a Reminders card. Details in section 8.

**Card 3. All categories** (`screens/budget/BudgetScreen.tsx:166-188`).
- Header with "Add" (creates a custom category).
- One row per category: spend against its cap, with progress bars only when the month has a monthly budget. Tap a row for its transactions (`TransactionsList`, category filter). Edit goes to `EditCategory`.
- Rows for uncategorised or "Unknown category" are not editable (`BudgetScreen.tsx:43-47`).
- Empty: EmptyState with budget-categories copy (`:104-111`). Loading: skeleton rows.

**Card 4. Alerts and money rules** (`BudgetScreen.tsx:189-196`).
- **Budget alerts card** is a settings editor, not a list of alerts: monthly alerts on or off, monthly warning percent, category alerts on or off, category warning percent. Saved on its own (`features/settings/components/BudgetAlertsCard.tsx:29`; `screens/budget/useBudgetAlertsCardModel.ts`; keys `features/settings/constants/settingsSlices.ts:15-18`). Default warning level 80% (`api/src/features/user-settings/snapshot.ts:67`).
- **Money rules card** "What counts as spending": "Transfers between your own accounts and card bill payments never count." Plus the toggle "Count cash withdrawals as spending" (`features/settings/components/MoneyRulesCard.tsx:24-29`).
- The actual alerts arrive as notifications. A warning fires at the warning percent and an "over" alert at 100% (`api/src/features/notifications/budget-alerts.ts:44-45`).

**Edit monthly cap.** `EditMonthlyBudget` (`navigation/MainStackNavigator.tsx:224-236`) → `features/budgets/components/bento/BudgetLimitsEditor.tsx`.
- Presets: ₹15,000, ₹20,000, ₹30,000, ₹40,000, plus custom (`features/budgets/components/bento/budgetEditorPresets.ts:5`).
- One cap only. Category caps are not edited here (see section 9, correction).
- Save: `PATCH /api/v1/budget` with `monthly_amount` (`features/budgets/api/budgetsApi.ts:20-30`). The server writes the cap from the current month onward (`api/src/features/budgets/service.ts:32-34`, `currentMonthKey`; `api/src/features/budgets/history.ts:1-5`). Past months keep the cap they had.

**Category caps.** Set on the category screens, not on Budgets.
- Edit category: the budget field, saved with the category PATCH (`screens/categories/useEditCategoryScreenModel.ts:112-125`).
- Create category: `PUT /budget/categories/:id` (`screens/categories/useCreateCustomCategoryScreenModel.ts:67`).
- Remove: clear the field (`budget_amount: null`).

**Budget history.** No history screen exists. History is stored per month on the server (`api/src/features/budgets/history.ts`). It is visible only through the month navigator: a past month shows its own cap and spend (`month-summary`, `monthly_budget`).

**States.** Summary: loading, failed (`summaryFailed`, `BudgetScreen.tsx`), no cap (suggested or "Set budget"). Categories: skeleton, empty, rows. Alerts card: draft and save states (`useSettingsDraft`).

**Backend.** `GET /budget`, `PATCH /budget`, `GET /budget/categories`, `PUT /budget/categories/:id`, `DELETE /budget/categories/:id`, `GET /transactions/month-summary`, `GET /recurring/month`, `GET /recurring`, `GET /categories`, settings endpoints for the alert keys. Routes: `api/src/features/budgets/routes.ts:19-46`.

**Observations.**
- **Editing a past month saves to the current month.** The Budgets screen passes `selectedYear` and `selectedMonthIndex0` (`screens/budget/useBudgetScreenModel.ts:137-143`). `useEditMonthlyBudgetScreenModel.ts` never reads them, and the save targets the one live budget (`:54-96`). The month navigator still lets the user open the editor from a past month.
- **Copy conflicts with the rule.** The editor says "Your monthly cap applies to every calendar month" (`BudgetLimitsEditor.tsx:93`). Under the server rule, a change applies from this month, and past months keep their own cap. "Every calendar month" can be read as applying back in time.
- **Naming.** The code uses "limits" in two senses: `features/limits` is the daily capture allowance (receipt and voice scans), and `features/budgets` has the cap inputs. The audit's Budgets row lists `/limits` as a Budgets endpoint; Grep finds no budget screen calling it (`useLimitsQuery` is used in `MainTabNavigator.tsx:89` only).
- The per-category delete hook has no callers (`features/budgets/hooks/useCategoryBudgetMutations.ts:33`). Confirms audit F-15.

---

## 8. Recurring

**Purpose.** Describe money that repeats (salary, rent, subscriptions) so it appears as upcoming, posts itself, and counts (or does not count) toward the monthly budget.

**Kinds.** Two (`features/recurring/types.ts:1`).
- `income`: UI "Recurring income", for example Salary or Rent received.
- `subscription` (internal name): UI "Recurring expenses", for example Netflix, Gym, Rent. The internal word "subscription" leaks into code and the Budgets card id. Designers should use the UI names.
- Copy source: `features/recurring/utils/recurringDisplay.ts:122-160`.

**Entry points.**
- Budgets → Recurring card → Add, or tap an item to edit (`features/recurring/components/RecurringSection.tsx:73,82`).
- Calendar upcoming row → the item's editor (`screens/transactions/useTransactionsScreenModel.ts:144-160`).
- Home's Upcoming card (`features/reminders/hooks/useUpcomingEntries.ts`).
- After a manual save, the follow-up "is this your <item> bill?" (`features/transactions/hooks/useManualSaveFollowUps.ts:31-37`).
- Reminders are a separate feature; not traced here.

**Screen.** `RecurringEditor` stack screen, params `kind` and `item` (`navigation/MainStackNavigator.tsx:258-266`; `navigation/types.ts:95`). Screen `screens/recurring/RecurringEditorScreen.tsx`. Form component `features/recurring/components/RecurringEditor.tsx`.

**Fields** (`RecurringEditor.tsx`):
- Name, required, max 80 (`:97-102`).
- Repeats: Monthly or Yearly (`:41-43`). Yearly adds Month. Both show Day of month, 1 to 31 (`:110-142`).
- Category, required, from the recurring categories for that kind (`:151-171`; scope from `features/recurring/utils/recurringForm.ts:33`).
- Amount (the shared amount section, not the transaction type switch).
- "Counts toward monthly budget" (`:181-182`). Subtitle: "Off for rent, EMI and insurance: they show as committed money, outside your budget. Turn on for bills you want inside it."
- "Remind me" with a lead time, optional (`:191-`).
- Status: Active or Paused (`:209-216`).
- "Post this period now" (`:222-223`): "Adds this period's transaction right away so your totals are right." Applies only when the current period has already passed (`api/src/features/recurring/service.ts:169`; `api/src/features/recurring/schemas.ts:49`).
- Save or Add. Delete (with confirm) when editing (`:237-258`). Income delete copy: "It is removed from Budgets and stops repeating. Payments already recorded stay in your transactions." (`recurringDisplay.ts:133-135`).

**How occurrences post.**
- A cron runs every five minutes (`api/src/index.ts:36-41`). It posts every due occurrence of every active item: due once the 06:00 local time has passed, with no existing row and no skip, oldest first (`api/src/features/recurring/poster.ts:67-73`).
- At most 50 postings per run (`poster.ts:23`). A backlog drains over later runs.
- Idempotent: the occurrence's unique identity blocks a second row (`poster.ts:67-73`).
- A posted row takes the item's type and category. The category is locked on edit (section 3d).
- Deleting a posted row records a skip, so it is never re-posted (section 3e).
- Linking: `POST /recurring/:id/link` attaches an existing manual row to an occurrence. Manual rows near the due date (a few days either side, amount within 2%) are offered as a match (`api/src/features/recurring/match.ts:1-17`).

**Display.**
- Budgets card: monthly total per kind (`RecurringSection.tsx`, `monthlyTotal`).
- Calendar: ghost rows for upcoming occurrences; "Upcoming ₹X this month" for expenses (`TransactionCalendarCard.tsx:103`; `useTransactionsScreenModel.ts:126-140`).
- Home: Upcoming card, next 30 days (`features/reminders/hooks/useUpcomingEntries.ts`).

**States.** Per kind: loading, error, empty with headline, subtext and an add action (`recurringDisplay.ts:126-155`). Editor: saving and deleting busy states; toasts "Recurring income added / updated / deleted" (`recurringDisplay.ts`).

**Backend.** `GET /recurring?kind=`, `POST /recurring`, `PATCH /recurring/:id`, `DELETE /recurring/:id`, `POST /recurring/:id/link`, `GET /recurring/month?year=&month=` (`api/src/features/recurring/routes.ts:36-59`).

**Observations.**
- Naming: "subscription" in code, "Recurring expenses" in the UI (section 8 above).
- A posted occurrence can appear up to five minutes after its due time, and only once 06:00 local has passed. A user who expects a 00:00 post will see it late.
- Tapping an upcoming ghost row opens the item's editor. No "post now" or "skip this one" action was found on the calendar.
- The Type filter "Recurring" (section 1) and the Recurring cards on Budgets use the word differently.
- Editing an item only affects future occurrences; the poster decides from stored rows and skips. Confirmed in the poster doc comment; the editor's exact copy on this point was not traced.

---

## 9. Corrections to the phase-1 audit, and new findings

**Corrections** (to `docs/audit/phase1-frontend-flows.md`):
1. `EditMonthlyBudget` edits the monthly cap only. The audit row (section 1, line 38) says "Monthly total and per-category limits" and lists `PUT/DELETE /budget/categories/:id`. Category caps are set on `EditCategory` (`PATCH /categories/:id` with `budget_amount`) and on `CreateCustomCategory` (`PUT /budget/categories/:id`).
2. The audit's Budgets row (line 19) lists `GET /api/v1/limits`. Not confirmed. `/limits` is the capture-allowance endpoint used by the FAB (`MainTabNavigator.tsx:89`).
3. Audit F-15 is confirmed: `useDeleteCategoryBudgetMutation` has no callers.
4. Audit F-06 (Add form validation) and F-08 (permission dead end) are still accurate as far as this walk checked. Audit F-19 (voice has no time cap) is still accurate.

**New findings** (all confirmed in code; none tested on a device):
- **Receipt and voice cannot be viewed in the app.** The detail card that showed them was removed in commit `4bbc042` (2026-06-21). Section 3e.
- **Payback cannot be created from the manual form, and the server's refund inference is bypassed by the form's default kind.** Section 2 and 3c.
- **Budget edits from a past month save to the current month.** Section 7.
- **Budget editor copy says the cap "applies to every calendar month."** Section 7.
- **Calendar mode does not show a failed month summary.** Section 1.
- **Restore conflict message is replaced by a generic toast.** Section 3e.
- **Dead components.** `TransactionsBentoHeader`, `TransactionsMonthBentoCard`, `TransactionDetailHeroTile`, `TransactionDetailMetaCard`, `TransactionAttachmentMedia` are not rendered by any screen.
- **Category delete always needs a reassign target**, even at zero transactions (`api/src/features/categories/service.ts:211-212`).
- **Category is not learned from payees.** Section 6.

---

## 10. Unknowns

- No device run. Layout, touch, animation, dark mode and TalkBack were not checked.
- Deployed values for the daily capture caps (`api/src/core/env.ts:70-71` are defaults; wrangler vars may override).
- The source of payee options in the transaction list's Payee filter was not traced (`TransactionFilterBar` takes a `payeeOptions` prop).
- Exact copy of the recurring editor's edit-impact text for an existing item.
- Reminders (the Budgets reminder card, Reminder screens) are out of scope and were not walked.
- Whether the missing receipt and voice view (section 3e) is intentional is for the owner to confirm; the code only shows it was removed.
- Whether the Budget-history wording and the past-month edit behaviour match the owner's intent (the server doc comments describe the intent; the editor copy describes something else).
