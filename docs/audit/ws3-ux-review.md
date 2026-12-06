# WS3 UX review: emulator walkthrough findings

Date: 2026-12-06. Companion to `ws3-feature-map.md` (what exists) and `PRODUCTION_READINESS_AUDIT.md` §10.3 (approach). No code was changed.

## How this was tested

- Pixel 6 emulator (API 33, 1080x2400), debug build of the installed app, Metro dev server, local Worker (`wrangler dev`) with local D1.
- Walked as a brand-new user (`walker_01`): Welcome, sign-in screen, profile, goal, first Home, tour, every tab, every add flow, Settings and sub-screens, dark mode, 130% font, offline.
- Screenshots: `docs/audit/ws3-shots/NN-name.png` (referenced as `[NN]` below).
- Limits of the local setup (not app bugs):
  - The local DeepSeek key is a placeholder, so Dime AI answers fail locally [38]. Answer quality was not tested.
  - Workers AI can't run locally ("Binding AI needs to be run remotely"), so receipt and voice parsing always fail [106]. Only the flow around them was tested.
  - The avatar is blank because its URL points at the production domain.
  - The debug build can't cold-start offline [105]. Offline cold start must be checked on a release build.

Severity: **S1** blocks launch or loses data or trust; **S2** a real user hits it and is confused or stuck; **S3** friction or polish; **S4** nit.

## Top 12 (fix or redesign first)

| # | Finding | Sev | Shots |
|---|---|---|---|
| 1 | Large text (130%) breaks most screens: the hero amount vanishes, labels and chips are cut off, descenders clipped. The layout doesn't recover after the font is reset until restart. | S1 | 100-103 |
| 2 | Receipt and voice capture go silent after "Uploading…": no in-progress row, no status, nothing on Home or Transactions. The result arrives later only as a notification. | S1 | 73-76, 79-80 |
| 3 | A failed capture blames the user ("We couldn't understand this voice note") even when it was a server error, still uses up the daily allowance (9 of 10 left), and tapping it opens an empty form without the receipt. | S1 | 95, 106-107 |
| 4 | A budget set while viewing a past month is saved to the current month. The toast says "Budget saved" while the past month still says "no budget set". | S1 | 50-54 |
| 5 | The + menu closes itself after 2 s (`constants/motion.ts:94`) with no scrim. A slightly slow tap lands on the screen behind it (opened the Entertainment category twice). | S1 | 64-68 |
| 6 | No delete account, privacy policy, terms or app version in Settings or Account. Play blockers (WS2). | S1 | 34, 84, 96 |
| 7 | India-only content everywhere: ₹ fixed, "Know where every rupee goes", Swiggy/BigBasket placeholders, budget presets 15k-40k, SIP/EMI categories, UPI fields shown to everyone, "08:00 IST", the Broke Report sample "UPI taps, chai runs" with a ₹ watermark. (WS1, G1-G5.) | S1 | 01, 16, 51, 56, 61, 88, 91 |
| 8 | The add form is heavy for a quick expense: category, "Counterparty name" and "Counterparty type" are all required; Save is below the fold; the amount accepts letters; Back discards everything without asking. | S2 | 16-20, 40-41 |
| 9 | Delete leaves stale totals: the list empties but Spent and Top categories still show the old amount until refetch. Undo lasts only 5 s on top of a confirm dialog. | S2 | 42-44 |
| 10 | Two floating buttons (help "?" and Dime AI) sit over content on every tab and cover amounts, "+ Add" buttons and toasts. The "?" duplicates the header "?". | S2 | 25, 28, 43, 45, 59 |
| 11 | Navigation has no labels: icon-only tab bar, the same "Good afternoon walker_01" header on every tab with no screen title, unlabelled + menu bubbles with unexplained "10" badges. | S2 | 24, 26-29, 31 |
| 12 | System categories show an edit pencil, open as "Custom" and can be renamed. "Income" is listed among spending categories. | S2 | 45-46 |

## Findings by flow

### Entry and onboarding

| ID | Finding | Sev | Shots | Feature-map theme |
|---|---|---|---|---|
| UX-01 | Cold start shows the splash for a long time (debug build; re-measure on release). | S3 | 00 | - |
| UX-02 | The Welcome reel is India-specific (₹, Indian brands); the "Ask anything" frame looked blank mid-transition. | S2 | 03 | 1, 9 |
| UX-03 | Profile card floats mid-screen with no step indicator; low-contrast subtitle. | S3 | 04 | 1 |
| UX-04 | Username errors are grey text with no error colour or icon; the field has autocorrect and suggestions on. | S3 | 05-07 | 8 |
| UX-05 | The goal step is plain text buttons with no icons or descriptions; "Save for something" asks nothing further; Back, Continue and Skip crowd the card; "Monthly budget in ₹". | S2 | 08-11 | 1 |
| UX-06 | Onboarding asks nothing about currency, country, timezone, consent or the privacy policy. The profile is always saved as INR. | S1 | 04-11 | 1, 9 (confirmed) |
| UX-07 | After onboarding: a full-screen spinner with no tab bar, then the tour starts by itself. | S3 | 12-14 | - |
| UX-08 | The tour says changes appear "instantly", but the hero took 2-4 s to update after the first save. A tour glow artefact stayed on screen. | S3 | 21-23 | - |
| UX-09 | The tour and the "Get started" checklist teach the same things one after the other. | S3 | 23-24 | 2 (confirmed) |

### Home

| ID | Finding | Sev | Shots |
|---|---|---|---|
| UX-10 | The "Recurring / Flexible / Left of" summary card is repeated on Home, Budgets and Insights. | S3 | 97-99 |
| UX-11 | Spacing of currency amounts is inconsistent ("₹ 250" vs "-₹250"), and decimals show in some places only ("₹ 499.00"). | S3 | 37, 59 |
| UX-12 | "Ask Dime AI a question" isn't ticked after a failed question, and "Try voice or scan" isn't ticked after failed captures. Reasonable, but the user gets no explanation. | S4 | 102 |
| UX-13 | The avatar is a blank grey circle with no initials fallback and isn't tappable. | S3 | 37, 81 |

### Add, edit, delete a transaction

| ID | Finding | Sev | Shots |
|---|---|---|---|
| UX-14 | Category is marked "(required)"; the code comment says optional. | S2 | 16 |
| UX-15 | "Counterparty name" and "Counterparty type" are jargon and both required. Type "Transfer" duplicates the Spend/Income/Transfer switch. | S2 | 16, 40 |
| UX-16 | The amount is red for a normal expense and blue on the detail card; the colour meaning isn't consistent. | S3 | 17, 39 |
| UX-17 | The amount field accepts letters ("2503Corner"). | S2 | 17 |
| UX-18 | Save is below the fold; the edit screen also has a "Clear" button that wipes the form. | S2 | 19, 41 |
| UX-19 | Back discards a filled form with no prompt. | S2 | (adb Back test) |
| UX-20 | Brand search works and fills the category, but shows no logos and odd matches ("Star Wars"). | S3 | 18 |
| UX-21 | Detail card: Delete is a full-width red primary button next to Edit; "PAID BACK / Link money you got back" is unclear. No receipt or voice note can be viewed. | S2 | 39 |
| UX-22 | Delete: confirm dialog plus a 5 s undo; the totals stay stale after delete (see Top 9). | S2 | 42-44 |
| UX-23 | Confetti and a toast after every save: fun once, noisy at the tenth expense of the day. | S4 | 21 |

### Capture (receipt, voice)

| ID | Finding | Sev | Shots |
|---|---|---|---|
| UX-24 | Permission pre-prompts are plain system alerts ("NOT NOW / CONTINUE") with no illustration. A denied permission has no route to Settings (from code; not re-tested). | S3 | 69, 77 |
| UX-25 | The camera is the system camera: no receipt frame, no tips, no gallery option in this flow. | S2 | 71-72 |
| UX-26 | Voice: "Listening — tap stop when you are done" with no timer, no example phrase, no level meter. | S3 | 78 |
| UX-27 | After upload, nothing is visible until a later notification (Top 2). | S1 | 73-76, 79-80 |
| UX-28 | Failure notices blame the user, use up allowance, have no retry, and open an empty form (Top 3). | S1 | 106-107 |

### Transactions tab

| ID | Finding | Sev | Shots |
|---|---|---|---|
| UX-29 | Calendar shows the upcoming Netflix bill; List view doesn't. | S3 | 75-76 |
| UX-30 | The calendar week starts Monday regardless of locale (global). | S3 | 30, 75 |
| UX-31 | Offline works well: an offline banner, a "Saved offline" toast, a "Waiting to sync" chip, and it syncs on reconnect. Keep this pattern. | ok | 103, 109-112 |

### Budgets, categories, recurring, reminders

| ID | Finding | Sev | Shots | Theme |
|---|---|---|---|---|
| UX-32 | Past-month budget save goes to the current month; the past month is labelled "THIS MONTH — NOVEMBER 2026". | S1 | 50-54 | 6 (confirmed) |
| UX-33 | The editor title is "Budget limits", the field "Monthly cap", twice; the copy says "applies to every calendar month", which contradicts per-month browsing. The slider rests on 15k while showing ₹0. | S2 | 51-52 | 3, 6 (confirmed) |
| UX-34 | System categories editable and shown as "Custom"; "Income" in the spending list. | S2 | 45-46 | - |
| UX-35 | Custom category: 7 icons only; "Monthly cap" vs "monthly budget" wording. | S3 | 63 | 3 |
| UX-36 | Recurring: Monthly or Yearly only (no weekly, fortnightly); its own category set (EMI, SIP) separate from transaction categories; "Counts toward monthly budget" off by default with a long explanation. | S2 | 55-58 | 3, 9 |
| UX-37 | A recurring bill "Due today" shows as upcoming but isn't logged, and Home still says ₹0 spent. Needs a clear "logs on …" state. | S3 | 59, 67 |
| UX-38 | Reminders and recurring overlap: both repeat, both have "Remind me". Reminders also live in Settings with a separate UPI field. | S2 | 61-62, 90 | 2 (confirmed) |
| UX-39 | The UPI ID field shows on the reminder form and in Settings for every user. | S1 (global) | 61, 90 | 9 (confirmed) |
| UX-40 | Budgets repeats the month: "December 2026" and "THIS MONTH — DECEMBER 2026". | S4 | 49 | - |

### Dime AI

| ID | Finding | Sev | Shots |
|---|---|---|---|
| UX-41 | The panel is clean, with good suggested questions and a visible quota. It is named "Dime Agent" in the panel and Settings but "Dime AI" elsewhere. | S3 | 36, 95 |
| UX-42 | A failure shows a generic "could not answer that"; the quota wasn't used (good). | S3 | 38 |
| UX-43 | Answer quality, charts and chat history were not testable locally. | - | - |

### Insights

| ID | Finding | Sev | Shots |
|---|---|---|---|
| UX-44 | The empty state shows a grey fake chart plus "Your chart appears after a few expenses": fine. The FABs cover the subtitle. | S3 | 29, 99 |

### Settings, account, notifications

| ID | Finding | Sev | Shots | Theme |
|---|---|---|---|---|
| UX-45 | The Account card shows only the username. Account screen: "Display name" is the username; the email "—" looks editable; no currency, sign-in method, export or delete. | S1 | 32, 84 | 3, 9 (confirmed) |
| UX-46 | Save models differ: Appearance applies at once; Notifications, Email and Broke Reports need Save, plus a "Clear" button with no clear meaning. | S2 | 86-89 | 8 |
| UX-47 | "Email summaries: Monday … 08:00 IST" for every user. | S1 (global) | 88 | 9 |
| UX-48 | "Today's limits" sits in Settings and uses "limits" for capture allowances (also the word for budgets). | S3 | 95 | 3 (confirmed) |
| UX-49 | The large red Sign out is the most prominent button in Settings; the footer reads "Dime · built-in" with no version. | S3 | 96 | - |
| UX-50 | Broke Report sample: polished story format, but India-only copy, and a "September" report whose biggest spend is "11 Oct". | S2 | 91-94 | 9 |
| UX-51 | The Notifications inbox is clear (All, Unread, Read). | ok | 35, 106 | - |
| UX-52 | The Glossary exists to explain the app's own jargon (Debit, Payee): a sign the UI words need fixing. | S3 | 95 | 3 |

### Appearance and accessibility

| ID | Finding | Sev | Shots |
|---|---|---|---|
| UX-53 | Dark mode is complete and readable on Home, Budgets and Insights. | ok | 97-99 |
| UX-54 | Large font breaks layouts (Top 1). Fixed-height rows and `numberOfLines` truncation are the likely cause. | S1 | 100-103 |
| UX-55 | Timed UI (2 s + menu, 5 s undo) works against WCAG 2.2.1 (Timing Adjustable). | S2 | 64-68, 43 |

## Feature-map themes: confirmed or rejected

| Theme (ws3-feature-map.md §4) | Verdict |
|---|---|
| 1 Onboarding thin and India-only | Confirmed (UX-05, UX-06). The avatar-blocks-Skip case wasn't reproduced; the avatar upload succeeded locally. |
| 2 Same things in several places | Confirmed: reminders and recurring (UX-38), two AI entry points plus the "?" FAB (Top 10), tour plus checklist (UX-09). |
| 3 Same words, different meanings | Confirmed: limits (UX-48), display name (UX-45), cap and budget (UX-33, UX-35), Agent and AI (UX-41). "Pending" vs "Waiting to sync" not seen. |
| 4 Dead ends | Partly confirmed: the failure notification opens an empty form (UX-28). Insights retry, session-expiry and permission-denied paths not tested. |
| 5 Missing or hidden capabilities | Confirmed: no receipt or voice viewer (UX-21), no capture review queue (UX-27), gallery only in the widget (UX-25). Budget history and chat history not tested. |
| 6 Behaviour doesn't match copy | Confirmed: past-month budget (UX-32), "applies to every calendar month" (UX-33), "instantly" (UX-08). |
| 7 Refunds and paybacks confusing | Partly: "Link money you got back" wording (UX-21). The payback flow itself not walked. |
| 8 Inconsistent states and components | Confirmed: save models (UX-46), validation (UX-04), amount colours and format (UX-11, UX-16). |
| 9 Global and compliance hooks | Confirmed throughout (Top 6, Top 7). |
| New, not in the feature map | Large font (UX-54), the self-closing + menu (Top 5), silent capture (UX-27), allowance used on failure (UX-28), stale totals after delete (UX-22), FAB overlap (Top 10). |

## Not covered yet

- A returning user with months of data (tester `…0001`): long lists, filters, Insights charts, Broke Report with real data, budget history.
- Dime AI answers and charts, and receipt and voice parsing, against the deployed Worker.
- Paybacks and refunds end to end; transfers; custom category delete; payee merge.
- Home-screen widget; push notifications from the OS tray; email digests.
- Release-build cold start, online and offline; TalkBack screen reader pass.

## Proposed next step

Write redesign proposals one flow at a time, each with the problem, the proposed flow (wireframe-level), the copy, and what it removes. Suggested order, matching §10.2 (after WS1 G1-G5 lands the currency and locale foundation):

1. Design foundation: type scale that survives 200% font, amount formatting, the one save pattern, error and empty states, FAB and toast placement, tab labels and screen titles.
2. Onboarding: country, currency, timezone, consent, a simpler goal step.
3. Quick add: amount first, optional category and payee, sticky Save, unsaved-changes guard.
4. Capture: an in-progress row, a review queue, a receipt viewer, honest failure messages, no charge on failure.
5. Budgets: per-month or global decision, the editor, system categories, recurring and reminders merged into one "Bills" concept.
6. Settings and account: delete, export, policy links, version, grouped settings.

Owner decisions needed before proposals: one budget for all months or per-month budgets (UX-33); merge reminders into recurring (UX-38); keep or drop confetti (UX-23).
