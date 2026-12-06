# Dime database layer audit (read-only discovery)

Date: 2026-12-05. Scope: `api/migrations/` (0001–0020), `api/src/core/{db,db-errors,decimal}.ts`, repositories under `api/src/features/*/repository.ts`, raw SQL in services, purge jobs, backup notes.
Method: every migration read in full; every `prepare(`, `batch(`, and interpolated SQL fragment grepped; write paths traced in services. No repo file edited. No remote D1 access, no `EXPLAIN QUERY PLAN` run (not permitted for this agent), so index findings marked SUSPECTED need a local EXPLAIN.
Tooling note: Context7 is not loaded for this agent, so statements about D1 platform behaviour are from the repo's own docs and tests, not from a live doc lookup.

---

## 1. Schema

### 1.1 Migration inventory
| File | Status |
|---|---|
| 0001_init … 0009_onboarding_progress | present |
| 0010_engine, 0011_engine_usage | never on main. Added in b5ea8f1 (predictive engine), reverted in 3cd388c. Only CREATE TABLE statements, no changes to existing tables. |
| 0012_drop_engine | `DROP TABLE IF EXISTS` for all six engine tables, so it applies cleanly whether or not 0010/0011 ever ran remotely |
| 0013 … 0020 | present |

Gap impact: `wrangler d1 migrations` records applied files by filename in `d1_migrations` and applies pending files in filename order. A numbering gap is harmless. Whether 0010/0011 were ever applied to the remote DB cannot be checked from here; 0012 makes both cases converge. DEPLOY.md:99 lists only 0001, 0002, 0003, 0005, 0006 as "the schema" and is stale (DOC drift, see DB-12).

### 1.2 Reconstructed final schema (after 0020)
Types are SQLite affinities. "FK" is `REFERENCES parent(col) ON DELETE <action>`. Every user-owned table has `user_id ... REFERENCES users(id) ON DELETE CASCADE`, not repeated below.

**users** (0001:12, 0009:4): id TEXT PK; username; currency TEXT NOT NULL DEFAULT 'INR'; created_at/updated_at TEXT NOT NULL; avatar_url; email; first_agent_question_at. No UNIQUE on email.

**categories** (0001:22, 0004, 0007:7): id PK; name NOT NULL; icon_name; color; is_system INTEGER NOT NULL CHECK(0,1); created_at; user_id NULL FK users CASCADE (NULL = system); scope TEXT NOT NULL DEFAULT 'spend' CHECK(spend, recurring_expense, recurring_income).
Indexes: `categories_user_name_uniq` UNIQUE(user_id, lower(name)) WHERE is_system=0 AND user_id NOT NULL; `categories_user_idx`(user_id). The cross-user unique on lower(name) was dropped in 0004:4. System names vs custom names are checked in the app only. 25 system rows seeded (10 spend in 0001:37-47, 15 recurring in 0007:10-25).

**transactions** (0001:49, 0006:28, 0008:39, 0015, 0017:23-27, 0018, 0020:5): id PK; user_id NOT NULL FK users CASCADE; amount INTEGER NOT NULL CHECK(amount > 0), cents; type NOT NULL CHECK(debit, credit); note; detected_via CHECK(manual, sms, voice, scan, notification); transaction_at NOT NULL; created_at; updated_at; deleted_at (soft delete); category_id FK categories SET NULL; receipt_url; voice_url; counterparty_name; counterparty_type DEFAULT 'merchant' CHECK(merchant, person, self_transfer, unknown); counterparty_normalized; payment_hash (identity only, see 1.3); payee_key NOT NULL; recurring_item_id FK recurring_items SET NULL; brand_id FK brands SET NULL; kind NOT NULL DEFAULT 'spend' CHECK(spend, income, transfer, payback); local_date; month_key; recurring_occurrence; needs_review INTEGER NOT NULL DEFAULT 0 CHECK(0,1); matures_pending INTEGER NOT NULL DEFAULT 0 CHECK(0,1).
Triggers (0019:18-28): `transactions_kind_check_insert` (BEFORE INSERT) and `transactions_kind_check_update` (BEFORE UPDATE OF kind, type) both RAISE(ABORT) when kind does not fit type.
Indexes (16 plus PK autoindex):
- transactions_user_at_idx (user_id, transaction_at DESC)
- transactions_user_updated_idx (user_id, updated_at DESC)
- transactions_user_active_idx (user_id) WHERE deleted_at IS NULL
- transactions_category_idx (category_id)
- transactions_counterparty_normalized_idx (counterparty_normalized)
- transactions_user_payee_idx (user_id, payee_key) WHERE deleted_at IS NULL
- transactions_user_job_hash_uniq UNIQUE (user_id, payment_hash) WHERE payment_hash LIKE 'job:%' AND deleted_at IS NULL (0017:108)
- transactions_recurring_idx (recurring_item_id, transaction_at) WHERE recurring_item_id NOT NULL
- transactions_user_brand_idx (user_id, type, brand_id) WHERE deleted_at IS NULL
- transactions_recurring_occurrence_uniq UNIQUE (user_id, recurring_item_id, recurring_occurrence) WHERE recurring_occurrence NOT NULL AND deleted_at IS NULL (0017:112)
- transactions_user_local_date_idx (user_id, local_date) WHERE deleted_at IS NULL
- transactions_local_date_pending_idx (id) WHERE local_date IS NULL
- transactions_payee_unknown_idx (id) WHERE payee_key='unknown' AND counterparty_name <> ''
- transactions_user_dupe_idx (user_id, payee_key, local_date) WHERE deleted_at IS NULL
- transactions_deleted_idx (deleted_at) WHERE deleted_at NOT NULL (0018:65)
- transactions_matures_pending_idx (local_date) WHERE matures_pending=1 AND deleted_at IS NULL (0020:7)
Dropped: `transactions_user_payment_hash_uniq` (0017:107), `transactions_user_legacy_hash_uniq` (0017:110, dropped 0019:16).

**budgets** (0001:80): id PK; user_id NOT NULL UNIQUE FK CASCADE (one budget per user); monthly_budget INTEGER NOT NULL CHECK(>=0); daily_budget INTEGER CHECK(>=0) (DEAD, see DB-10); created_at; updated_at.

**category_budgets** (0001:89): id PK; user_id FK CASCADE; category_id NOT NULL FK categories CASCADE; monthly_amount INTEGER NOT NULL CHECK(>0); UNIQUE(user_id, category_id).

**notifications** (0001:99, rebuilt 0014:28-50 and 0015:62-85 because a CHECK cannot be altered): id PK; user_id FK CASCADE; kind NOT NULL CHECK(5 values incl. report_ready, reminder_due); title; body; action_type CHECK(...); action_transaction_id FK transactions SET NULL; action_reminder_id FK reminders SET NULL; dedupe_key; read_at; deleted_at; created_at; action_period_key CHECK GLOB; UNIQUE(user_id, dedupe_key). Index notifications_user_created_idx (user_id, created_at DESC) WHERE deleted_at IS NULL.

**user_settings** (0001:115, 0013:4, 0014:25-26, 0015:48-60, 0017:160): user_id PK FK CASCADE; about 30 boolean and enum columns with CHECKs; warn_pct columns CHECK BETWEEN 50 AND 95; daily_expense_reminder_time and reminder_time, reminder_quiet_* CHECK on HH:MM; reminder_default_lead_days JSON array CHECK; reminder_overdue_nudges CHECK 0-5; card_layouts TEXT; upi_id; timezone; count_cash_withdrawals_as_spend. Dead: budget_daily_alerts_enabled, budget_daily_warn_pct.

**user_feedback** (0001:138): id PK; user_id FK CASCADE; message NOT NULL; feedback_type CHECK(bug, idea, enhancement); reporter_email; reporter_username; created_at.

**user_push_tokens** (0001:148): id PK; user_id FK CASCADE; expo_push_token NOT NULL UNIQUE; platform CHECK='android'; created_at; updated_at. Index user_push_tokens_user_idx (user_id).

**email_sends** (0001:158): id PK; user_id FK CASCADE; kind CHECK(welcome, weekly, monthly); period_key NOT NULL; status CHECK(pending, sent); sent_at; brevo_message_id; created_at; claimed_at NOT NULL; UNIQUE(user_id, kind, period_key). Index email_sends_pending_claimed_idx (claimed_at) WHERE status='pending'.

**jobs** (0001:172): id PK; user_id FK CASCADE; kind NOT NULL (no CHECK); payload TEXT NOT NULL DEFAULT '{}'; status CHECK(pending, processing, done, failed); attempts INTEGER NOT NULL DEFAULT 0; last_error; idempotency_key; result; created_at; updated_at. Indexes jobs_user_idempotency_uniq UNIQUE (user_id, idempotency_key) WHERE NOT NULL; jobs_status_updated_idx (status, updated_at).

**agent_usage** (0001:188): PK (user_id, day); FK CASCADE; prompt_tokens, completion_tokens, turns INTEGER NOT NULL DEFAULT 0; updated_at.

**agent_feedback** (0001:198): id PK; user_id FK CASCADE; turn_id NOT NULL; rating CHECK(up, down); comment CHECK length <= 1000; UNIQUE(user_id, turn_id).

**auth_identities** (0002:6): PK (provider, subject); user_id FK CASCADE; email; created_at. Index auth_identities_user_idx (user_id).

**auth_sessions** (0002:16): id PK; user_id FK CASCADE; refresh_hash NOT NULL UNIQUE (SHA-256 hex); family_id NOT NULL; created_at; expires_at NOT NULL; revoked_at; replaced_by (no FK). Indexes auth_sessions_user_idx, auth_sessions_family_idx.

**ai_usage** (0003:6): day PK; neurons; updated_at. Global, no user.

**ai_user_usage** (0003:12, 0005:4-5): PK (user_id, day); FK CASCADE; captures (dead); updated_at; receipts; voices.

**recurring_items** (0006:6, 0015:44-46, 0016:5, 0017:159, 0018:14): id PK; user_id FK CASCADE; kind CHECK(income, subscription); name; amount INTEGER NOT NULL CHECK(>0); category_id FK categories SET NULL; cadence CHECK(monthly, yearly); day_of_month CHECK 1-31; month_of_year CHECK 1-12 NULLable; timezone NOT NULL; next_due_date NOT NULL; active CHECK(0,1); note; created_at; updated_at; CHECK ((cadence='yearly') = (month_of_year IS NOT NULL)); remind_lead_days JSON array; next_remind_at; archived_at; starts_on (nullable, see DB-16); counts_toward_budget CHECK(0,1). Indexes recurring_items_user_idx (user_id), recurring_items_due_idx (active, next_due_date), recurring_items_remind_idx (next_remind_at) WHERE NOT NULL.

**brands** (0008:5): id PK (for example 'wd:Q…'); name NOT NULL; domain; logo_url; category_id FK categories SET NULL; country; popularity NOT NULL DEFAULT 0; source CHECK(wikidata, nsi, manual); wikidata_id; updated_at. Index brands_domain_idx (domain). Public reference data, no user_id.

**brand_aliases** (0008:22): alias PK; brand_id NOT NULL FK brands CASCADE. Index brand_aliases_brand_idx.

**brands_fts**: FTS5 virtual table (brand_id UNINDEXED, name, aliases), prefix 1-3 (0008:29-35). Shadow tables brands_fts_data/_idx/_content/_docsize/_config exist implicitly.

**transaction_offsets** (0017:120): id PK; user_id FK CASCADE; credit_id NOT NULL FK transactions CASCADE; debit_id NOT NULL FK transactions CASCADE; amount INTEGER NOT NULL CHECK(>0); created_at; UNIQUE(credit_id, debit_id); CHECK(credit_id <> debit_id). Indexes transaction_offsets_debit_idx (debit_id), transaction_offsets_user_idx (user_id).

**budget_history** (0017:133): NO PRIMARY KEY. user_id FK CASCADE; month_key CHECK GLOB 'YYYY-MM'; scope CHECK(monthly, category); category_id FK categories CASCADE; amount_cents INTEGER NOT NULL CHECK(>=0); updated_at; CHECK ((scope='category') = (category_id NOT NULL)). Unique expression index budget_history_uniq (user_id, month_key, scope, COALESCE(category_id,'')); budget_history_user_scope_idx (user_id, scope, month_key).

**budget_alert_marks** (0017:152): PK (user_id, dedupe_key); FK CASCADE; cap_cents INTEGER NOT NULL; WITHOUT ROWID.

**recurring_skips** (0018:23): PK (item_id, occurrence); item_id FK recurring_items CASCADE; user_id FK CASCADE; occurrence CHECK GLOB date; created_at.

**reminders** (0015:17): id PK; user_id FK CASCADE; direction CHECK(pay, receive); title CHECK length 1-80; amount INTEGER NULLable CHECK(>0); counterparty_name; payee_key; upi_id; due_date CHECK GLOB; cadence CHECK(none, weekly, monthly, yearly); anchor_day CHECK 1-31; lead_days JSON array; remind_time; timezone NOT NULL; status CHECK(open, done, dismissed); completed_at; completed_txn_id FK transactions SET NULL; used_txn_ids (unused since 0018, DB-10); fired_through; next_fire_at; created_at; updated_at. Indexes reminders_fire_idx (next_fire_at) WHERE status='open' AND NOT NULL; reminders_user_idx (user_id, status, due_date).

**reminder_payments** (0018:41): id PK; reminder_id FK reminders CASCADE; user_id FK CASCADE; txn_id UNIQUE FK transactions CASCADE (NULL for a manual payment); amount_cents INTEGER NOT NULL CHECK(>0); due_date NOT NULL; created_at. Indexes reminder_payments_reminder_idx (reminder_id, due_date), reminder_payments_user_idx (user_id).

**monthly_reports** (0014:14): PK (user_id, period_key); FK CASCADE; period_key CHECK GLOB; version INTEGER NOT NULL; snapshot TEXT NOT NULL (JSON); created_at; viewed_at; notified_at.

Non-app tables: `d1_migrations` (wrangler-managed). Dropped over time: categories_name_uniq (0004), payment-hash uniques (0017, 0019), engine tables (0012), tz_fixed_offsets (0017:97). Triggers dropped by 0019:11-16: transactions_kind_after_insert, transactions_kind_after_type_update, transactions_kind_before_update, transactions_recurring_occurrence_after_insert, recurring_items_starts_on_after_insert.

### 1.3 ER summary
- `users` is the root. Every user-owned table has `user_id` FK with ON DELETE CASCADE (checked for all 24 user-owned tables: categories, transactions, budgets, category_budgets, notifications, user_settings, user_feedback, user_push_tokens, email_sends, jobs, agent_usage, agent_feedback, auth_identities, auth_sessions, ai_user_usage, recurring_items, recurring_skips, reminders, reminder_payments, transaction_offsets, budget_history, budget_alert_marks, monthly_reports, plus brand-independent ones). Global: ai_usage, brands, brand_aliases, brands_fts.
- `transactions` is the hub: transaction_offsets (credit and debit, CASCADE), reminder_payments.txn_id (CASCADE), reminders.completed_txn_id (SET NULL), notifications.action_transaction_id (SET NULL), recurring postings via recurring_item_id (SET NULL), brand_id to brands (SET NULL), category_id to categories (SET NULL).
- `recurring_items` to transactions (SET NULL), recurring_skips (CASCADE).
- `reminders` to reminder_payments (CASCADE), notifications.action_reminder_id (SET NULL).
- `categories` to transactions, recurring_items, brands (SET NULL), category_budgets, budget_history (CASCADE).
- Identity: auth_identities(provider, subject) to users; auth_sessions to users, linked by family_id (no FK).

### 1.4 Money representation
- All money columns are INTEGER cents: transactions.amount, budgets.monthly_budget, category_budgets.monthly_amount, recurring_items.amount, reminders.amount, reminder_payments.amount_cents, transaction_offsets.amount, budget_history.amount_cents, budget_alert_marks.cap_cents. No REAL, NUMERIC, DECIMAL or FLOAT column in any migration (grep confirmed; only comments mention "real" or "numeric").
- Every money column has a CHECK (>0 or >=0), except budget_alert_marks.cap_cents and the nullable reminders.amount (CHECK NULL or >0).
- Conversion at the boundary: core/decimal.ts:91-94 (toCents, for JSON numbers from SQL), :108-112 (decimalToCents, exact half-even), :97-102 (formatCents). Request amounts capped at 10 whole digits (decimal.ts:17), so values stay well inside 2^53 cents.
- Positive finding: no float arithmetic for money on the write path.

---

## 2. Indexes vs query patterns

| Pattern (citation) | Index used | Verdict |
|---|---|---|
| Transaction list: `user_id=? AND deleted_at IS NULL AND NOT scheduled ORDER BY transaction_at DESC, id DESC LIMIT ? OFFSET ?` (transactions/repository.ts:96-99) | transactions_user_at_idx (ordered scan) | OK. OFFSET paging is O(offset), acceptable at 200 max. |
| Scheduled list `ORDER BY COALESCE(local_date, date(...))` (repository.ts:112-114) | transactions_user_local_date_idx only for the range; sort is per user | OK at per-user scale |
| Monthly ledger / reports: `user_id=? AND deleted_at IS NULL AND local_date BETWEEN ?` (transactions/ledger.ts:130-132, reports/repository.ts:34-41) | transactions_user_local_date_idx | OK. Fallback arm `local_date IS NULL AND transaction_at range` uses transactions_user_at_idx. |
| Possible-duplicate check (`user_id, payee_key, local_date`) | transactions_user_dupe_idx | OK |
| Capture idempotency: `user_id=? AND payment_hash=? AND deleted_at IS NULL LIMIT 1` (repository.ts:133) | Partial unique index transactions_user_job_hash_uniq has predicate `payment_hash LIKE 'job:%'`. The query does not repeat that predicate, so SQLite is unlikely to use the partial index. | SUSPECTED: falls back to user scan. Fix: add `AND payment_hash LIKE 'job:%'` to the query or add a plain index. Needs EXPLAIN. |
| Recurring history and occurrences (recurring/repository.ts:80, 138) | transactions_recurring_idx (recurring_item_id = ? implies the partial predicate) and occurrence unique index | OK |
| Money offsets capacity (offsets.ts:147-157) | transaction_offsets_debit_idx, UNIQUE(credit_id, debit_id), transactions PK | OK |
| Reminder payments per occurrence (reminders/repository.ts paidFor) | reminder_payments_reminder_idx (reminder_id, due_date) | OK |
| Reminder payment by txn (repository.ts:212) | txn_id UNIQUE | OK |
| Reminders due (reminders/repository.ts:79) | reminders_fire_idx (partial predicate matches) | OK |
| Reminders list (repository.ts:20) | reminders_user_idx (user_id, status, due_date) | OK |
| Budget per user (budgets/repository.ts:30) | budgets UNIQUE(user_id) | OK |
| Budget cap per month (budgets/history.ts:19, :43) | budget_history_user_scope_idx (user_id, scope, month_key) and budget_history_uniq | OK |
| Recurring due (recurring/repository.ts:148) | recurring_items_due_idx (active, next_due_date) | OK |
| Recurring reminder due (repository.ts:168) | recurring_items_remind_idx | OK |
| Jobs claim and stranded sweep (jobs/repository.ts:179, 201) | jobs_status_updated_idx (status, updated_at) | OK. The stranded predicate is an OR over status, which SQLite can use. |
| Jobs purge `manual_create` (jobs/repository.ts:216-236 via jobs/purge.ts rule) | No index on (kind, updated_at) | SUSPECTED full scan, hourly. Low. |
| Jobs idempotency (repository.ts:98) | jobs_user_idempotency_uniq | OK |
| Notifications inbox (notifications/repository.ts:12, 32) | notifications_user_created_idx (partial predicate matches `deleted_at IS NULL`) | OK |
| Notifications purge (jobs/purge.ts tableRules) `deleted_at IS NOT NULL AND deleted_at < ?` | none on deleted_at | CONFIRMED full scan, hourly (see DB-08) |
| Auth session purge (jobs/purge.ts:30) `expires_at < ? OR (revoked_at NOT NULL AND revoked_at < ?)` | none on expires_at or revoked_at | CONFIRMED full scan, hourly (DB-08) |
| Usage purge `day < ?` (ai_user_usage, agent_usage PK (user_id, day)) | not a prefix of the PK | CONFIRMED full scan, small tables (Low) |
| Transaction purge (transactions/purge.ts:34) `deleted_at IS NOT NULL AND deleted_at < ? ORDER BY deleted_at` | transactions_deleted_idx | OK |
| Refresh-token lookup (auth/repository.ts:75-81) | UNIQUE(refresh_hash) | OK |
| Session revoke by family (auth/repository.ts:118-121) | auth_sessions_family_idx | OK |
| Push tokens (push-tokens repo) | user_push_tokens_user_idx, UNIQUE(expo_push_token) | OK |
| Email claim (email/sends-repository.ts:85) | email_sends_pending_claimed_idx (status partial) and user_settings PK | OK |
| Agent SQL views (sql-guard.ts:79-85) | `user_id = ?1` on each view, served by the user indexes above | OK |
| Category list `(is_system=1 OR user_id=?)` (categories/repository.ts:31) | categories_user_idx only, is_system unindexed (OR) | OK: table is about 25 system rows plus user rows |

**Foreign-key child columns with no index** (SQLite scans the child table when the parent row is deleted; the purge deletes 50 transactions per batch, so these are hit):
- notifications.action_transaction_id (0014:35): full scan of notifications per deleted transaction.
- notifications.action_reminder_id (0015:75): same, for reminder deletes.
- reminders.completed_txn_id (0015:34): full scan of reminders per deleted transaction.
- recurring_items.category_id (0006:12), brands.category_id (0008:10), budget_history.category_id (0017:137): small tables, minor.
Verdict: SUSPECTED Low to Medium cost. Fix: indexes on these columns (partial where NOT NULL).

**Index overhead:** transactions carries about 17 index B-trees, including 4 partial UNIQUE. Every insert and update touches most of them. Worth a periodic review, not a blocker (Low).

---

## 3. Integrity

### 3.1 What the schema enforces (positive)
- Money amounts CHECK > 0 (0001:52, 0006:11, 0015:22, 0017:125, 0018:46).
- Kind matches direction via BEFORE INSERT and BEFORE UPDATE OF kind, type triggers (0019:18-28).
- Duplicate-proof identities: capture (`job:<id>` unique per user, 0017:108), recurring occurrence (0017:112), reminder payment per transaction (`txn_id UNIQUE`, 0018:45), offset pair (0017:127), email send per period (0001:168), idempotency key (0001:185), refresh token (0002:19).
- Cascade for all user-owned rows (see 1.3).
- Auth rotation is a compare-and-set in a batch (auth/repository.ts:88-104).

### 3.2 What only the app enforces (no DB backstop)
- Category visibility: a transaction's category_id must be a system or own category. Checked in `resolveCategory` (transactions/service.ts:339-345). No FK or trigger (DB-05).
- recurring_item_id, brand_id, completed_txn_id, offset user_id: all user-scoped in the app (offsets.ts:119-120 loads both sides with userId; reminders/service.ts liveTransaction(db, userId, ...)). No constraint (DB-05).
- Offset capacity (sum of links <= amount) and reminder pool. Enforced atomically in INSERT ... SELECT on create (offsets.ts:147-157; reminders/repository.ts:233-241), but NOT on amount or kind edits (DB-02).
- recurring_occurrence without recurring_item_id, and the reverse: no CHECK pairing them (0017:26).
- Custom category name vs system names: 409 in the service only (0004:2-3).
- Soft-delete versus skip: a deleted recurring posting must have a skip row. Two sequential writes (DB-03).

### 3.3 Duplicates and orphans
- Manual duplicates are allowed by design (0017:14). Not a bug.
- Orphans: none found in the schema, because every FK has an explicit action. Hard-deleting a transaction cascades offsets and reminder payments (transactions/purge.ts:23-24 docstring) and nulls notification and reminder links. This depends on FK enforcement (see 9.1).
- restoreRow then removeSkip then dropOverfullOffsets are three sequential writes (transactions/service.ts:773-781). A partial failure leaves a live row with a stale skip or overfull links. Low, because each step is idempotent and the next call repairs it.

---

## 4. SQL construction and injection

All user values are bound with `?` through `stmt`/`first`/`all`/`run`/`batch` (core/db.ts:21-46). Every interpolated fragment was inspected.

**Dynamic identifiers, all safe:**
- user-settings/repository.ts:73-75 (`SET ${c} = ?` from Object.keys(patch)). Safe because the request body schema is `z.strictObject` (user-settings/schemas.ts:24) and the service only forwards known keys (user-settings/service.ts:47-59).
- user-settings/repository.ts:43-47 (INSERT columns from Object.keys(values)). Keys come from DEFAULT_SETTINGS and internal overrides only.
- transactions/repository.ts:302-306 (`SET ${column} = ?`). Gated by the PATCHABLE allowlist (repository.ts:255-272), and the service builds the patch from explicit body fields (transactions/service.ts:606-676). Defence in depth, not reachable with an attacker key.
- user-profile/repository.ts:23-36 (column list is constant apart from avatar).
- jobs/purge.ts:59 `DELETE FROM ${table}`: table names come from the constant list in tableRules (jobs/purge.ts:25-35).
- email/sends-repository.ts:79 `${column}` from a two-value kind switch.
- auth/repository.ts:121-125 `${col}` from a typed union ('id' or 'refresh_hash').
- ai/neuron-cap.ts:118-133 `${col}` from KIND_COLUMN, a fixed map.
- agent/entities.ts:15 VISIBLE_CATEGORY is a constant.
- transactions/scheduled.ts:14 notScheduledSql: its `todaySql` argument is always a placeholder or a constant at every call site (grep: 16 call sites).
- transactions/ledger.ts:104 and offsets.ts:206 pass internal constants as SQL text (`kinds` is a fixed string).

**The one user-authored SQL path:** agent `run_sql`. The model's SELECT text is concatenated into the statement at sql-guard.ts:285-287 and prepared at sql-guard.ts:341. Defences:
- Lexer (sql-guard.ts:209-271): one statement; first token must be SELECT or WITH; forbidden words (sql-guard.ts:190-193: attach, pragma, insert, update, delete, replace, create, drop, alter, begin, commit, and others); forbidden names (sql-guard.ts:196-198: main, temp, load_extension, readfile, writefile, edit, dbstat, randomblob, zeroblob); forbidden prefixes sqlite_, _cf_, pragma_ (sql-guard.ts:199); no CTE may reuse a table name (sql-guard.ts:246-268); max 4000 chars (sql-guard.ts:24).
- Shadowing: every table in the migrations is either exposed through a user-scoped view (sql-guard.ts:79-85, all filter `?1`) or shadowed by an empty CTE (sql-guard.ts:39-69). I checked the list against all 27 tables plus brands_fts and d1_migrations. None is missing.
- Row cap 200 (sql-guard.ts:26). Time cap 3000 ms is JS-only (sql-guard.ts:27, 345): the D1 query keeps running after the timeout (DB-06).
- Test coverage: api/test/agent-sql-guard.test.ts. Coverage of lexer edge cases (quoting, comments, unicode identifiers) not reviewed in depth.
Verdict: no SQL injection found. Residual risk rests on a hand-written lexer, because D1 offers no SQLite authorizer (DB-06).

**Other concatenation with user input:** none found. The LIKE patterns are bound (transactions/repository.ts:86-92, ESCAPE '\\').

---

## 5. Batch versus sequential writes

**Atomic (db.batch or single statement):**
- createUserWithIdentity: users + auth_identities (auth/repository.ts:38-47).
- Session rotation: revoke + compare-and-set insert (auth/repository.ts:88-104).
- Budget upsert + budget_history (budgets/repository.ts:41-44).
- Category budget set + history (categories/repository.ts:140).
- Offsets create: one INSERT ... SELECT with capacity checks (offsets.ts:147-157).
- Reminder payment with credit pool: one INSERT ... SELECT (reminders/repository.ts:233-241).
- Reminder replan (reminders/replan.ts:30) and backfills (transactions/backfill.ts:43, 81): chunked batches, not one transaction across chunks. Acceptable because each is idempotent.

**Sequential, can partially fail:**
- DB-03 deleteTransaction: soft-delete (transactions/service.ts:746) then addSkip (:752) then releaseTransaction (:754).
- DB-04 releaseTransaction: deletePayment (reminders/service.ts:311) then reminder update (:330) in the callers.
- DB-02 amount/kind edit: check (service.ts:643) then UPDATE (:680) with no re-check of links in the UPDATE (repository.ts:293-330).
- restoreTransaction: restoreRow (:773), removeSkip (:779), dropOverfullOffsets (:781) (DB-14).
- Recurring post: postOccurrence then cacheNextDue (recurring/poster.ts:98-100). Safe by design: the occurrence unique index blocks a second row and the cache is recomputed.
- Capture pipeline: createTransaction then job completion (ingest/pipeline.ts). Safe: a retry is caught by job:<id> unique.
- Reminder pay: addPayment then reminder update (reminders/service.ts:273, 296). Safe: a retry finds `used` (service.ts:261) and skips the insert.

---

## 6. Account deletion and cascade completeness

**DB-01 (CONFIRMED, Critical): there is no account deletion flow.**
- No route deletes a user. The DELETE routes are per record only: budgets/routes.ts:46, categories/routes.ts:37, notifications/routes.ts:26, push-tokens/routes.ts:23, recurring/routes.ts:59, reminders/routes.ts:28, transactions/routes.ts:69 and :194. Auth exposes sign-out only (auth/routes.ts:25).
- Frontend: no "delete account" text or call (grep of frontend/ for delete account, deleteAccount, delete_account, account/delete returned nothing).
- `DELETE FROM users` appears only in tests and eval fixtures (api/test/d1-repository.test.ts:60, profile.test.ts:62, 93; api/evals/generate.ts:295).
- The cascade is complete at DB level: d1-repository.test.ts:55-63 proves that deleting a user cascades to transactions, budgets, notifications and custom categories.
- Outside the DB the cascade does NOT clean up: R2 objects under receipts/, voice_inputs/ and avatars/ (DEPLOY.md:34; R2 has no versioning, DEPLOY.md:168); the Expo push tokens (deleted by cascade, but not revoked upstream); the Brevo contact; open UserHub WebSocket sessions; and any external Google identity.
- Google Play requires in-app account deletion for apps that let users create accounts. Fix: a `DELETE /me` that revokes sessions, deletes the R2 prefixes for that user, then deletes the users row (cascade), in an order that leaves no orphan; plus a UI entry and a data-safety declaration.

**Retention of personal data without deletion path:** users.email, auth_identities.email, user_feedback.reporter_email, reporter_username, agent_feedback.comment (free text up to 1000 chars, 0001:203). All stay until the user row is deleted, which cannot happen (DB-01).

---

## 7. Data retention and purge

Retention constants (features/jobs/purge.ts:10-16; features/transactions/purge.ts:9):
| Data | Rule | Where |
|---|---|---|
| Finished jobs (done, failed) | 30 days, keeps stranded capture jobs when media store present | jobs/purge.ts:10, :49-60 |
| manual_create idempotency jobs | 30 days | jobs/purge.ts:12 |
| auth_sessions | expired or revoked, 7 days | jobs/purge.ts:14, :30 |
| ai_usage, ai_user_usage, agent_usage | day < 90 days | jobs/purge.ts:15, :31-33 |
| notifications soft-deleted | 30 days | jobs/purge.ts:16, :34 |
| transactions soft-deleted | 30 days, R2 media deleted first, then rows (cascade) | transactions/purge.ts:9, :27-60 (media at :42) |

Scheduled hourly at minute 0 (features/ingest/sweep.ts:73-75; wrangler.jsonc:114 cron `0 * * * *`). Batch sizes 100 and 50, at most 10 batches per rule per run.

**Not purged (grows without bound):** reminders in done or dismissed (no rule), reminder_payments (cascade only), recurring_items archived (by design, 0016), recurring_skips, budget_history, budget_alert_marks (keyed per month, so it grows per user per month), monthly_reports (snapshot per user per month), email_sends, user_feedback (with email), agent_feedback (free text), user_push_tokens (pruned only on DeviceNotRegistered, notifications/push.ts:53), auth_identities, transaction_offsets (cascade only).
DB-07 covers the PII-bearing ones.

---

## 8. Backup and restore

- D1 Time Travel is the only backup: 30 days, Paid plan, restore overwrites the database in place (DEPLOY.md:160-166). The restore command prints the previous bookmark to undo.
- No scheduled export (`wrangler d1 export`) to off-platform storage exists in the repo (grep found none).
- R2 has no versioning and is not covered by Time Travel (DEPLOY.md:168).
- Restore hazards: (a) D1 rows can point at R2 keys deleted after the restore point (receipt_url, voice_url), and R2 objects written after the restore point become orphans (DB-11); (b) a restore reverts auth_sessions.revoked_at, so refresh tokens that were revoked become valid again (DB-11, security); (c) purge jobs and sessions are reverted too.
- Rollback policy: migrations are never rolled back (DEPLOY.md:158). Forward compatibility is required for the old Worker (see DB-13).

---

## 9. Other checks

### 9.1 PRAGMA foreign_keys
- No `PRAGMA` in api/src (grep). The sql-guard forbids PRAGMA for the model, and the tool text says so (agent/tools.ts:158).
- Repo evidence that cascades fire under the test D1: d1-repository.test.ts:55-63.
- D1 platform default: foreign key enforcement is on, and it is not configurable per connection. This is from memory of the D1 documentation, not verified in this session (no doc tool loaded). Marked UNKNOWN for production; the purge (transactions/purge.ts:23-24) relies on it.
- api/test/db.ts:15 comment says "even when foreign keys are not enforced". That suggests the test authors were not sure. Worth a one-line check on the remote DB.

### 9.2 Migration hazards
- 0014 and 0015 rebuild notifications with DROP TABLE and rename (0014:47-48, 0015:82-83). Safe: no table references notifications (checked all REFERENCES in 0001-0020).
- 0019 drops the kind-repair triggers and recreates them as refusing triggers (0019:11-28). An older Worker that inserts a credit with the default kind 'spend' would now be aborted by the BEFORE INSERT trigger. Rolling back code to a pre-0017 Worker breaks credit writes (DB-13).
- 0019:30-40 has a data repair (recurring_occurrence from local_date). Relies on local_date being set. Safe.

### 9.3 Test coverage
- api/test/: agent-sql-guard.test.ts, transactions-purge.test.ts, jobs-purge.test.ts, money-model.test.ts, credit-allocation.test.ts, scheduled-transactions.test.ts, d1-repository.test.ts (cascade), reminders-pay.test.ts, recurring.test.ts. No test for account deletion (none exists).

---

## 10. Findings

Status: CONFIRMED means the code or schema shape is in the cited place. SUSPECTED means the impact or the performance claim needs a run to prove.

| ID | Priority | Status | file:line | Why | Fix |
|---|---|---|---|---|---|
| DB-01 | Critical | CONFIRMED | api/src/features/auth/routes.ts:25; all DELETE routes listed in section 6; frontend/ (no delete-account UI) | No account deletion endpoint or UI. Play Store policy requires it for apps that create accounts. Cascade alone leaves R2 media, push tokens, Brevo contact, sockets. | Add DELETE /me: revoke sessions, delete R2 prefixes receipts/, voice_inputs/, avatars/ for the user, delete users row (cascade). Add UI entry and data-safety form. Test it. |
| DB-02 | Medium | CONFIRMED shape; race SUSPECTED | api/src/features/transactions/service.ts:643 (check) and :679-680 (write); repository.ts:293-330 (UPDATE with no offset check); offsets.ts:147-157 (create) | Amount, type or kind edits check link capacity in JS, then write without re-checking. A concurrent link can leave links above the amount. No DB trigger backs the invariant. | Move the capacity predicate into the UPDATE WHERE (same pattern as offsets.ts:147-157), or require expected_updated_at for money edits, or add a trigger on transaction_offsets insert and transactions update of amount, type, kind. |
| DB-03 | High | CONFIRMED sequence; impact SUSPECTED | api/src/features/transactions/service.ts:746-754 | Soft-delete commits before the skip is written. If addSkip fails (D1 transient errors are a known class, core/db-errors.ts:38-40), the recurring occurrence has no live row and no skip, so the poster re-posts a posting the user deleted (recurring/poster.ts:67-73 says this must never happen). | Put the soft-delete and skip insert in one db.batch, or add an AFTER UPDATE trigger on transactions (deleted_at set) that inserts into recurring_skips, so the database guarantees it. |
| DB-04 | Medium | CONFIRMED sequence; impact SUSPECTED | api/src/features/reminders/service.ts:311 (deletePayment) then :330 (repo.update) via releaseTransaction (service.ts:306-330) | Payment row is removed before the reminder's status is recomputed. A failure in between leaves a reminder marked done with no payment, or open with wrong totals. | Batch the payment delete and the reminder update, or recompute status from payments in one statement. |
| DB-05 | Low | CONFIRMED (absence) | transactions/service.ts:339-345 (only check); reminders/repository.ts:212; transaction_offsets (0017:120) | No DB constraint that category_id, recurring_item_id, brand_id, completed_txn_id, reminder_payments.txn_id, offset rows belong to the same user. Every current path checks, so no leak today. | Triggers (BEFORE INSERT and UPDATE) comparing user_id across the referenced rows. Composite FKs do not work for system categories (user_id NULL). |
| DB-06 | Medium | CONFIRMED design; risk SUSPECTED | api/src/features/agent/sql-guard.ts:285-287 and :341 (concatenated SQL); :209-271 (lexer); :27 and :345 (JS-only timeout) | The one user-authored SQL path. No injection found, but safety rests on a hand-written lexer, and D1 has no SQLite authorizer. The 3000 ms timeout does not stop the D1 query. | Keep. Add adversarial tests (quoting, comments, unicode, nested WITH). Consider a read-only database role if D1 ever offers one. Consider a lower row or join budget for expensive shapes. |
| DB-07 | Medium | CONFIRMED | 0001:203 (agent_feedback.comment), 0001:138-146 (user_feedback), 0014:14 (monthly_reports), jobs/purge.ts:25-35 (no rule), notifications/push.ts:53 (push token prune only) | Personal data kept without a retention rule: free-text feedback, reporter email, reminder history, push tokens that Expo never reports as unregistered. | Add retention rules to tableRules (jobs/purge.ts:25-35) and document them. Decide whether feedback text needs expiry. |
| DB-08 | Low | CONFIRMED (full scan); cost SUSPECTED | jobs/purge.ts:30 (auth_sessions), notifications purge rule, jobs/repository.ts:218-236 (manual_create), FK children in section 2 (notifications.action_transaction_id 0014:35, action_reminder_id 0015:75, reminders.completed_txn_id 0015:34) | Hourly purge does full scans on unindexed predicates. Hard-deleting a transaction scans notifications and reminders. Table growth is the risk: auth_sessions gets one row per token rotation. | Add indexes: auth_sessions(expires_at), auth_sessions(revoked_at) WHERE NOT NULL, notifications(deleted_at) WHERE NOT NULL, jobs(kind, updated_at), and the FK child indexes listed in section 2. |
| DB-09 | Low | SUSPECTED | api/src/features/transactions/repository.ts:133 vs partial index 0017:108 | Idempotency lookup by payment_hash does not repeat the partial index predicate, so SQLite probably scans the user's rows. Small per user. | Add `AND payment_hash LIKE 'job:%'` to the query, or a plain (user_id, payment_hash) index. Confirm with EXPLAIN QUERY PLAN on a local D1. |
| DB-10 | Low | CONFIRMED | 0001:84 (budgets.daily_budget), 0001:123, 0001:126 (user_settings budget_daily_*), 0003:15 and 0005:3 (ai_user_usage.captures), 0015:35 and 0018:9-10 (reminders.used_txn_ids), 0007:53-54 (comment: removal planned, never done) | Dead columns never dropped. No DROP COLUMN in any migration. Confuses schema readers and the agent schema context. | A migration with ALTER TABLE ... DROP COLUMN, after the Worker stops reading them. Check D1 supports it (SQLite >= 3.35). |
| DB-11 | Medium | CONFIRMED (docs); restore effects CONFIRMED by schema | DEPLOY.md:160-168; GO-LIVE.md:68 | Only backup is Time Travel (30 days). No scheduled export. Restore reverts D1 but not R2, and un-revokes sessions in auth_sessions. | Scheduled `wrangler d1 export` to off-platform storage. Runbook: restore D1, then reconcile R2 (list keys referenced by transactions and avatars). Consider a revocation log that survives restore. |
| DB-12 | Low | CONFIRMED (gap); harmless | api/migrations (no 0010, 0011); DEPLOY.md:96-105 (stale list) | Gap from reverted engine work. Wrangler tracks by filename, so the gap does not break anything. Remote state of 0010/0011 unknown. DEPLOY.md lists only five files. | Update DEPLOY.md section 5 to point at the migrations folder. Record in d1_migrations check whether 0010 or 0011 ever ran remotely (`wrangler d1 migrations list DB --remote`). |
| DB-13 | Low | SUSPECTED (rollback) | api/migrations/0019_drop_deploy_window_guards.sql:11-28; DEPLOY.md:158 | Rollback is code-only. Rolling back to a Worker that predates 0017 makes credit inserts with default kind 'spend' abort. | Document that rollback below the money-model Worker is unsupported, or keep a kind-repair path. |
| DB-14 | Low | CONFIRMED sequence | api/src/features/transactions/service.ts:773-781 | Restore is three sequential writes. A partial failure leaves a live row with a stale skip or overfull links. Each step repairs on retry. | Batch the restoreRow and removeSkip writes. |
| DB-15 | Low | CONFIRMED | 0018:14-21 (starts_on nullable), 0019:15 (insert trigger dropped), recurring/repository.ts:38-40 (writes it), recurring/poster.ts:85 (fallback) | starts_on is nullable with no default. The service always writes it, and the poster falls back to next_due_date, which hides a missing value. | Backfill and set NOT NULL in a table rebuild, or leave and remove the fallback. |
| DB-16 | Low | CONFIRMED | 0001:12-20 (no UNIQUE on users.email) and the categories name scheme (0004:1-4) | Custom category names are unique per user (DB index) and vs system names (app only). Users can have multiple accounts with the same email by design (auth_identities key). Noted, not a bug. | None. Document. |
| DB-17 | Low | CONFIRMED | 0017:26 vs 0017:112 | recurring_occurrence can be set without recurring_item_id; no CHECK pairs them. | CHECK ((recurring_item_id IS NULL) = (recurring_occurrence IS NULL)). Needs a table rebuild on SQLite. |
| DB-18 | Low | CONFIRMED | 0001:71-78, 0017:107-118, 0020:7 (about 17 indexes on transactions) | Write amplification on every transaction insert and update. | Review quarterly, drop unused indexes after EXPLAIN review. |
| DB-19 | Info | UNKNOWN | api/test/db.ts:15 | Whether foreign keys are enforced on the remote D1 (purge depends on it). Believed on by default. | One-off check on the remote DB before relying on cascades. |

Positive findings (no action): money INTEGER cents with CHECKs (section 1.4); all user tables cascade from users (section 1.3); compare-and-set for session rotation (auth/repository.ts:88-104); offset and reminder-pool capacity in one statement (offsets.ts:147-157; reminders/repository.ts:233-241); recurring occurrence unique (0017:112) and reminder payment unique per transaction (0018:45); agent SQL view coverage complete (sql-guard.ts:39-85); bound parameters everywhere else (section 4).

---

## 11. Unknowns
- Remote D1 state: whether 0010_engine and 0011_engine_usage were applied, which migrations are recorded in d1_migrations, and whether foreign key enforcement is active on the remote (DB-12, DB-19). Not checkable without `wrangler d1 ... --remote`, which this agent may not run.
- Query plans: every SUSPECTED index claim needs `EXPLAIN QUERY PLAN` on a local D1 (`wrangler d1 execute DB --local`), run by a human or a write-capable agent.
- Actual table sizes and growth: no production row counts available. Purge-scan cost (DB-08) and auth_sessions growth depend on refresh frequency.
- Whether the Play Store listing is live (affects DB-01 urgency). The user's notes say the APK is sideloaded; the store status is not in the repo.
- Whether a future account-deletion design already exists in a plan doc under docs/. Not searched beyond grep for "delete account" and "account delete" (no hits in docs/).
