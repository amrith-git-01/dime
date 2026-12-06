# Dime backend feature audit (read-only)

Date: 2026-12-05. Repo: `C:\Dime` (branch main, clean at start). No repo file was edited.
Scope: `api/src/features/{transactions, budgets, categories, limits, recurring, reminders (incl. pay.ts), reports, insights, brands, notifications, push-tokens, onboarding, user-profile, user-settings, user-feedback, profile-avatar, email}` and the cron handlers in `api/src/index.ts`.
Method: read routes, schemas, services, repositories, cron modules and the migrations that define the indexes, foreign keys and partial unique indexes these queries rely on. Intent read from `docs/MONEY-MODEL-FIX-PLAN.md` (first 5 KB). `docs/rewrite/parity-spec.md` was not read; behaviour was checked against code only.

Route mounts (`api/src/app.ts:54-85`): feature routers live under the `api` router (`/me`, `/me/settings`, `/me/push-token`, `/me/onboarding-progress`, `/profile`, `/categories`, `/brands`, `/payees`, `/budget`, `/notifications`, `/transactions`, `/recurring`, `/reminders`, `/reports`, `/limits`, `/feedback`). Public, outside the `api` router: `GET /pay` (`app.ts:58`). Email internal routes mount at `/` (`app.ts:85`). Check the `api` prefix in `app.ts` if you need the exact public path.

Legend. Priority: Critical / High / Medium / Low. Status: CONFIRMED = seen in code at the cited line; SUSPECTED = depends on runtime behaviour or an intent I could not confirm.

---

## 1. Top issues

| Rank | Id | Priority | Status | Issue |
|---|---|---|---|---|
| 1 | TX-1 | Medium | CONFIRMED | Delete is four separate writes. A failure after the soft delete leaves the recurring occurrence without a skip (the poster re-posts it) and leaves the reminder payment counted. |
| 2 | TX-2 | Medium | CONFIRMED | PATCH checks paybacks on a read, then writes with no offset guard. A concurrent link can leave a debit below its linked total; the ledger clamps it silently. |
| 3 | TX-3 | Medium | CONFIRMED | Idempotency key reclaimed after a crash re-runs the manual insert, which has no `payment_hash`, so a second row is written. |
| 4 | TX-4 | Medium | SUSPECTED | POST /transactions without `Idempotency-Key` has no server dedupe; client retries create duplicates. |
| 5 | RC-1 | Medium | CONFIRMED | Each posted recurring occurrence runs a full budget-alert reconcile and about ten D1 queries, so a backlog multiplies cost per 5-minute tick. |
| 6 | BR-1 | Medium | CONFIRMED | Brand/payee suggestions window over every live transaction of the user on each keystroke. |
| 7 | BU-1 | Medium | CONFIRMED | Budget amounts accept a third decimal and silently round half-even (contract says refuse, never round). |
| 8 | NT-1 | Medium | CONFIRMED | Budget alert threshold is marked before insert/push; a failed insert means the retry inserts silently, so the user is never pushed for that cap. |
| 9 | RM-5 | Medium | CONFIRMED | Android `/pay` redirects straight to the UPI app and skips the "not created by Dime" notice (social-engineering exposure). |
| 10 | EM-1 | Medium | SUSPECTED | Digest can be sent twice when Brevo accepts but the Worker loses the response or `markSent` fails, then the claim is reclaimed. |

No Critical or High finding in scope. Money totals (ledger, offsets, reminder pool, recurring cache) are sound on the common paths; the findings are edge races, non-atomic sequences and cost.

---

## 2. Cross-cutting checks (what passed)

- **Tenant scoping.** Every feature query carries `user_id`. Cross-user selects exist only in cron jobs that act per row owner: `recurring/repository.ts:145` `listDue`, `reminders/repository.ts:76` `listDue` (called from `reminders/sender.ts:168`), `transactions/maturing.ts:48-68` `pendingRows`, `reports/repository.ts:136` `listReportUserPages`, `email/sends-repository.ts:78` `listDigestUserPages`. The partner join in `transactions/ledger.ts:95` has no `user_id`, but offsets are only written with the caller's `user_id` (`transactions/offsets.ts:147-157`).
- **Money as integer cents.** Stored in `transactions.amount` (`transactions/repository.ts:226`), `budgets.monthly_budget`, `category_budgets.monthly_amount`, `reminders.amount`, `recurring_items.amount`. Input bounded by `amountInput` (`transactions/schemas.ts:122-138`, max Rs 1 crore, two places). Float noise from app 1.5.0 snapped (`schemas.ts:141-153`). BigInt half-even share in `insights/rollup.ts:10-18`.
- **One definition of spent.** `transactions/ledger.ts:12-45` is the header; `periodLedger`, `dayTotals`, `payeeTotals`, `topSpends` all read `ledgerSelect`. Scheduled rows are excluded everywhere (`ledger.ts:104`, `scheduled.ts:14-15`).
- **Atomic writes that hold.** Offset link is one `INSERT ... SELECT WHERE` with capacity checks (`offsets.ts:147-157`). Reminder payment is one conditional insert (`reminders/repository.ts:233-244`). Category + budget change is one batch (`categories/repository.ts:140`). Budget + history is one batch (`budgets/repository.ts:41`). Recurring cache write is guarded by `updated_at` (`recurring/repository.ts:158`).
- **Duplicate-posting guards.** Partial unique index `transactions_recurring_occurrence_uniq (user_id, recurring_item_id, recurring_occurrence) WHERE deleted_at IS NULL` (`migrations/0017_money_model.sql:112`). Period coverage in `recurring/schedule.ts:71-90`. Skips in `recurring_skips`. The scheduled-maturing sweep posts nothing, so it cannot double-count spend.
- **Cron overlap.** Every 5-minute job is idempotent: poster (unique index + `setNextDue` guard), reminders (dedupe key `reminder:<id>:<due>:<step>` + conditional `advance`, `reminders/sender.ts:87-95`), budget alerts (`dedupe_key` unique with `ON CONFLICT DO NOTHING`, `notifications/repository.ts:42-53`), backfills (`WHERE local_date IS NULL` / `payee_key = 'unknown'`), purge (delete by id). Overlapping ticks are safe.
- **Email sent at most once per period, in the normal path.** `email_sends` claim on `(user_id, kind, period_key)` (`email/sends-repository.ts:26-41`); Brevo has `retries: 0` (`email/brevo.ts:75`).
- **SSRF on avatar URL fetch.** https only, host allowlist, no credentials, port 443, `redirect: 'manual'`, 5 MB streamed cap (`profile-avatar/fetch.ts:13-36`, `:50`).
- **Pay page hardening.** Strict allow-lists on every parameter (`reminders/pay.ts:43-65`), HTML escaping (`:67-68`), CSP with nonce, `no-store`, `noindex` (`:149-159`), percent-encoded `upi://` and `intent://` values (`:73-97`).
- **Email HTML escaping.** `escapeHtml` on user-supplied values (`email/html.ts:21-24`, used throughout).
- **Unsubscribe token.** HMAC with constant-time compare and age and future-skew bounds (`email/tokens.ts:38-56`).
- **Realtime.** Publishes after transaction create, update, delete, restore, offset link/unlink, recurring link, category create/update/delete, and notifications (`notifications/emitter.ts:105-111`). Gaps listed in section 3.
- **N+1 in reads.** Transaction enrichment is constant-query (categories, offsets, reminder totals and signing each batched, `transactions/service.ts:105-122`). Reminder list is two queries (`reminders/service.ts:109-113`).
- **Timezone.** Rows carry stored `local_date` / `month_key` (`transactions/repository.ts:213-253`). IST fallback for unbackfilled rows (`ledger.ts:89-90`, `:128-129`). User timezone resolves stored, then request, then IST (`user-settings/service.ts`, `resolveUserTimezone`).

---

## 3. Realtime coverage (cross-cutting gap)

`realtime/events.ts:5` allows three tables: `transactions`, `categories`, `notifications`. Writes that change figures shown elsewhere but publish nothing:
- Reminder create, update, complete, skip, delete (`reminders/service.ts`: no `emit` in the module). Completing a reminder changes a credit's pool, which changes `reminder_total` and `effective_amount` on transactions (`transactions/service.ts:131-175`) without a transaction event. Other open devices show stale totals until refetch. Priority Low, CONFIRMED.
- Budget and category-budget writes publish only the alert changes (`notifications/budget-alerts.ts:195`), not the budget itself. Priority Low, CONFIRMED.
- Recurring create, update, archive publish nothing (only the poster's postings, via `publishChanges`, `recurring/poster.ts:86`). Priority Low, CONFIRMED.
- User settings and profile publish nothing. Expected if clients refetch on focus; not verified in the app.

---

## 4. Transactions (including offsets/paybacks, scheduled, maturing, purge, backfill, ledger)

### Endpoints (`transactions/routes.ts`, mount `/transactions`)
| Method, path | Validation | Line |
|---|---|---|
| GET `/home?timezone` | `timezoneQuerySchema` (2-80 chars, then parseTimezone) | 52 |
| GET `/month-summary?year&month&timezone` | `monthQuerySchema` (year 2000-2100, month 1-12) | 56 |
| GET `/month-insights?year&month&timezone` | `monthQuerySchema`; insights service, no routes file of its own | 60 |
| POST `/offsets` | `offsetCreateSchema` (uuid ids, `amountInput`); WRITE_LIMITER | 65 |
| DELETE `/offsets/:id` | `idParamSchema`; WRITE_LIMITER | 69 |
| GET `/` | `listQuerySchema`: limit 1-200 (default 50), offset >= 0 with no upper bound, from/to, category_id, payee <= 200, recurring_item_id | 74 |
| GET `/scheduled?timezone` | `scheduledQuerySchema`; capped at 200 rows, not paged | 82 |
| GET `/:id` | `idParamSchema` | 86 |
| GET `/:id/offsets` | `idParamSchema` | 90 |
| GET `/:id/payback-candidates` | `idParamSchema` | 94 |
| POST `/` (`?timezone`, optional `Idempotency-Key`) | `timezoneQuerySchema` + `transactionWriteSchema`; WRITE_LIMITER | 104-172 |
| PATCH `/:id` | `idParamSchema` + `transactionPatchSchema` (all optional, `expected_updated_at`); timezone read raw from query, unvalidated | 178-184 |
| DELETE `/:id` (`expected_updated_at` in query or JSON body) | `idParamSchema` + `deleteGuard` (manual parse) | 194-197 |
| POST `/:id/restore` | `idParamSchema` | 200-202 |

Body rules (`transactions/schemas.ts`): `amount` > 0, <= Rs 1,00,00,000, at most two decimals (`:122-138`); `counterparty_name` 1-200 (`:176`); `category` <= 120 (`:181`); `note` <= 2000 (`:185`); `brand_id` <= 64 chars (`:184`); `transaction_at` not before 2000-01-01 (`:102-104`), manual entries at most two calendar months ahead (`:113-115`, service `:491`).

### Flow
- Create: `createManual` (`service.ts:568-583`) -> `createTransaction` (`:462-546`): category resolve, `findExisting` (payment hash or occurrence only), brand pick, user timezone, horizon, `findPossibleDuplicate` (a suggestion only, `repository.ts:159-173`), `insertTransactionRow` (`repository.ts:213-253`), `emit`, `afterSpendWrite` (deferred via `waitUntil` in routes, `routes.ts:46`).
- Edit: `updateTransaction` (`service.ts:595-691`): read (`:597-600`), `ensureOffsetsStillFit` (`:643`), `updateForUser` (`:680`), emit, `afterSpendWrite` on old and new rows.
- Delete: `deleteTransaction` (`service.ts:738-760`): `softDeleteRow` (`:746`), `addSkip` (`:752`), `releaseTransaction` (`:754`), emit, `afterSpendWrite` on the row and its link partners.
- Restore: `restoreTransaction` (`:767-786`): `restoreRow` (`:773`), `removeSkip` (`:779`), `dropOverfullOffsets` (`:781`), emit, `afterSpendWrite`.
- Offsets: `createOffset` (`offsets.ts:132-169`) single conditional insert; `deleteOffset` (`:172-181`); `paybackCandidates` (`:196-256`), 45-day window, limit 20.
- Maturing (hourly, `index.ts:52-53`): `matureScheduled` (`maturing.ts:104-149`) re-checks alerts for rows whose date arrived, then clears `matures_pending`.
- Purge (in the 5-minute sweep, first run of each hour): `purgeDeletedTransactions` removes deleted rows older than 30 days, media first (`transactions/purge.ts`, called from `ingest/sweep.ts:76`).
- Backfill (5-minute sweep): `backfillLocalDates` (`backfill.ts:21-50`, batch 500, uses partial index `transactions_local_date_pending_idx`, `migrations/0017_money_model.sql:115`), `backfillPayeeKeys` (`:63-91`).

### Tables
`transactions`, `transaction_offsets`, `reminder_payments` (read and deleted), `categories` (read), `brands`, `brand_aliases` (read), `user_settings` (timezone, count-cash setting), `recurring_items` (LEFT JOIN in ledger), `recurring_skips` (insert/delete), `budget_history`, `budgets`, `category_budgets` (read via caps), `notifications` / `budget_alert_marks` (via reconcile), `jobs` (idempotency).

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| TX-1 | Medium | CONFIRMED | `transactions/service.ts:746-756`; `recurring/repository.ts:77-89`; `reminders/repository.ts:252-255` | Delete is four separate statements. If `addSkip` (`:752`) or `releaseTransaction` (`:754`) throws after `softDeleteRow` (`:746`), the deleted row no longer counts as a posting and no skip exists, so the item's next run re-posts that period (`listOccurrences` excludes deleted rows, and the poster re-plans any uncovered period). The reminder payment stays counted (`paidFor` has no deleted-row check). | One `db.batch` of soft delete, `INSERT OR IGNORE` skip, and payment delete. |
| TX-2 | Medium | CONFIRMED | `transactions/service.ts:597-602` (read), `:643` (check), `:680` (write); `repository.ts:293-322` | `ensureOffsetsStillFit` runs on a read taken before the UPDATE. The UPDATE has an offset guard only when scheduling (`NOT_LINKED_SQL`, `:318`), not for an amount decrease. A link inserted between the read and the write (`offsets.ts:147-157`) can leave the debit below its linked total. `ledger.ts:87` then clamps `effective_cents` to 0 without any error. | Put the capacity check into the UPDATE, the same way `createOffset` does. |
| TX-3 | Medium | CONFIRMED | `transactions/routes.ts:161-170`; `jobs/idempotency.ts:41-55`; `jobs/repository.ts:268-277`; `transactions/service.ts:568-583`, `:549-553` | A stale `processing` key is reclaimed (state `retry`, `repository.ts:268-277`) and `runIdempotent` re-runs the action as if new (`idempotency.ts:41-55`). If the first run inserted the row and crashed before `markDone`, the re-run inserts again: `createManual` passes no `paymentHash` and `findExisting` has nothing to match. | Store the idempotency key as `payment_hash` (for example `manual:<key>`) so `findByPaymentHash` or the unique index catches the re-run. |
| TX-4 | Medium | SUSPECTED | `transactions/routes.ts:112` (header optional); `service.ts:504`; `repository.ts:159-173` | Without the header there is no server dedupe. A retried request after a timeout inserts a second row; the only guard is the `possible_duplicate_of` hint, which does not block. The frontend sends the key (`frontend/src/features/transactions/api/submitTransactionApi.ts`), but I did not verify which app builds omit it. | Require the header for the app's create path, or make a same-day same-amount same-payee insert within N seconds return the existing row. |
| TX-5 | Low | CONFIRMED | `service.ts:679`, `:740-745` | Without `expected_updated_at`, PATCH and DELETE are last-write-wins across devices. By design; document it. | None required. |
| TX-6 | Low | CONFIRMED | `routes.ts:183` | PATCH takes `timezone` from the raw query, not from a schema. An unknown name silently falls back to IST (`resolveUserTimezone`) instead of returning 400. | Validate with `timezoneQuerySchema`. |
| TX-7 | Low | CONFIRMED | `schemas.ts:241`; `repository.ts:98-101` | `offset` has no upper bound; large offsets scan and discard rows. | Cap the offset or move to keyset on `(transaction_at, id)`. |
| TX-8 | Low | CONFIRMED | `repository.ts:86-91` | The payee filter is `LIKE '%x%'` on two columns, so every filtered list scans the user's rows. Acceptable at personal scale. | None required now. |
| TX-9 | Low | CONFIRMED | `service.ts:773-781`; `repository.ts:427` | Restore is three statements. A failure after `restoreRow` leaves the skip in place (the live row already covers the occurrence, so the poster does not re-post). Low impact. | Batch with the restore if touched. |
| TX-10 | Low | SUSPECTED | `kind-rules.ts:16` (PAYBACK), `service.ts:559-565` | A manual credit whose name or note contains "refund", "cashback" or "reversal" becomes `payback`, so a tax refund lowers spend in its own category instead of counting as income. Product decision, so confirm with the owner. | Ask the user, or restrict the rule to debits and explicit `kind`. |
| TX-11 | Low | CONFIRMED | `backfill.ts:40` | An unparseable `transaction_at` is filed under its raw text as `local_date`; `notScheduledSql` then compares it as a string. Data quality only. | Reject or skip the row. |
| TX-12 | Low | CONFIRMED | `maturing.ts:130-141` | A user whose reconcile throws is still counted toward `MATURING_USER_CAP` (`users += 1` at `:134` happens before the `try`). With more than 100 failing users per run, later users starve. | Count only successful reconciles. |
| TX-13 | Low | SUSPECTED | `maturing.ts:90-98` (`clearPending`) | Clears `matures_pending` by `(id, local_date)`. An edit that changes kind or amount between read and clear can keep an unreconciled state for one tick. Small window; the edit itself re-runs `afterSpendWrite`. | None required. |
| TX-14 | Low | CONFIRMED | `transactions/service.ts:272-276` (`homeOverview`) | Home computes "spent today" from the device timezone's day key, while rows are filed by the user's timezone. Mismatch only when the two differ (travel). Documented in the comment at `:275`. | Use the user's today for the day key too. |

---

## 5. Budgets (`/budget`)

### Endpoints (`budgets/routes.ts`)
| Method, path | Validation | Line |
|---|---|---|
| GET `/budget` | none | 19 |
| PATCH `/budget` | `budgetUpsertSchema`: `monthly_amount` `decimalInput()` (non-negative, up to 10 whole digits, no decimal limit); `daily_amount` ignored; WRITE_LIMITER | 24-26 |
| GET `/budget/categories` | none | 28 |
| PUT `/budget/categories/:categoryId` | `categoryBudgetUpsertSchema`: `decimalInput({ positive: true })`, no decimal limit; WRITE_LIMITER | 30-40 |
| DELETE `/budget/categories/:categoryId` | none; WRITE_LIMITER | 46-48 |

### Flow
- Monthly: `upsertBudget` (`budgets/service.ts:31-37`) takes the user's current month (`currentMonthKey`, user timezone), then `repo.upsertBudget` (`budgets/repository.ts:38-56`) writes `budgets` and `budget_history` in one batch (`:41`), then `afterWrite([month])`.
- Category: `writeCategoryBudget` (`budgets/service.ts`) calls `updateCategoryWithBudget` (`categories/repository.ts:88-149`): visibility read at `:90-95`, then one batch (`:140`) for history and `category_budgets`.
- History: `budget_history` keeps the cap per month; past months keep their cap (`budgets/history.ts:1-49`), and `monthlyCapCents` reads the latest row at or before the month.

### Tables
`budgets`, `budget_history`, `category_budgets`, `categories` (read).

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| BU-1 | Medium | CONFIRMED | `budgets/schemas.ts:9` and `:14`; `core/decimal.ts:108-111` | `decimalInput()` has no `maxDecimalPlaces`, so `100.005` passes, and `decimalToCents` rounds it half-even to `100.00`. The contract is "refused, never rounded" (`transactions/schemas.ts:125-126`). `categories/schemas.ts:25` already sets `maxDecimalPlaces: 2`. | Add `maxDecimalPlaces: 2` to both schemas. |
| BU-2 | Low | CONFIRMED | `budgets/schemas.ts:9` | `monthly_amount` accepts 0, which means "no cap" to the history logic. Confirm this is intended. | None required. |
| BU-3 | Low | CONFIRMED | `categories/repository.ts:90-95` then `:140` | The visibility read is outside the batch. If the category is deleted between them, the FK on `category_budgets` fails and the caller gets a generic error rather than 404. | Map the FK failure to NotFound. |

---

## 6. Categories (`/categories`)

### Endpoints (`categories/routes.ts`)
| Method, path | Validation | Line |
|---|---|---|
| GET `/categories?scope` | `listQuerySchema`: scope enum, default `spend` | 18 |
| POST `/categories` | `createCategorySchema`: name 1-40, icon <= 64, color <= 16 (hex checked in service); WRITE_LIMITER | 22 |
| PATCH `/categories/:id` | `updateCategorySchema`: name 1-40, icon, color, `budget_amount` (decimal, max 10 whole digits, 2 places); WRITE_LIMITER | 26 |
| GET `/categories/:id/delete-impact` | none | 33 |
| DELETE `/categories/:id?reassign_to_category_id` | `deleteQuerySchema`; WRITE_LIMITER | 37 |

### Flow
- Create: `createCategory` (`categories/service.ts:63-`): `listVisible` pre-read for the 15-custom limit and name uniqueness (`:73`), then `insertCustom`.
- Delete: `deleteCategory` (`service.ts:199-`): `loadForDelete`, `reassignTransactions` UPDATE of all of the user's live transactions (`repository.ts:170-181`, called at `service.ts:216`), then `deleteCustom` DELETE (`service.ts:220`), emit, `afterWrite` for the touched months. `category_budgets` cascades (`migrations/0001_init.sql:92`); `budget_history` cascades (`migrations/0017_money_model.sql:137`).

### Tables
`categories`, `transactions` (UPDATE), `category_budgets`, `budget_history` (cascade).

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| CA-1 | Low | CONFIRMED | `categories/service.ts:216-220` | Reassign UPDATE and category DELETE are separate. A concurrent delete makes the DELETE affect 0 rows and the request returns 404 after the reassign already happened. Benign, but not atomic. | Batch the reassign and the delete with the guard. |
| CA-2 | Low | CONFIRMED | `migrations/0017_money_model.sql:137` | Deleting a category erases its past-month category caps (cascade). Past-month alerts for it are then silently retired (`budget-alerts.ts:226`) and the cap history is gone. | Confirm intent; or soft-delete categories. |
| CA-3 | Low | CONFIRMED | `categories/service.ts:73-78` | The 15-custom-category check and the name check read before the insert, so concurrent creates can exceed the limit. | Enforce the limit in SQL, as with the unique name index. |
| CA-4 | Low | CONFIRMED | `categories/service.ts:106` and `:180` | `rows.find((r) => r.id === categoryId)` is case-sensitive; ids are stored lowercase, so an uppercase path id gets 404. | Lowercase the path id first. |
| CA-5 | Low | CONFIRMED | `categories/repository.ts:170-181` | Reassign bumps `updated_at` on every moved row, so another device editing one of them gets 409 `stale`. Expected, but worth knowing. | None required. |

---

## 7. Limits (`/limits`)

GET `/limits` (`limits/routes.ts:14`), no validation. `dailyLimits` (`limits/service.ts:28-47`) runs three single-row reads in one `db.batch`. Read-only. No findings.

---

## 8. Recurring (`/recurring`, cron poster)

### Endpoints (`recurring/routes.ts`, mount `/recurring`)
| Method, path | Validation | Line |
|---|---|---|
| GET `/` (`?kind`) | `recurringListQuerySchema` | 36 |
| GET `/month?year&month` | `recurringMonthQuerySchema` (2000-2100, 1-12) | 41 |
| POST `/` | `recurringCreateSchema`: name 1-200, `amountInput`, cadence enum, day_of_month 1-31, month_of_year 1-12 (required for yearly), timezone 2-80, remind_lead_days (1-30), counts_toward_budget, post_current_period, active; WRITE_LIMITER | 46 |
| POST `/:id/link` | `recurringIdParamSchema` + `recurringLinkSchema` (uuid transaction_id, occurrence `YYYY-MM-DD`); WRITE_LIMITER | 51 |
| PATCH `/:id` | `recurringPatchSchema` (all optional, `kind` cannot change); WRITE_LIMITER | 55 |
| DELETE `/:id` | archive, not hard delete (`recurring/repository.ts`, `archive`); WRITE_LIMITER | 59 |

`starts_on` is not settable by clients (`recurring/schemas.ts`; set internally at `recurring/service.ts:160`). The item never back-posts on create.

### Flow
- Create: `createRecurring` (`recurring/service.ts:133-179`): count limit (`:134`, 100), `firstDueFrom` (no backfill), insert. If `post_current_period` and the period has passed, `postOccurrence` runs; on failure the item is hard-removed (`:174`).
- Cron poster (5-minute tick, `index.ts:38-41`): `postDueRecurring` (`recurring/poster.ts:74-108`): `listDue` (`recurring/repository.ts:145`, `next_due_date <= now + 14h`, limit 50), `listOccurrences` (`repository.ts:77-89`), `planOccurrences` (`schedule.ts:71-90`) posts every uncovered period whose 06:00 local has passed, then `cacheNextDue` (`poster.ts:60-66`, guarded by `setNextDue`, `repository.ts:158-160`).
- Each posting is `createTransaction` with `recurringItemId` and `recurringOccurrence` (`poster.ts:33-50`).
- Link: `linkTransaction` (`service.ts:260-306`) sets item id, occurrence and category on a manual row. Checks: item active, row live, not scheduled, direction, occurrence matches cadence, no existing row for the occurrence.
- Edit: `updateRecurring` (`service.ts:198-251`): `replan` when cadence, day, month, timezone or active changes (`:227`); `restart` (`:186-196`) decides `starts_on`, and `planOccurrences` decides the next due date.
- Delete: archive (hidden, not posted or reminded again).
- Month view: `monthOccurrences` (`service.ts:317-383`): paid, skipped or upcoming per item from one posted-rows query.

### Tables
`recurring_items`, `recurring_skips`, `transactions` (insert via `createTransaction`, UPDATE on link), `categories` (read), budget alert tables via reconcile.

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| RC-1 | Medium | CONFIRMED | `recurring/poster.ts:94` and `:98`; `transactions/service.ts:544` | Each created occurrence calls `afterSpendWrite`, which runs a full budget reconcile for its month (ledger, caps, alert reads, marks, possible push), and `createTransaction` makes about ten more queries (category list, brand, timezone, today, insert, emit). `POST_BATCH` is 50 per 5-minute tick, so a backlog multiplies the cost. | Collect months across the run and reconcile once per user; resolve tz and categories once per item. |
| RC-2 | Low | CONFIRMED | `recurring/service.ts:134-136`, `:174` | Count check then insert (race, minor). A failed first posting hard-removes the item (`:174`); if the remove fails, an item with no posting is left behind. No money impact. | Soft-archive instead of hard remove. |
| RC-3 | Low | CONFIRMED | `recurring/service.ts:302` | `linkTransaction` uses `Date.now()` for the cache plan while the rest of the request uses `ctx.nowMs`. Inconsistent clock; affects tests. | Use `ctx.nowMs ?? Date.now()`. |
| RC-4 | Low | CONFIRMED | `recurring/service.ts:208-236`; `recurring/repository.ts` `update` | `updateRecurring` writes `next_due_date` taken from the pre-read `existing`. The poster's guarded `setNextDue` (`repository.ts:158`) does not protect this write, so a concurrent cache move can be overwritten. Self-heals next tick because `planOccurrences` works from facts. | Keep `next_due_date` out of user-edit writes, or guard with `updated_at`. |
| RC-5 | Low | SUSPECTED | `recurring/service.ts:186-196` (`restart`), `schedule.ts:71-90` | Editing day or cadence of a running item keeps `starts_on`'s period, so every uncovered period since then is posted (50 per tick). `starts_on` cannot be set by clients, so this needs uncovered history. Confirm the catch-up is wanted. | None if intended. |
| RC-6 | Low | CONFIRMED | `recurring/repository.ts` `postedMonths` (`LIMIT 36`) | A `counts_toward_budget` change reconciles at most 36 months, so older months' alert state can stay stale. | Document, or raise the limit. |
| RC-7 | Low | CONFIRMED | `recurring/service.ts:134` | `MAX_ITEMS_PER_USER` check is TOCTOU (as CA-3). | Same as CA-3. |

Passed: double-posting. A manual row re-added after a delete is allowed by the partial index (live rows only), and the skip prevents the poster re-posting the deleted period. Link occurrence duplicates are blocked by `findByOccurrence` and the same index.

---

## 9. Reminders (`/reminders`, public `/pay`, sender cron)

### Endpoints (`reminders/routes.ts`, mount `/reminders`; `reminders/pay.ts`, mount `/pay`)
| Method, path | Validation | Line |
|---|---|---|
| GET `/reminders` (`status` open/done/all, `limit` 1-200) | `reminderListQuerySchema` | 16 |
| POST `/reminders` | `reminderCreateSchema`: direction, title 1-80, amount `amountInput` nullish, due_date `YYYY-MM-DD`, cadence, lead_days, remind_time, timezone, upi_id (`UPI_ID_RE`, `reminders/schemas.ts:15`), counterparty_name <= 200; WRITE_LIMITER | 20 |
| PATCH `/reminders/:id` | `reminderPatchSchema` (all optional, status enum); WRITE_LIMITER | 24 |
| DELETE `/reminders/:id` | `reminderIdParamSchema`; WRITE_LIMITER | 28 |
| POST `/reminders/:id/complete` | `reminderCompleteSchema`: `transaction_id` uuid nullish, `amount` `amountInput` nullish; WRITE_LIMITER | 33 |
| POST `/reminders/:id/skip` | `reminderIdParamSchema`; WRITE_LIMITER | 37 |
| GET `/pay?pa&am&pn&tn` (public, no auth) | `parsePayQuery`: `pa` matches `UPI_ID_RE`, `am` 1-1,00,00,000 two places, `pn` letters/digits/space/dot/hyphen <= 40 and not impersonating Dime, `tn` note <= 80; rate-limited (`pay.ts:162`) | `pay.ts:162-181` |

### Flow
- Create and edit: `createReminder` (`reminders/service.ts:137-166`), `updateReminder` (`:168-218`) with a replan when date, cadence, lead days, time, timezone or status changes.
- Complete: `completeReminder` (`:243-299`). The payment is written with `addPayment` (`reminders/repository.ts:222-245`): a conditional insert. For a `receive` reminder paid from a credit, the credit's unallocated pool is checked in SQL (`:238-239`). The occurrence rolls forward for repeating reminders.
- Delete a transaction: `releaseTransaction` (`service.ts:306-331`) removes the payment and reopens the occurrence if it was settled.
- Suggestions: `listMatches` (`repository.ts:150-184`) finds one live transaction per reminder in a window, excluding already used ones.
- Sender cron (5-minute tick, `index.ts:38-41`): `sendDueReminders` (`reminders/sender.ts:159-189`), `TICK_CAP` 60 across reminders and recurring lead reminders. `handleReminder` (`:70-105`) emits with dedupe key `reminder:<id>:<due>:<step>` (`:87`), then advances with a conditional update (`:95`, `:98`).

### Tables
`reminders`, `reminder_payments`, `transactions` (read; pool), `recurring_items` (lead reminders), `user_settings`, `notifications` (via emitter), `user_push_tokens`.

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| RM-1 | Low | CONFIRMED | `reminders/service.ts:264` (`pays = body.amount`); `repository.ts:233-244` (non-pool path has no capacity check) | A debit (or a credit on a `pay` reminder) can settle more than its own amount: a Rs 100 debit can mark a Rs 500 bill fully paid. The ledger does not read pay-reminder payments, so money totals are unaffected; the reminder state is wrong. | Bound non-pool payments by the transaction amount. |
| RM-2 | Low | CONFIRMED | `reminders/service.ts:262` | No direction check: a `pay` reminder can be settled by a credit (which stays income), and a `receive` reminder by a debit. Same root as RM-1. | Require credit for `receive`, debit for `pay`. |
| RM-3 | Low | CONFIRMED | `reminders/service.ts` (no `emit` anywhere); `routes.ts` | Reminder writes publish nothing. Completion changes a credit's pool (see section 3). | Publish a `transactions` update for the linked row. |
| RM-4 | Medium | CONFIRMED | `reminders/service.ts:306-331` (`releaseTransaction`), called from `transactions/service.ts:754` | Release is `deletePayment` (`:311`) then an update that reopens the occurrence (`:330`), not batched. A failure in between leaves the reminder `done` with its payment gone (or the reverse). Same class as TX-1. | Batch with the transaction soft delete. |
| RM-5 | Medium | CONFIRMED | `reminders/pay.ts:167-179` (Android 302 to `intent://`); `:128` and `:141` (notice rendered only on the page) | On Android the notice "This link was not created by Dime" (`:128`) is never shown, because the 302 goes straight to the UPI app. Anyone can craft `pa`, `am` and `pn`. `IMPERSONATION_RE` (`:31`) checks only the payee name, not the UPI id or note. The code comment (`:165`) says the UPI app shows payee and UPI id before the PIN, which limits the harm. | Show the interstitial with the notice before opening the intent, or drop the auto-redirect. |
| RM-6 | Low | CONFIRMED | `reminders/service.ts:137-140` | Count check then insert (MAX 500), TOCTOU as CA-3. | As CA-3. |
| RM-7 | Low | CONFIRMED | `reminders/service.ts:243-299` (`completeReminder`) | Read-then-write for the occurrence total (`:256-257`, `:289`). Concurrent completes can overfill an occurrence (harmless: `remaining` is clamped to 0, `:44`). | None required. |

Passed: sender idempotency (dedupe key and conditional advance, `sender.ts:87-98`). Pay page: input allow-lists, escaping, CSP, percent-encoding (`pay.ts:43-107`, `:131-159`).

---

## 10. Reports (Broke Report, `/reports`)

### Endpoints (`reports/routes.ts`, mount `/reports`)
| Method, path | Validation | Line |
|---|---|---|
| GET `/reports` | none; lists the last `REPORT_LIST_MONTHS` months | 16 |
| GET `/reports/:period` | `periodParamSchema` | 18-20 |
| POST `/reports/:period/viewed` | `periodParamSchema`; WRITE_LIMITER | 22-24 |
| POST `/internal/reports/run` (cron secret) | `requireCronSecret` | `email/routes.ts:65` |

### Flow
- Cron: fan-out on IST days 1-3 (`email/digest.ts:76-106` -> `reports/fanout.ts:30`), selecting users with at least five spend rows in the month and no current notified report (`reports/repository.ts:136-157`), one `report` message per user on `EMAIL_QUEUE`.
- Consumer: `processReportMessage` (`email/consumer.ts`) -> `deliverReport` (`reports/service.ts:128-141`) -> `buildReport` (`:73-100`) -> `saveSnapshot` (`repository.ts:83-94`, replaces only an older version) -> `emitter.reportReady` (dedupe `report:<period>`) -> `markNotified`.
- Eligibility: a finished month in the user's timezone (`service.ts:76-77`), at least five debits (`:86`).

### Tables
`monthly_reports`, `transactions` (read through ledger-equivalent SQL), `user_settings`, `notifications`, `user_push_tokens`.

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| RP-1 | Low | CONFIRMED | `reports/repository.ts:136-157` | Per-user correlated `COUNT` subquery over all users on each fan-out day. Each subquery is bounded by `LIMIT`, and the index `transactions_user_local_date_idx` exists. Fine at current scale. | None required now. |
| RP-2 | Low | CONFIRMED | `reports/repository.ts:88` | Snapshot replaces only an older `version`, so a finished report does not change under the user. Pass. | None. |

---

## 11. Insights (no routes file; served as `GET /transactions/month-insights`)

`insights/service.ts` `monthInsightsData` runs four ledger queries in parallel (`periodLedger`, `dayTotals`, `payeeTotals`, `topSpends`) and derives everything from one definition. `insights/rollup.ts:10-18` computes shares exactly with BigInt, half-even at four decimals. `insights/schemas.ts` only shapes responses. No findings.

---

## 12. Brands and payees (`/brands`, `/payees`)

### Endpoints
| Method, path | Validation | Line |
|---|---|---|
| GET `/brands/search?q&limit` | `searchQuerySchema`: q trimmed 1-60, limit 1-20 (default 8) | `brands/routes.ts:15` |
| GET `/payees/suggestions?type&q` | `suggestionsQuerySchema`: type `debit`/`credit`, q <= 60 | `brands/routes.ts:25` |

### Flow
- Search: FTS5 `brands_fts MATCH ?` joined to `brands` and `categories` (`brands/service.ts:40-74`). Results are global catalogue data, cached per normalised query and limit (`MemoCache`, 10 minutes, 500 entries, `:37`). Bounded. Pass.
- Suggestions: `payeeSuggestions` (`:109-`) builds a CTE over every live transaction of the user and type (`:130-134`), computes window functions per group key, then applies `WHERE rn = 1` and `LIMIT` only at the end.
- Resolve for writes: `existingBrandId` (`:76-81`), `resolveBrandId` through `brand_aliases` (`:83-88`).

### Tables
`brands`, `brand_aliases`, `brands_fts`, `transactions` (read), `categories` (read).

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| BR-1 | Medium | CONFIRMED | `brands/service.ts:130-134` | The `base` CTE reads every live row of the user for the type and runs three window functions over all of them before the limit. Typed letter by letter, that is a full user scan per keystroke. The score only needs 90-day counts. | Aggregate with `GROUP BY` over the group key, limit to the last 12 months or the top N groups, and cache per user for a few minutes. |

---

## 13. Notifications (`/notifications`, budget alerts, emitter, push)

### Endpoints (`notifications/routes.ts`, mount `/notifications`)
| Method, path | Validation | Line |
|---|---|---|
| GET `/notifications?filter&before&limit` | `listQuerySchema` (opaque cursor `<created_at>|<id>`) | 16 |
| GET `/notifications/unread-count` | none | 20 |
| PATCH `/notifications/:id/read` | `notificationIdParamSchema`; WRITE_LIMITER | 22 |
| DELETE `/notifications/:id` | `notificationIdParamSchema`; soft delete; WRITE_LIMITER | 26 |

### Flow
- Writers: the emitter (`notifications/emitter.ts:105-111`): `insertDeduped` (`repository.ts:42-53`, `ON CONFLICT (user_id, dedupe_key) DO NOTHING`), then live publish, then push if the row is new and not silent. Used by budget alerts, reports, reminders, captures.
- Budget alerts (`notifications/budget-alerts.ts`): `reconcileBudgetAlerts` (`:137-197`) per month and scope; alerts for thresholds no longer true are deleted (`retire`, `:124-131`, hard delete); a threshold is raised only for the current month (`:160`, `:191`). `reconcileScope` (`:216-236`) writes the mark (`:233`) and then calls `raise` (`:234`).
- Push (`notifications/push.ts`): Expo, 100 messages per request, no retries (comment: re-posting could duplicate), `DeviceNotRegistered` prunes the token.

### Tables
`notifications`, `budget_alert_marks`, `user_push_tokens`, `budgets`, `category_budgets`, transactions (via ledger).

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| NT-1 | Medium | CONFIRMED | `budget-alerts.ts:232-234` | The mark is written before `raise`. If the insert (or its live publish) throws after the mark, the next reconcile sees `announced = true` and inserts the alert silently, so the user is never pushed for that threshold under that cap. The comment calls this deliberate ("never pushed twice"); the trade-off is a lost push. | Write the mark after a successful insert. `insertDeduped` already dedupes concurrent reconciles. |
| NT-2 | Low | CONFIRMED | `notifications/repository.ts` (`softDelete`); no purge anywhere (only `budget-alerts.ts:128` deletes) | Notification rows are never purged; soft-deleted and read rows accumulate. | Add retention (for example 180 days) to the hourly purge. |
| NT-3 | Low | CONFIRMED | `notifications/repository.ts:42-53` | A soft-deleted row keeps its `(user_id, dedupe_key)`, so the same key can never be re-inserted. Intended for reports; for reminder keys it is also fine. | None. |
| NT-4 | Low | CONFIRMED | `notifications/emitter.ts:79-103` | Push reads `listTokens` once per new row. Fine per notification; cost grows with backlog only. | None required. |

Passed: push is best-effort and never throws into the write (`emitter.ts:100-102`, `push.ts`).

---

## 14. Push tokens (`/me/push-token`)

### Endpoints (`push-tokens/routes.ts`)
| Method, path | Validation | Line |
|---|---|---|
| PUT `/me/push-token` | `pushTokenBodySchema` (strict; token 8-512, platform literal `android`); WRITE_LIMITER | 16 |
| DELETE `/me/push-token` | `pushTokenDeleteBodySchema` (strict; optional token); WRITE_LIMITER | 23 |

### Flow
`upsert` (`push-tokens/repository.ts:5-17`) inserts the token for the user, and on conflict reassigns `user_id` (`:11-12`). `deleteToken`, `deleteAllForUser`, `deleteByToken` (any owner, from Expo's `DeviceNotRegistered`).

### Tables
`user_push_tokens`.

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| PT-1 | Low | CONFIRMED | `push-tokens/repository.ts:11-12` | Any signed-in user can register another account's token. The device then receives the other account's pushes (for example budget alerts and reminder payees), and its own account stops receiving them there. Needs the token value, which is not guessable. The comment (`:4`) says this is intended for shared devices. | Keep, but document; or require the old owner's sign-out to have deleted the token. |
| PT-2 | Low | CONFIRMED | `push-tokens/schemas.ts:4` | Token is only length-checked, not format-checked (`ExponentPushToken[...]`), so arbitrary strings are sent to Expo. | Validate the Expo token format. |

---

## 15. Onboarding (`/me/onboarding-progress`)

GET `/me/onboarding-progress` (`onboarding/routes.ts:13`). `onboarding/service.ts:28-29` runs `EXISTS` checks on the user's own transactions (deleted rows excluded, recurring excluded for the first-expense check). Read-only, scoped. No findings.

---

## 16. User profile (`/me`, `/me/profile`)

### Endpoints (`user-profile/routes.ts`)
| Method, path | Validation | Line |
|---|---|---|
| GET `/me` | none; sends welcome email in the background when not onboarded (`user-profile/service.ts`, `getMe`) | 18 |
| PUT `/me/profile` | `profileUpdateBodySchema`: username 3-20 (trimmed), currency <= 10 (default INR), avatar_url <= 2048 nullish; WRITE_LIMITER | 29 |

### Tables
`users` (username, currency, avatar_url), `email_sends` (welcome, via `sendWelcomeIfNeeded`).

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| UP-1 | Low | CONFIRMED | `user-profile/schemas.ts:13`; `migrations/0001_init.sql:14` | `username` has no unique index and no character rule. Two accounts can share a name. | Decide whether usernames must be unique; if so add a partial unique index. |
| UP-2 | Low | CONFIRMED | `user-profile/schemas.ts:14` | `currency` is free text (<= 10 chars), not checked against ISO 4217. | Validate against a list. |
| UP-3 | Low | CONFIRMED | `user-profile/schemas.ts:15` | `avatar_url` accepts any URL <= 2048 chars, with no host allowlist (unlike `/profile/avatar/from-url`, `profile-avatar/fetch.ts:13-36`). The app loads it, so a user can point it at any host. | Accept only the Worker's `/media` URL or the allowlist. |

---

## 17. User settings (`/me/settings`)

### Endpoints (`user-settings/routes.ts`)
| Method, path | Validation | Line |
|---|---|---|
| GET `/me/settings` | none; `getOrCreate` | 20 |
| PATCH `/me/settings` | `settingsPatchSchema` (strict object, `user-settings/schemas.ts:24`; pct 50-95; overdue nudges 0-5; timezone `timezoneInput`); WRITE_LIMITER | 22-23 |

### Flow
`patch` (`user-settings/service.ts:74-97`): `patchFields` drops null and undefined (`:50-58`), `update` or `insertDefaults` (`repository.ts:30-82`). If a reminder field or the timezone changed (`affectsReminders`, `:71`), `replanUserReminders` (`reminders/replan.ts:17-32`) recomputes next instants in batches; failure is logged, not returned.

### Tables
`user_settings`, `reminders`, `recurring_items` (replan).

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| US-1 | Low | CONFIRMED | `user-settings/service.ts:50-58` | `null` means "unchanged", so a client cannot clear a nullable setting (only `upi_id` can be cleared, with `''`). | Document, or add an explicit clear sentinel. |
| US-2 | Low | SUSPECTED | `user-settings/service.ts:74-97` | A timezone change moves "today" (scheduled boundary) but does not re-check budget alerts or `matures_pending`. An alert can be late until the next write in that month. | Reconcile the current month on timezone change. |

---

## 18. User feedback (`/feedback`)

POST `/feedback` (`user-feedback/routes.ts:16`): `feedbackBodySchema` (type enum; message 1-1000 trimmed; the 8-character minimum is checked in the service, `user-feedback/service.ts`). WRITE_LIMITER. Stores reporter email and username from the account. No findings.

---

## 19. Profile avatar (`/profile/avatar`)

### Endpoints (`profile-avatar/routes.ts`)
| Method, path | Validation | Line |
|---|---|---|
| POST `/profile/avatar` | multipart `file`; `limitBody(5 MB + envelope)`; size check; magic bytes (`core/image-format` via `service.ts`); WRITE_LIMITER | 22-48 (`limitBody` at `:25`) |
| POST `/profile/avatar/from-url` | `avatarFromUrlBodySchema`: `image_url` <= 2048; allowlisted https host; WRITE_LIMITER | 50 |

### Flow
Upload: `uploadAvatar` (`profile-avatar/service.ts:6-28`) validates size and format, then `storeAvatar` (`repository.ts:12-33`) puts `avatars/<user>/avatar.<ext>` (`service.ts:23`) in R2 and updates `users.avatar_url` with a `?v=<ms>` cache buster.

### Tables
`users` (avatar_url), R2 `MEDIA`.

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| AV-1 | Low | CONFIRMED | `profile-avatar/service.ts:23` | The key includes the extension, so changing format (png to jpg) leaves the old object orphaned in R2. | Delete other-extension keys on store. |
| AV-2 | Low | CONFIRMED | `profile-avatar/fetch.ts:13-36`, `:50` | SSRF protections pass (see section 2). The allowlist contents come from config and were not read. | Confirm the allowlist. |

---

## 20. Email (digest, Brevo, fan-out, consumer, unsubscribe)

### Endpoints
| Method, path | Validation | Line |
|---|---|---|
| GET `/email/unsubscribe?token` | `unsubscribeQuerySchema`; HMAC token verified (`email/tokens.ts:38-56`) | `email/routes.ts:27-31` |
| POST `/internal/email/run` | `requireCronSecret` (`X-Email-Cron-Secret`, constant time); `runBodySchema` (kind) | `email/routes.ts:47` |
| POST `/internal/reports/run` | `requireCronSecret` | `email/routes.ts:65` |

### Cron and flow
- Cron at 02:30 UTC = 08:00 IST (`index.ts:48-49`, `EMAIL_DIGEST_CRON`): `runDigestCron` (`email/digest.ts:76-106`) picks due kinds for the IST day (weekly Mon-Wed, monthly days 1-3), then `fanOutDigest` (`:45-`) queues one message per user via `queueUserPages` (`queue-fanout.ts`, chunks of 100). Reports fan-out on days 1-3.
- Consumer (`email/consumer.ts:57-95`, batch concurrency 3): `sendDigest` (`email/service.ts:133-190`) claims (`sends-repository.ts:26-41`), builds the payload (`digest-payload.ts`), renders (`html.ts`), sends through Brevo (`email/service.ts:172`; `brevo.ts:71-84`, `retries: 0` at `:75`), then `markSent` (`service.ts:188`). On failure before the send, the claim is released (`:181`) and the message is retried (transient) or acked (permanent).
- Stale claim: a `pending` claim older than 5 minutes is reclaimed (`sends-repository.ts`, `PENDING_RECLAIM_AFTER_MS`).

### Tables
`email_sends`, `user_settings` (flags), `users` (email, username), `transactions` (through the ledger in the payload), `budgets`, `category_budgets`, `monthly_reports`, `notifications`.

### Findings
| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| EM-1 | Medium | SUSPECTED | `email/service.ts:172-188`; `email/sends-repository.ts:26-41` | At-least-once. If Brevo accepts the email but the response is lost (timeout, `brevo.ts:83` maps it to a transient error) or `markSent` (`:188`, outside the `try`) throws, the claim is released or left `pending`. After the 5-minute reclaim, a retry sends the digest again. Brevo retries are off (`brevo.ts:75`), so this is retry-driven only. | Pass a stable idempotency key to Brevo if its API supports one; otherwise accept and document. |
| EM-2 | Low | CONFIRMED | `email/routes.ts:27-31` | Unsubscribe is a GET that changes state. Mail scanners and link previews that prefetch GET links will unsubscribe users. | GET shows a confirmation page; POST performs the change (and support `List-Unsubscribe-Post`). |
| EM-3 | Low | CONFIRMED | `email/periods.ts:7`; `digest.ts:76` | Periods are keyed to IST and sent at 08:00 IST for every user. A user at UTC-5 gets the digest about 2.5 hours before their week ends. Cosmetic. | Document, or send per user timezone. |
| EM-4 | Low | CONFIRMED | `email/sends-repository.ts:78-96` (`listDigestUserPages`) | Filters on a `user_settings` flag with a `NOT EXISTS` per row and no index on the flag. Fine at current scale. | None now. |
| EM-5 | Low | CONFIRMED | `email/consumer.ts:82-93` | A permanent report failure is acked and logged, not retried (intended). Pass. | None. |

Passed: HTML escaping (`html.ts:21-24`), HMAC unsubscribe (`tokens.ts:38-56`), cron secret (`routes.ts:47`, `:65`), per-period claim (`sends-repository.ts:26-41`).

---

## 21. Cron wiring (`api/src/index.ts`)

| Cron | Handler | Line |
|---|---|---|
| `*/5 * * * *` (`SWEEP_CRON`) | `runSweep` (ingest recovery, purge in first run of the hour), `postDueRecurring`, `sendDueReminders`, `backfillLocalDates`, `backfillPayeeKeys` run with `Promise.allSettled`; the first rejection is rethrown after all finish | `index.ts:36-47` |
| `30 2 * * *` | `runDigestCron` (digests, report fan-out) | `index.ts:48-49` |
| `0 * * * *` (`MATURING_CRON`) | `matureScheduled` | `index.ts:52-53` |

Crons match `api/wrangler.jsonc:114`. Overlap and idempotency are covered in section 2.

| Id | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| CR-1 | Low | CONFIRMED | `index.ts:38-47` | One failing job makes the whole tick report as failed (rethrow after all finish). Logs only; the other jobs complete. | None required. |

---

## 22. Unknowns and gaps

- Which app builds send `Idempotency-Key` on POST `/transactions` (TX-4). Only current frontend source was checked.
- Whether clients refetch after reminder, budget and recurring writes (section 3). The app source was not read.
- Runtime cost of the 5-minute tick under a real backlog (RC-1). Not measured; estimated from the query count in the code.
- Brevo's API idempotency support (EM-1). Not checked (no external lookup done).
- Allowlist contents for avatar URLs (AV-2) and the Brevo and Expo configuration.
- Not read in detail: `reports/snapshot.ts` (pure computation), `recurring/match.ts`, `reminders/plan.ts` and `schedule.ts` (time arithmetic), `email/digest-payload.ts`, `email/service.ts` unsubscribe and welcome paths, `email/quotes.ts`, `notifications/schemas.ts`, `user-settings/snapshot.ts`, `transactions/aggregates.ts` beyond `budgetPicture`, `transactions/schemas.ts` `kindFitsType` and `defaultKind`, `core/db.ts` batch helpers.
- Migrations were checked for the indexes and foreign keys these features use (`0001`, `0004`, `0017`, `0018`, `0019`, `0020`), not in full.
- `docs/rewrite/parity-spec.md` was not read; contracts were checked against code only.
- Some route line numbers in sections 4, 10 and 12 were read from the file body, not grepped; they are within a line or two.
