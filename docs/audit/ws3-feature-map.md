# Dime: feature, module and UX flow map (WS3 starting point)

Date: 2026-12-06. Baseline `main` at `4394f94`. Read-only exploration of the code; no device run yet.

This is the overview. File:line evidence and full detail are in:
- [ws3-map-entry-home.md](ws3-map-entry-home.md): first launch, sign-in, onboarding, tours, Home, notifications inbox, widget, offline, toasts, theme, card layout
- [ws3-map-money.md](ws3-map-money.md): transactions, adding, detail and edit, paybacks and refunds, receipt and voice capture, categories, payees, budgets, recurring
- [ws3-map-ai-settings.md](ws3-map-ai-settings.md): Dime AI, Insights, Broke Report, reminders, notifications and push, email digests, Settings and profile

Labels: **Confirmed** = read in code. **Observation** = a UX point to review, not a confirmed bug. Every observation still needs checking on the emulator during the WS3 walkthrough.

---

## 1. App map

```
Launch → Splash → (no session) Auth/Welcome → Google sign-in
                → (session, no username) Profile setup: Avatar+username → Goal(+budget)
                → (session, username) Main

Main
├── Header: bell (Notifications inbox) · gear (Settings) · ? (tour of this tab)
├── Tabs: Home · Transactions · Budgets · Insights
├── Centre + (FAB) radial menu: Add manually · Voice · Photo (camera)
├── Floating "Dime Agent" button → AI chat overlay (over any tab)
├── Offline banner, Pending chip/sheet (outbox), toasts, tour overlay
└── Stack screens: TransactionDetail, EditTransaction, ManualAddTransaction, TransactionsList,
    EditMonthlyBudget, CreateCustomCategory, EditCategory, RecurringEditor,
    Reminders, ReminderDetail, ReminderEditor, ReminderSettings, BrokeReport,
    InsightsMonthCompare, Notifications, Settings + 10 sub-screens

Outside the app: Android home-screen widget (Add, Scan, Gallery, Voice, Ask AI) → its own quick-action card
```

---

## 2. New user journey, from install

| # | Step | What the user sees | Notes and observations |
|---|---|---|---|
| 1 | First launch | Native splash, at least 800 ms (8 s cap). An OTA update check runs on load with a 5 s fallback. | No custom update UI. Font failure shows plain text. |
| 2 | Welcome | Logo; looping six-scene feature reel ("Just say it", "Snap the receipt", "Add it in seconds", "Know what's left", "See where it went", "Ask anything"); headline "Know where every rupee goes"; one button, "Continue with Google". | India-specific headline (WS1). No privacy policy or terms link (P0). The reel is the only intro content. |
| 3 | Google sign-in | Native Google account sheet. Cancel is silent. Errors: "Sign-in is unavailable right now", "Can't reach the server". | The backend creates the `users` row and the identity, and returns a 1 h access token and a 60-day refresh token. No consent or terms acceptance is recorded. Default categories are shared system rows. |
| 4 | Profile, step 1: "Almost there" | Random cartoon avatar (refreshable), username field (3–20, letters, digits, underscore) with live hints. Buttons "Sign out" and "Continue". | Hardware Back offers sign-out only. Server errors (for example, username taken) are shown only on the next step. No name, currency, country or timezone is asked. |
| 5 | Profile, step 2: "What do you want from Dime?" | Goal: Track spending, Stick to a budget, Save for something. Optional "Monthly budget in ₹". "Continue" and "Skip for now". | The goal is stored on this device only and can't be changed later, although the copy says "You can change anything later". Continue and Skip both upload the avatar first, so a bad network blocks even Skip. Currency is always saved as INR. |
| 6 | Permissions | None at launch. Notifications are asked in context after the first budget, recurring item or reminder save. Camera and microphone are asked on first use, with a reason dialog first. | A denial has no "Open settings" path anywhere. |
| 7 | First Home | After about 600 ms, the "Log your first expense" tour starts automatically. Then: hero "This month" with "Set a budget ›", Get started checklist (6 items), month stats, top categories (empty), recent (empty: "Tap + or just say it"). | The Get started card waits until the tour is finished or skipped. The Upcoming card is hidden when empty, so "Add a reminder" is not visible to new users. If Home fails to load, the tour never starts and nothing says so. |
| 8 | First transaction | + → "Add transaction manually" → amount (₹ prefix, decimal pad) → optional category, payee, note, date → Save → toast "Transaction added". | Two taps to the form. The tour and the checklist teach the same path twice. |

**Returning user.** Same sign-in. On a new device the tour, the checklist "Hide" state, the goal and the permission flags are device-only, so they reset. Session expiry: refresh is automatic for 60 days. If the refresh is rejected, the user is sent to Welcome with no reason given, and unsynced entries are wiped silently (audit F-04). Sign-out warns about unsynced entries.

---

## 3. Features and modules

### 3.1 Home tab
- **Purpose:** this month at a glance, what is coming up, where money went, what to add next.
- **Cards, in default order (rearrangeable via "Arrange"):**
  - Broke Report banner (days 1–7 of a month, dismissible)
  - This month (hero, budget progress, sync status)
  - Get started
  - Month stats (income, spent, net)
  - Upcoming (reminders and recurring items in the next 30 days)
  - Top categories
  - Recent transactions
- **Observations:**
  - Month stats are not tappable, although the tour points at them.
  - "See all upcoming" goes to Budgets, not to a list of upcoming items.
  - Upcoming disappears when it is empty.
  - The Pending chip says "Pending n" but the sheet says "Waiting to sync (n)".
  - Home also has an "Ask AI" entry, in addition to the floating agent button.

### 3.2 Transactions tab
- **Purpose:** the ledger.
- **Views:** a "List | Calendar" switch.
  - List: filters for type (All, Expense, Income, Recurring, Flexible), category, payee, amount range, sort and text search. Scheduled (future-dated) rows appear first.
  - Calendar: a spend heatmap. Tap a day for its rows. Upcoming recurring items show as ghost rows.
  - Navigation covers the last 12 months; future months can't be browsed.
- **Drill-down lists** (by day, payee, category or recurring item) come from Home, Budgets, Insights and Dime AI.
- **Observations:**
  - Calendar mode has no filters and does not show a failed load.
  - The list error has no retry.
  - The "Recurring" filter means a recurring category, not a recurring item, so it clashes with the Recurring section on Budgets.
  - A scheduled row next month appears only in this month's list, never on the calendar.
  - The code disagrees with itself about the default view (list or calendar).

### 3.3 Adding and editing transactions
- **Form order:**
  1. Amount and kind (Spend, Income, Transfer)
  2. Category (expenses only, optional; inline "Add" creates a custom category, maximum 15)
  3. Counterparty search ("Yours" first, then catalogue brands; chips Shop, Person, Transfer, Unknown)
  4. Note
  5. Date and time (up to 2 months ahead; a future date shows "Scheduled · counts from …")
  6. Save
- **After saving,** one follow-up hint may appear: possible duplicate, "is this your <item> bill?", or "paying you back for something?".
- **Edit:** the same form, pre-filled. A category posted by a recurring item is locked behind a "Change" link. A conflict (409) shows the latest version.
- **Observations:**
  - Validation is generic ("Check fields").
  - Unsaved input is lost when leaving, with no prompt.
  - Payback can't be chosen, and typing "refund" doesn't infer it, because the form always sends a kind.
  - The category isn't learned from past entries for the same payee.
  - The widget's quick add requires a category; the app does not.

### 3.4 Transaction detail, delete, paybacks
- **Detail:**
  - Header and hero: amount coloured by kind, category chip, badges.
  - A "Needs review" card with a "Looks right" button.
  - Date, time, source, notes.
  - A Paid back section, then Edit and Delete.
- **Delete:** confirm, then a toast with Undo (5 s). Deleting a recurring-posted row records a skip, so that occurrence is never posted again.
- **Paid back / Pays back:** link a credit to a spend, or a spend to a credit, within 45 days. A summary sentence explains how the credit counts.
- **Two ways to record a refund give different totals:**
  - Income, then linked to the spend.
  - The Payback kind, which only AI captures can create.
- **Observations:**
  - **Receipt photos and voice notes can't be viewed anywhere in the app.** The detail card that showed them was removed on 2026-06-21 (commit `4bbc042`).
  - A restore conflict shows only "Could not restore it."
  - Unlinking happens on one tap, with no confirm.

### 3.5 Receipt and voice capture
- **Entry points:**
  - The + menu: Photo (camera only) and Voice.
  - The widget: Scan, Gallery, Voice. Gallery is available only here.
  - The deep link `dime://scan`.
- **Daily limits:** 10 receipts and 10 voice notes by default. The + menu shows how many are left and the reset time.
- **Flow:** capture, then upload (offline captures are queued). The server runs the AI parse and auto-saves the row. Low-confidence and possible-duplicate rows are saved but flagged "needs review". A notification says what was added.
- **Foreign currency:** nothing is saved, and the notification says "not in rupees". It opens an empty form; the widget pre-fills it.
- **Observations:**
  - After "Receipt added for processing", the app shows no processing state; only the widget shows progress.
  - There is no review queue or "needs review" filter.
  - Voice recording has no time limit.
  - A denied permission leaves the user stuck.

### 3.6 Categories and payees
- **Categories:**
  - 10 shared everyday categories and 12 recurring categories.
  - Up to 15 custom everyday categories, each with a name, one of 21 icons, a colour and an optional monthly cap.
  - Deleting a category always requires choosing where its transactions go, even when there are none.
- **Payees:** names are grouped by a normalised key, so "SWIGGY" and "Swiggy" count as one payee. Brand matching happens silently on save.
- **Observations:**
  - Category caps are set on the category screens, not on the budget editor.
  - Custom categories can't be recurring.

### 3.7 Budgets tab
- **Cards (rearrangeable):**
  - Summary: the month's spend against its cap, with month arrows (12 months).
  - Recurring: income and expense cards, plus a Reminders card.
  - All categories: spend against each category's cap.
  - Alerts and money rules: warning percentages, and "Count cash withdrawals as spending".
- **Monthly cap editor:** presets of ₹15k, ₹20k, ₹30k and ₹40k, or a custom amount. A change applies from the current month onward.
- **Observations:**
  - **Opening the editor from a past month saves to the current month.**
  - The copy says the cap "applies to every calendar month".
  - There is no budget history screen.
  - The alerts card is a settings form, not a list of alerts.

### 3.8 Recurring
- **Kinds:** Recurring income and Recurring expenses. In code, the expense kind is called "subscription".
- **Fields:** name, monthly or yearly, day of month, recurring category, amount, "Counts toward monthly budget", "Remind me", active or paused, and "Post this period now".
- **Posting:** a cron every 5 minutes posts due occurrences after 06:00 local time, idempotently. A manual row near the due date can be linked to an occurrence.
- **Observations:**
  - A ghost row on the calendar opens the item's editor; there is no "skip this one" or "post now" on the occurrence itself.
  - Recurring items and reminders overlap in purpose (see 3.11).

### 3.9 Dime AI (agent)
- **Entry points:** a floating button on every tab, "Ask AI" on Home, the widget, and a tour.
- **The chat:**
  - Eight suggested prompts.
  - Streaming answers with a progress label.
  - Charts in answers.
  - Deep links into transaction lists.
  - Thumbs up or down on each answer.
- **Limits:** 5 questions a day. The composer shows how many are left. Offline, the composer is locked.
- **Observations:**
  - Chat history is lost on restart.
  - "Clear chat" has no confirm.
  - The renderer supports four block types the server never sends.
  - Hitting the token budget appears only as an error, because the caption counts questions only.

### 3.10 Insights tab
- **Cards (rearrangeable), with a month switcher:**
  - Summary (spent, income, net)
  - Recurring costs
  - Daily cash flow (tap a day for its list)
  - Who you paid / Who paid you donuts (tap for the payee list)
  - Top expenses
  - Compare months (opens a full comparison screen)
  - A Past reports shelf appears when reports exist.
- **Observations:**
  - Errors show "Could not load" with no retry or pull to refresh.
  - The selected month resets when leaving the tab.
  - Recurring costs has no drill-down.

### 3.11 Reminders
- **Purpose:** money the user owes or is owed, with due dates.
- **List groups:** Overdue, Due soon, Later, Done.
- **Editor fields:** I pay / I receive, title, who, their UPI ID, due date, repeat, lead days, time.
- **Detail actions:** Mark paid or received (with "Looks like this was paid" matching), part payment, "Pay now" (opens a UPI app), "Nudge" (shares a message or QR code), Skip, Delete.
- **Settings:** my UPI ID, on/off, default lead days, time, overdue nudges, quiet hours.
- **Observations:**
  - **Reminders sit in four places** (Settings, Budgets, Home Upcoming, notifications), with no tab of their own.
  - They overlap with recurring expenses.
  - UPI is India-only (WS1 gating).
  - The Broke Report roast level also sets the tone of nudges.

### 3.12 Broke Report
- **What it is:** a monthly story-style recap with a roast tone (Gentle, Spicy, Savage). It needs at least 5 expenses.
- **Slides:** Cover, Damage, Lineup, Regular, Moment, Rhythm, Win, Closing.
- **Sharing:** shared as an image, with an optional "show amounts" toggle.
- **Where it appears:** Home banner, push, inbox, Insights shelf, Settings → Broke Reports (which also has a sample preview).
- **Observations:**
  - With fewer than 5 expenses, the report shows "isn't available" with no reason.
  - The schedule is on IST days (WS1).

### 3.13 Notifications, push, email
- **Inbox:**
  - Filters: All, Unread, Read.
  - Tapping a notification marks it read and opens its target.
  - Swipe to mark read or delete.
- **Notification kinds:** transaction auto-added, capture failed, budget threshold, report ready, reminder due.
- **Push:** only when device notifications are on.
- **Notification settings:** device toggle, transaction and capture alerts, daily expense reminder (local), budget alert levels.
- **Email:** weekly and monthly digests (totals, payees, categories, top expenses, budget, a quote) with a signed unsubscribe link. The welcome email can't be turned off.
- **Observations:**
  - Budget alert settings appear both on Budgets and in Notification settings.
  - Schedule copy says "08:00 IST".
  - A tap on a transaction that isn't in the cache only shows a toast.

### 3.14 Settings and profile
- **Hub sections:**
  - Account
  - Appearance (theme, hide amounts on widget) and Haptics (including celebrations)
  - Notifications and Email
  - Broke Reports and Reminders
  - Help: Glossary, Permissions explainer, Tours, Send feedback
  - Sign out
- **Account:**
  - "Display name", which is actually the username.
  - Email (read-only).
  - "New random avatar".
- **Observations:**
  - There is no delete account, data export, privacy policy, terms, currency, country or language (WS1/WS2).
  - A photo upload for the avatar exists on the server but is unused.

### 3.15 Home-screen widget (Android)
- **What it shows:** this month's spend, a budget bar, and categories when the widget is wide enough. Amounts can be masked.
- **Buttons:** Add, Scan, Gallery, Voice, Ask AI. Each opens a small quick-action card over the launcher.
- **Observations:**
  - Quick add requires a category.
  - The card has no Undo.
  - It must stay Android-only behind a platform check (iOS later).

### 3.16 Cross-cutting
- **Offline outbox:** adds, edits, deletes and captures queue with clear status text. They drain on reconnect and on foreground, retrying with back-off.
- **Realtime:** one WebSocket refreshes lists and the bell. There is no "live" indicator.
- **Tours:** 7 tours (first expense, one per tab, Ask AI, + menu), each with sample data on empty accounts. They can be replayed in Settings.
- **Toasts:** success, error, warning and info, with optional Retry or Undo.
- **Other:** haptics, light/dark/system theme, and rearrangeable cards on Home, Budgets and Insights.

---

## 4. UX themes for the redesign (to confirm on the emulator)

1. **Onboarding is thin and India-only.**
   - It collects a username and a device-only goal.
   - It skips currency, country, timezone, consent and the privacy policy.
   - The avatar upload blocks finishing.
2. **Some things live in several places.**
   - Reminders appear in four places with no home.
   - Recurring items and reminders overlap.
   - Budget alerts are set in two places.
   - Two AI entry points on Home.
   - The tour and the checklist teach the same thing.
3. **The same words mean different things.**
   - "Recurring" means one thing in the list filter and another on Budgets.
   - "Limits" means both budget caps and daily capture allowances.
   - "Display name" is really the username.
   - "Pending" and "Waiting to sync" label the same state.
   - "Subscription" in code is "Recurring expenses" in the UI.
4. **Dead ends.**
   - A denied permission has no route to Settings.
   - Errors give no retry on Insights and the transactions list.
   - Reports say "isn't available" with no reason.
   - A session expiry gives no message.
   - The foreign-currency notification opens an empty form.
5. **Missing or hidden capabilities.**
   - Receipts and voice notes can't be viewed.
   - There is no review queue for flagged captures.
   - Gallery import exists only in the widget.
   - There is no budget history.
   - Chat history is lost on restart.
   - The onboarding goal can't be edited.
6. **Behaviour that doesn't match the copy.**
   - The past-month budget edit saves to the current month.
   - "Applies to every calendar month".
   - Email is "Monday" in copy but sent Monday to Wednesday.
   - "You can change anything later" on the goal step.
7. **Refunds and paybacks are confusing.** Two routes give different totals, and the manual form can't create a Payback.
8. **Consistency.** Error, empty and loading states differ from screen to screen, and form validation is generic. The design foundation (shared states and components) should fix these once.
9. **Global and compliance hooks to design in** (WS1/WS2):
   - Currency, country, language and timezone pickers.
   - Consent and policy links.
   - Delete account and export.
   - UPI gated by region.

## 5. Next step

Walk every flow above on the emulator (new and returning user, light and dark, large font, offline), confirm or reject each observation with screenshots, and record severity in `docs/audit/ws3-ux-review.md`. Then write the redesign proposals, one flow at a time, for owner approval.
