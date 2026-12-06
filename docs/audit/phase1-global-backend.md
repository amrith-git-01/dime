# Backend global-readiness audit: C:\Dime\api

Date: 2026-12-06. Commit: 4394f948355cf4d43e1ab6e6fcf909361591a7a9 (main). Read-only. Migrations 0001 to 0020.

Method: Grep and Read across `api/src`, `api/migrations`, `api/wrangler.jsonc`, `api/scripts`, `api/evals`. No `graphify-out/` exists, and building it would write files, so the graph was not used. Every claim below is from source text unless marked GUESS or UNVERIFIED.

Legend: **[C]** confirmed in code or config. **[G]** guess or inference. **[U]** could not verify from the repo.

---

## 0. Executive summary

The backend is built for one currency and one zone, India/IST, though the storage model is generic.

- Money is stored as integer cents with no currency column. Everything (rows, budgets, reminders, recurring items, reports, the agent) is implicitly rupees.
- Foreign-currency captures are refused, not converted. Only INR is ever posted (`ingest/pipeline.ts:121`).
- Timezone is per user and stored, but it is nullable, lives only in `user_settings`, and falls back to IST in roughly 15 server paths. All digests, the Broke Report and the 08:00 send are scheduled on IST days.
- Formatting is split. The agent writes Indian grouping (`₹1,23,456`). Email and notifications write western grouping (`₹12,430`). Both hard-code the `₹` symbol.
- AI prompts say "Indian users (currency INR, ₹)". Date parsing is day-first. Amount parsing rejects grouped numbers.
- Nothing in `api/src` handles consent, terms, privacy, country, phone numbers, GST, bank SMS parsing, FX, or account deletion. UPI pay links exist and are opt-in per user.
- Infra location is APAC-leaning (D1 location hint), and DeepSeek (agent and parsing) is in the request path for user financial data.

---

## 1. Currency

### 1.1 Storage: no currency on money rows [C]
- `migrations/0001_init.sql:15` `currency    TEXT NOT NULL DEFAULT 'INR',` is the only `currency` column in any migration (table `users`, lines 12-20).
- `transactions` (0001:49-70), `budgets` (0001:80-87), `category_budgets` (0001:89-97), `recurring_items` (`amount` at 0006:11), `reminders` (`amount` at 0015:22), `budget_history.amount_cents` (0017:138), `reminder_payments.amount_cents` (0018:46): all integers, none with a currency.
- Consequence [C]: every SUM and every budget comparison adds rows of any origin as if they were one currency. Safe only because of 1.3.

### 1.2 Profile currency: stored, free text, never used [C]
- `src/features/user-profile/schemas.ts:14` `currency: z.string().min(1).max(10).default('INR'),` (no ISO 4217 check).
- `src/features/user-profile/repository.ts:25` upserts it; `user-profile/service.ts:20` echoes it in `GET /me`.
- Grep for `currency` across `src`: the only readers are the profile feature, the ingest/parse path and the agent prompt text. No report, budget, agent query or email reads `users.currency`.
- The agent's views do not expose `users` (`sql-guard.ts:79-85`).

### 1.3 Foreign currency is refused, not converted [C]
- `src/features/ai/parse-output.ts:93` `if (typeof raw !== 'string' || raw.trim() === '') return 'INR';` (missing code defaults to INR).
- `src/features/ai/parse-output.ts:89` `CURRENCY_ALIASES` maps `₹`, `RS`, `RUPEE(S)` to INR, and `$`, `€`, `£`, `¥` to USD, EUR, GBP, JPY.
- `src/features/ingest/pipeline.ts:121` `if (parsed.currency !== 'INR') return needsRupees(ctx, settings, input);`.
- `pipeline.ts:103-116` `needsRupees` creates a notification titled "This amount is not in rupees" (line 109) and sets the job to review. `ingest/routes.ts:166-167` returns `status: needs_review` with the currency.
- `src/features/ai/prompts.ts:41-44` tells the model "NEVER convert".
- No FX code exists. Grep for `exchange rate|fx|convert` in `src` finds only comments.

### 1.4 Cents assumption: two decimals, hard-coded [C]
- `src/core/decimal.ts:91-94` `toCents`: `Math.round(n * 100)`.
- `decimal.ts:75-88` `quantizeMoney`: keeps exactly two decimals, half-even rounding.
- `decimal.ts:97-102` `formatCents`: `${whole}.${frac}` with frac from `% 100`.
- `transactions/schemas.ts:128-137` `amountInput`: `decimalInput({ positive: true, maxDecimalPlaces: 2 })`, so a 3-decimal value is refused.
- `agent/sql-guard.ts:80-84`: views divide by `100.0` (for example `monthly_budget / 100.0`).
- Consequence [C]: JPY (0 decimals) and KWD/BHD (3 decimals) cannot be stored or displayed correctly. A KWD 1.234 amount is refused (at 3 decimals).

### 1.5 Maximum amount: Indian notation [C]
- `transactions/schemas.ts:121-122` `MAX_AMOUNT_CENTS = 1_000_000_000` with the comment "Rs 1,00,00,000.00". The cap is 10 million rupees (1 crore). In USD terms this is a different limit.

### 1.6 Agent and prompts [C]
- `agent/dates.ts:86` `Today: ... Timezone: ${tz}. Currency: INR.` (the NOW block is in every agent prompt).
- `agent/prompts.ts:13` "a personal finance assistant inside a budgeting app for Indian users (currency INR, ₹)".
- `agent/prompts.ts:26` "Write money with ₹ and Indian digit grouping".
- `agent/schema-context.ts:27`, `:47`, `:50`, `:54` describe columns as "rupees".
- `agent/tools.ts:158` tool description: "Amounts are rupees."
- `agent/verify.ts:25` `TOKEN_RE`: `(₹|\brs\.?|\binr\b)?` plus `lakhs?|lacs?|crores?|cr` (lines 25-27). A `$` figure is not recognised by the numeric verifier.

### 1.7 Summing across currencies [C]
- No currency filter exists anywhere; sums are unconditional (`transactions/ledger.ts:77-107` `ledgerSelect`). Safe only while the single-currency rule holds.

### 1.8 Reports, insights, emails [C]
- Reports return numbers and `formatCents` strings (`reports/snapshot.ts`); no currency symbol. Money display is therefore the client's job (the report text contains no `₹`).
- Email (`email/html.ts:32-43`) and notifications (`notifications/emitter.ts:16-23`) add `₹` literally.

---

## 2. Formatting

| Where | Symbol | Grouping | Evidence |
|---|---|---|---|
| Agent answers and prompt | `₹` hard-coded | Indian (`₹1,23,456`) | `agent/money.ts:4-7` `groupIndian`, `:14` `₹`; `agent/prompts.ts:26` |
| Email digests and Broke Report | `₹` hard-coded | Western (`₹12,430`) | `email/html.ts:32` `groupThousands`, `:40` and `:42` `₹`, comment at `:34` "western grouping" |
| Notifications and push body | `₹` hard-coded | Western | `notifications/emitter.ts:16-23` |
| Ingest "not rupees" notice | "rupees" text | n/a | `pipeline.ts:109-110` |
| UPI pay page | "Pay ${amount}" | n/a | `reminders/pay.ts:137` |
| CSV or PDF export | none | none | Grep for `csv|pdf|export` in `src`: none. |
| `toLocaleString`, `Intl.NumberFormat` | none | none | Grep: none. The only `Intl` use is a `DateTimeFormat` in `core/timezone.ts:14` (`en-US`, for calendar parts only). |

Findings:
- [C] Two grouping systems disagree: the same amount reads `₹1,23,456` in the agent and `₹123,456` in an email.
- [C] Both hide a `₹` that a non-India user would not expect.
- [C] No locale or language is ever read (grep for `Accept-Language|locale|language` finds nothing).

---

## 3. Timezone

### 3.1 Stored timezone: exists, nullable, one table [C]
- `migrations/0015_reminders.sql:60` `ALTER TABLE user_settings ADD COLUMN timezone TEXT;`. Nullable, no default. Comment at `0015:12` "NULL until it has".
- Not on `users` (`0001:12-20`). Not on `budgets`, `categories` or `notifications`.
- Written by the app via `user-settings/schemas.ts:59-60` `timezone: timezoneInput.nullish()` (any name `Intl` accepts, max 80 chars, `reminders/schemas.ts:33-44`).
- `user-settings/service.ts:20-31` `resolveUserTimezone`: stored zone, then the request or job hint, then **IST** (`service.ts:30`).

### 3.2 Hard-coded IST and the 330 minute offset [C]
Every place below uses IST or a fixed `+330 minutes` when no stored zone exists, or when a row has no backfilled `local_date`:

- `core/timezone.ts:196` `export const IST = 'Asia/Kolkata';`
- `migrations/0017_money_model.sql:75` comment "(IST, what every report assumed)"; `:89` `printf('%+d minutes', COALESCE(f.minutes, 330))`. Users on DST zones are excluded at `:93` and backfilled later by cron (`transactions/backfill.ts`).
- `migrations/0017:80` lists `('Asia/Kolkata', 330)` and about 30 other fixed-offset zones (table `tz_fixed_offsets`, dropped at `:97`).
- `transactions/scheduled.ts:7-8` `IST_OFFSET_SQL = "'+330 minutes'"`.
- `transactions/repository.ts:114` `COALESCE(local_date, date(transaction_at, '+330 minutes'))` (hard-coded SQL).
- `transactions/ledger.ts:79` default `fallbackOffset = IST_OFFSET_SQL`; `ledger.ts:128-129` `startOfLocalDay(IST, ...)` in `datesCondition`.
- `transactions/service.ts:141` and `:369` place un-backfilled rows in IST.
- `transactions/maturing.ts:114` `tzOf.get(row.user_id) ?? IST`.
- `notifications/budget-alerts.ts:81-90` `userTimezone` falls back to IST (`:90`).
- `reports/service.ts:25` and `:31` `tz: string = IST` defaults.
- `reports/fanout.ts:5`, `:27-31` "IST days of the month", `:61` logs `istDay`.
- `email/periods.ts:73-75`, `:82-84`, `:115-119` weekly and monthly periods are computed from `localDate(IST, nowMs)`.
- `email/digest-payload.ts:47` `todayKey(IST, ...)` and `:86` IST fallback for an un-backfilled row.
- `email/digest.ts:41`, `:72` "IST day".
- `index.ts:15` comment "Cron `30 2 * * *` (08:00 IST)". `wrangler.jsonc:114` `"crons": ["*/5 * * * *", "30 2 * * *", "0 * * * *"]`.

### 3.3 Cron schedules [C]
- `*/5 * * * *`: ingest recovery sweep, recurring poster, reminders, `backfillLocalDates`, `backfillPayeeKeys` (`index.ts:34-46`). Timezone-agnostic per row.
- `30 2 * * *`: email digest and Broke Report fan-out. It is 02:30 UTC, which is 08:00 IST. Every user gets the digest at the same instant. Weekly is Mon to Wed and monthly is days 1 to 3, all in IST (`email/digest.ts:72`).
- `0 * * * *`: `matureScheduled` (`index.ts:52-53`), per-user zone via `maturing.ts`.
- Consequence [C]: a user in New York receives the 08:00 IST digest at 21:30 the previous evening (Eastern time). The "Monday" in the weekly digest is an IST Monday.

### 3.4 "Today", months, weeks, budget periods, recurring, reminders [C]
- "Today": `user-settings/service.ts:37-38` `userToday` uses `resolveUserTimezone`. Used by transactions, budgets, reminders, insights, brands, the agent's entity lookup (`agent/entities.ts:43`), and `agent/queries.ts:32`.
- Months: `currentMonthKey` (`user-settings/service.ts:42-43`), used by budgets (`budgets/service.ts:32`, `:57`) and categories.
- Week start: the weekly digest is Monday to Sunday (`email/periods.ts`, "previous complete Mon-Sun week"). Weekend is hard-coded as indices 5 and 6, which is Saturday and Sunday (`reports/snapshot.ts:318`). Gulf users (Friday and Saturday weekends) would get the wrong weekend share. [G] for the impact, [C] for the code.
- Recurring postings: `recurring/schedule.ts:38` "UTC instant (ms) at which a due date is posted: 06:00 local" (per item `timezone`, `migrations/0006:16`).
- Reminders: `reminders/schedule.ts:15` `DEFAULT_REMIND_TIME = '09:00'`; `user-settings/snapshot.ts:73` `'20:00'` for the daily expense reminder, `:85` quiet end `'08:00'`. Local times, interpreted in the reminder's own `timezone` column (`0015:31`).
- Budget alerts: stored zone, else request hint, else IST (`budget-alerts.ts:81-90`).

### 3.5 Agent and request timezone is inconsistent with storage [C]
- `agent/service.ts:152` `const tz = resolveTimezone(body.timezone);` The agent's zone comes from the **request body**, not the stored zone.
- `agent/dates.ts:27` `DEFAULT_TIMEZONE = 'UTC'`, `:30-32` blank means UTC.
- `agent/routes.ts:70-72` uses the stored zone only for the daily question and token limits.
- Consequence [C]: if the app omits `timezone`, the agent's "today" and "this month" are UTC, while the ledger rows are filed in the user's stored zone or IST. A question about "today" can disagree with the transaction list.

### 3.6 Naive datetimes are UTC [C]
- `transactions/schemas.ts:43-47` doc comment: "A value without an offset is taken as UTC". `:70` `let offsetMinutes = 0;`.
- `ai/parse-output.ts:145` `parseModelDate` calls it first. A model returning `2026-06-12T10:00:00` (no offset) is stored as 10:00 UTC, which is 15:30 IST.
- The prompt asks for `YYYY-MM-DD` (`ai/prompts.ts:15`), and printed dates are stored at local noon (`ingest/pipeline.ts:131`). The risk is limited to timestamps.

### 3.7 SQL date('now') and local dates [C]
- `migrations/*.sql` uses `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` for `created_at` and `updated_at` defaults (UTC). Acceptable as storage, not as "today".
- `agent/sql-guard.ts:75-78` and `:341`: the agent view uses a fixed offset for the whole turn (`utcOffsetMinutes(tz, started)`, `service.ts:158`), so a DST change inside a turn is ignored. Minor.
- The agent's `local_at` is `datetime(transaction_at, ?2)` with a fixed-minute modifier (`sql-guard.ts:80`). SQLite has no zone names, so DST is not handled. [C]
- `neuron-cap.ts:15-16` comments that per-user limits reset on the user's day. The account-wide AI cap is UTC (`neuron-cap.ts:8`, Cloudflare's day). Correct.

### 3.8 Evals [C]
- `api/evals/generate.ts:23` `TZ_OFFSET = '+05:30'` and fixture comments "(Asia/Kolkata)". Test fixtures only, not runtime.

---

## 4. Region-specific features

### 4.1 UPI [C]
- `reminders/schemas.ts:14-15` `UPI_ID_RE = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/`.
- `reminders/pay.ts:73` `upiLink(p)` builds `upi://pay`; `:91` Android `intent://` form; `:140` button "Open your UPI app"; `:128` notice "This link was not created by Dime. Check the UPI ID before paying."
- `app.ts:56` mounts the public pay page (not under `/api/v1`, no auth).
- `user-settings/schemas.ts:57-58` `upi_id` is a user setting, `''` clears it. `user-settings/snapshot.ts:55` "for 'pay me' links".
- [C] The UPI field is accepted for every user regardless of country. It is opt-in: no link exists until a user sets `upi_id`. [G] The app UI may show it to everyone.
- The reminder `direction` enum is `pay` or `receive` (`reminders/schemas.ts:8`). Not region-specific.

### 4.2 Banks, SMS, bank parsing [C] / [U]
- Grep for `HDFC|ICICI|SBI|Axis|Kotak|NEFT|IMPS|RTGS|debited|credited|A/c|Aadhaar|PAN` in `src`: no bank code. The only hits are the UPI feature above and the AI prompt rule "'debited' = debit" (`ai/prompts.ts:51`).
- `detected_via` includes `'sms'` (`migrations/0001_init.sql:55`, `agent/schema-context.ts:37`). No server-side SMS parser exists. `transactions/routes.ts:26` comment says "R3 adds ... sms upload endpoints", which is stale. [U] whether SMS parsing happens on the device.

### 4.3 Indian merchants, brands and payee normalisation [C]
- Brand catalogue: `scripts/brands/build.ts:373` `if (base) base.country = 'IN';`, `:375`, `:407` and `:437` default `country: 'IN'`, `:494` drops non-IN brands with no outlets. `scripts/brands/manual.json:12` "countrydelight.in".
- Generated seed `scripts/brands/out/brands.sql`: about 1,353 rows with `country = 'IN'` and about 818 with NULL. Grep finds no other country code.
- `migrations/0008_brands.sql:11` `country TEXT, -- 'IN' for India-only brands, NULL for global ones`.
- `brands/service.ts` never reads `country`. The search has no user-country filter, so Indian brands rank with global ones by popularity.
- `migrations/0008_brands.sql:20` alias example "'swiggy icici'" (a bank-suffix payee).
- [U] `dedupe.ts normalizeCounterparty` (the payee normaliser) was not read. The brand alias comment suggests bank suffixes are stripped.
- Category set (`migrations/0001_init.sql:37-47`) is generic. Migration 0007 adds "Internet & phone" (`0007_recurring_categories.sql:14`). No GST or tax category.
- The agent's schema context uses "SWIGGY" as its example (`agent/schema-context.ts:17`).

### 4.4 GST, tax, phone numbers [C]
- GST: no code. Grep for `\bGST\b|\btax\b|\bVAT\b` finds only the OCR prompt (`ai/prompts.ts:156` "Include line items, subtotals, tax, and grand total lines if present") and the agent's "No investment, tax or legal advice" (`agent/prompts.ts:33`).
- Phone numbers: none stored. Grep for `phone|mobile|+91` in `src`: none.

### 4.5 Where Indian-only features appear to all users [C]
- Agent system prompt and NOW block (for every user): `agent/prompts.ts:13`, `agent/dates.ts:86`.
- Email and notification copy: `email/html.ts:178` "rupees that usually disappear between GPay and 'I'll log it later.'" (copy for every user).
- Ingest notice "Dime tracks rupees only" (`pipeline.ts:110`), shown to every user with a foreign capture.

---

## 5. AI

### 5.1 Parse prompts [C]
- `ai/prompts.ts:7-19` `SCHEMA` includes `"currency":"INR"|<ISO 4217 code>`.
- `ai/prompts.ts:21-23` `DATE_RULES`: accepts `DD/MM/YYYY`, `DD-MM-YYYY`, `DD Mon YYYY`, `YYYY/MM/DD`, and `YYYY-MM-DD` output. No rule for resolving an ambiguous slash date. "If ambiguous or unreadable → null" applies only to unreadable dates.
- `ai/prompts.ts:42-44` `CURRENCY_RULES`: "₹, Rs and rupees are INR; $ is USD; € is EUR ... Use INR when no currency is shown".
- `ai/prompts.ts:51` "CRITICAL: 'debited' = debit" (English banking words).

### 5.2 Date parsing: day-first [C]
- `ai/parse-output.ts:137` `DMY = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/`; `:148-150` maps group 1 to day. A US-format `06/12/2026` is read as 6 December, with no way to tell.
- `ai/parse-output.ts:138` `YMD_SLASH` is year first. ISO is tried first (`:145`).
- `ai/parse-output.ts:159-164` `dateOnlyOf` accepts the same forms.

### 5.3 Amount parsing: no grouping [C]
- `ai/parse-output.ts:68` `amount: decimalInput({ positive: true })`. The regex `core/decimal.ts:19` `/^([+-]?)(\d*)(?:\.(\d*))?$/` has no comma, so a model string `1,00,000` or `1,000,000` fails validation. The model is asked for a `number` (`ai/prompts.ts:10`), so this matters only when it returns a string.
- Consequence [G]: a model reply with grouping may fail the parse job. Not tested here.
- Agent answers: `agent/verify.ts:25` accepts comma groupings of 2 or 3 digits (`\d{1,3}(?:,\d{2,3})+`), so both styles are tolerated when checking figures. `verify.ts:38`, `:63` strip commas.

### 5.4 Voice (Whisper) [C]
- `ai/workers-ai.ts:121-128`: `run(client, ..., client.config.whisperModel, { audio: base64 })`. No `language` parameter, so the model auto-detects. Forced language is not set.
- `ai/workers-ai.ts:131` empty transcript is a permanent error. A non-English voice note is transcribed in its own language, and the English parse prompt is then applied to it. [G] for the quality.
- Model: `WORKERS_AI_WHISPER_MODEL = @cf/openai/whisper-large-v3-turbo` (`wrangler.jsonc`, `core/env.ts:66`).

### 5.5 Receipt OCR [C]
- `ai/workers-ai.ts:83-89` Llama 4 Scout "receipt image to plain OCR text". No language or region hint. Currency and date conventions are left to the parse prompt (5.1).

### 5.6 Agent prompts [C]
- `agent/prompts.ts:13-33`: Indian persona, INR, ₹ and Indian grouping, "Answer in plain language" (no language instruction; replies follow the user's question language, [G]).
- `agent/prompts.ts:17` "the 'Server-resolved' block lists payees and categories already matched".
- `agent/prepass.ts:38` stop-words include "rupees rupee rs inr" (Indian-only words, harmless).
- `agent/range.ts`: time hints ("last week", month names) are parsed in English (not read in full; [U] other languages are not supported).

---

## 6. Language

- [C] No `locale`, `language` or `lang` column in any migration, or in `user-settings`, `user-profile` or `users`.
- [C] No `Accept-Language` read (grep: no hits in `src`).
- [C] All server-generated text is English: errors (`core/errors.ts`, for example `Timezone is required`, `Invalid timezone: '...'`), notifications (`pipeline.ts:109`), emails (`email/html.ts`, `<html lang="en">` at `:47`), pay page (`reminders/pay.ts:131` `lang="en"`), unsubscribe page (`email/html.ts:380`).
- [C] Email digest, Broke Report and "Dime is a ledger..." copy are English.
- [U] Whether the app translates client-side strings: not in scope.

---

## 7. Data residency and legal

### 7.1 Infrastructure locations [C]
- D1: `wrangler.jsonc:92` comment "Created with `npx wrangler d1 create dime-db --location apac`". `:94-96` `d1_databases`. `DEPLOY.md:31-32` "users are in India, so ask for the Asia-Pacific location". `wrangler.jsonc:11` comment "users are in India".
- [U] A D1 location hint is a hint, not a guarantee. Actual placement cannot be confirmed from the repo.
- R2: `wrangler.jsonc:100` `r2_buckets: [{ binding: "MEDIA", bucket_name: "dime-media" }]`. No `jurisdiction` or `location`, so the default (Cloudflare auto) applies. [C] for config; [U] for actual placement.
- Durable Object `UserHub` (`wrangler.jsonc`, `durable_objects` block): no location set.
- Workers placement: `"placement": { "mode": "smart" }` (`wrangler.jsonc:13`).

### 7.2 Third-party processors that see user data [C]
- DeepSeek (parse and agent): `wrangler.jsonc:25` `AI_BASE_URL = https://api.deepseek.com/chat/completions`; `:38` `AGENT_BASE_URL = https://api.deepseek.com`. Also `core/env.ts:60`, `:77`.
- The agent sends user financial data to DeepSeek: `run_sql` results (up to 50 rows shown, `agent/tools.ts:158`) become model context. Parse sends OCR text and voice transcripts (`ai/prompts.ts`, `ai/deepseek.ts`).
- [G] DeepSeek is a China-based provider. This is general knowledge, not in the repo. [U] its hosting region and contract terms.
- Cloudflare Workers AI: voice and receipt images (`ai/workers-ai.ts`).
- Brevo: email addresses, digest content, and per-user unsubscribe tokens (`email/brevo.ts:64-67`, `email/service.ts:102-177`).
- Google sign-in: `wrangler.jsonc:19` `GOOGLE_WEB_CLIENT_ID`.
- FavQs: quote API for email (`email/quotes.ts:9` `FAVQS_URL`). Optional, falls back to a fixed pool.
- Expo: push delivery (`notifications/push.ts`).
- AI Gateway: optional, `AI_GATEWAY_ID` (`core/env.ts:72`).

### 7.3 Consent, terms, privacy, country [C]
- Grep for `consent|Consent|terms|privacy|gdpr|DPDP` across `src` and `migrations`: no hits (except the unrelated `'Terms'` in agent prompts, none found).
- No `country` on users, settings or brands (the brands column is not read by any service, 4.3).
- No consent records. No terms acceptance. No privacy-policy version.
- Account deletion: no route deletes a user (grep `DELETE FROM users`, `deleteUser`, `deleteAccount`: none). `transactions/purge.ts` and `jobs/purge.ts` are retention jobs for rows and uploads, not user accounts.
- Data export (GDPR Art. 20 or DPDP): none (no CSV or PDF path).
- Users table holds `email` and `username` and `avatar_url` (`migrations/0001_init.sql:12-20`). `avatar_url` is restricted to `api.dicebear.com` (`wrangler.jsonc` `AVATAR_URL_ALLOWED_HOSTS`).
- Sender identity: `wrangler.jsonc` `EMAIL_FROM = Dime <dime.app.mail@gmail.com>`. Personal Gmail as the sender domain. [C].

### 7.4 Retention [C]
- `transactions/purge.ts`, `jobs/purge.ts`: an hourly sweep for jobs whose upload has no row (`jobs/purge.ts:82`). Retention periods are in those files; not reviewed in full.

---

## 8. Patterns to follow when making the backend global

Not requested as a fix plan; listed because they will matter for any change.

- Money: a currency column on `users` (or a per-row `currency` on money tables), currency minor-unit table (JPY 0, KWD 3), and `toCents`/`formatCents` taking the minor-unit count instead of `* 100`.
- Time: make `user_settings.timezone` NOT NULL with a default chosen at sign-in (device zone); remove the IST fallbacks; schedule digests per user zone instead of 08:00 IST for everyone.
- Formatting: one formatter that takes locale and currency; the agent's Indian grouping should be a locale choice, not a prompt constant.
- Agent: take the zone from the stored setting, not from the request body (3.5).
- Parse: locale-aware date order (DD/MM vs MM/DD) and amount grouping, instead of day-first and no grouping.
- Legal: consent and terms records, country on user, deletion and export routes, and a documented DeepSeek transfer basis.

---

## 9. Users and profile schema and settings endpoints

| Field | Where | Stored as | Validation | Used by server |
|---|---|---|---|---|
| currency | users (0001:15) | TEXT, default INR | `profileUpdateBodySchema` 1-10 chars, default INR (user-profile/schemas.ts:14) | No (1.2) |
| timezone | user_settings (0015:60) | TEXT, nullable | `timezoneInput` any Intl name, max 80 (reminders/schemas.ts:33-44) | Yes, IST fallback (3.1) |
| country | none | none | none | No |
| locale or language | none | none | none | No |
| upi_id | user_settings (0015:12, settings) | TEXT | `UPI_ID_RE` (reminders/schemas.ts:15) | Yes (pay links) |
| amount (all money) | integer cents | n/a | `amountInput`, 2 decimals, max 10,000,000 | Yes, INR only |

Endpoints:
- `PUT /profile`: `user-profile/routes.ts:29`, body `profileUpdateBodySchema`. Sets username, currency (free string), avatar URL.
- `GET /me`: returns currency (`user-profile/service.ts:20`).
- `PATCH /settings`: `user-settings/routes.ts:22`, body `settingsPatchSchema` (`user-settings/schemas.ts:24` is `z.strictObject`, so unknown keys are rejected). Includes `timezone` (`:60`), `upi_id` (`:58`), `reminder_time` and quiet hours (`:51-55`), `daily_expense_reminder_time` (`:38-41`, `HH:MM` 24-hour).
- Settings `timezone` triggers a re-plan of reminders (`user-settings/service.ts:71`, `affectsReminders`).

---

## 10. Confirmed vs guessed (summary)

Confirmed [C]: everything under sections 1 to 7 cited with a line number.

Guesses [G]:
- Impact of a day-first date misread on US-format receipts (5.2): plausible, not tested.
- Effect of grouped amounts from the model (5.3): plausible, not tested.
- DeepSeek data location and contract terms (7.2): general knowledge, not in repo.
- Gulf weekend misreport (3.4): code-confirmed, real impact depends on user base.
- Replies in non-English question language (5.6): unverified.

Unverified [U]:
- Actual D1 and R2 placement (7.1).
- Whether SMS parsing happens on device (4.2).
- Whether the brand seed `scripts/brands/out/brands.sql` is applied to D1 (the migration 0008 has no `INSERT`; the seed path is unknown).
- Payee normaliser bank-suffix handling (`dedupe.ts`, not read).
- Frontend display of UPI and currency (out of scope).
- Retention periods in `transactions/purge.ts` and `jobs/purge.ts` (not read).

---

## 11. Files read

- api/wrangler.jsonc (full)
- api/migrations/0001_init.sql (1-140), 0017_money_model.sql (1-100), plus Grep across all migrations
- api/src/core/timezone.ts (full), core/decimal.ts (full)
- api/src/features/user-settings/{schemas,service}.ts (full)
- api/src/features/user-profile/{schemas,service}.ts (full)
- api/src/features/reminders/schemas.ts (1-60)
- api/src/features/transactions/{ledger.ts (36-135), schemas.ts (40-70, 120-160)}
- api/src/features/agent/{dates.ts (full), money.ts (full), prompts.ts (10-34), sql-guard.ts (72-85), service.ts (146-162), routes.ts (66-80)}
- api/src/features/ai/{prompts.ts (1-135), parse-output.ts (96-170), workers-ai.ts (112-137), neuron-cap.ts (1-40)}
- api/src/features/ingest/pipeline.ts (96-135)
- api/src/features/notifications/emitter.ts (12-24)
- api/src/features/email/html.ts (30-52)
- api/src/features/reports/service.ts (22-36)
- api/src/index.ts (30-58)
- Greps: currency, timezone, IST/330/Kolkata, UPI, GST, SMS, country, consent, locale, Whisper, date order, FX/export, brands, deletion.

Not read in full: `dedupe.ts`, `email/digest-payload.ts`, `email/periods.ts`, `budgets/*`, `reports/snapshot.ts` (beyond 318), `recurring/*`, `reminders/service.ts` and `plan.ts`, `brands/service.ts`, `transactions/purge.ts`, `jobs/purge.ts`, `email/brevo.ts`, `notifications/push.ts`, `scripts/brands/build.ts` (beyond lines 370-520). Confirmations for these come from grep only.
