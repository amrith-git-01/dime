# Dime: Production Readiness Audit

Goal: publish Dime on Google Play as a reliable, secure, production-grade personal finance app.

| | |
|---|---|
| Started | 2026-12-05 |
| Baseline | `main` at `4394f94` (clean) |
| Current phase | **Phase 1 (codebase discovery) complete.** Phase 2 is organised as three workstreams (§10): WS1 global on Android with full compliance, WS2 Play Store publishing, WS3 review and redesign of every flow. Not started. |
| Launch scope | **Global from day one** (owner decision, 2026-12-06). Globalisation (§11) is a launch blocker, not post-launch work. |
| Code changes made | None. This file and the Phase 1 reports in `docs/audit/` are the only additions. |

Detailed Phase 1 evidence, with file:line references for every finding:
- `docs/audit/phase1-backend-core.md`: middleware, auth, the full route table (auth and rate limit per route), infra, secrets, deploy
- `docs/audit/phase1-backend-features.md`: transactions, budgets, categories, recurring, reminders, reports, notifications, email and the rest
- `docs/audit/phase1-database.md`: the reconstructed schema, indexes against queries, integrity, purge, backup
- `docs/audit/phase1-ai.md`: receipt and voice ingest, the SQL agent, the SQL guard, cost controls
- `docs/audit/phase1-frontend-arch.md`: boot, state, API client, outbox, realtime, Android config
- `docs/audit/phase1-frontend-flows.md`: screen inventory, user-journey walkthrough, UX findings
- `docs/audit/phase1-global-backend.md` and `docs/audit/phase1-global-frontend.md`: India assumptions (currency, formatting, timezone, region features, language, residency) for module 24, Globalisation (§11, added 2026-12-06)

Finding IDs in this file (TX-1, DB-01, AI-04, A-01, F-04, GL-01 and so on) match those reports.

How to read the labels:
- **Confirmed**: the code path was read at the cited line.
- **Suspected**: needs a runtime, device or dashboard check before it counts as a bug.
- Hypothetical risks are not reported as vulnerabilities.

---

## 1. Architecture overview

### 1.1 System

```
Android app (Expo SDK 54 / RN 0.81 / React 19, Hermes, New Arch, React Compiler)
  │  HTTPS + Bearer (HS256 access JWT, 1 h; rotating refresh token, 60 d)
  │  WebSocket /api/v1/realtime (Bearer in header)
  │  Self-hosted signed OTA (expo-updates protocol, served by the Worker)
  ▼
Cloudflare Worker "dime-api" (Hono, TypeScript), single environment = production
  ├─ D1 (SQLite, APAC)        all data, money as INTEGER cents, 20 migrations
  ├─ R2 "dime-media"          avatars (public), receipts and voice (HMAC-signed links), OTA bundles
  ├─ Workers AI               Whisper (voice) and Llama 4 Scout (receipt OCR); global daily neuron cap
  ├─ Durable Object UserHub   one per user; fans out live changes over WebSockets (hibernation API)
  ├─ Queues                   dime-ingest (+DLQ), dime-email (+DLQ)
  ├─ Cron                     */5 sweep, recurring, reminders, backfills; hourly maturing and purge; 08:00 IST digests
  ├─ Rate limits              WRITE 60/min, AI 10/min (per user, or per IP when unauthenticated)
  └─ Static assets            email images
External: Google Sign-In (ID token → own session), DeepSeek (parsing and agent), Brevo (email), Expo Push.
```

### 1.2 Backend (`api/`)
- **Entry** (`api/src/index.ts`): `fetch` serves the Hono app, `queue` dispatches by queue name, `scheduled` dispatches by cron string.
- **Middleware order** (`api/src/app.ts:35-45`): requestId, then noStore, etag, the 64 KB JSON body limit, CORS, then onError and notFound.
- **Routing**: one router per feature under `/api/v1` (`app.ts:54-85`). `/media`, `/pay` and the email routes are outside the auth surface.
- **Feature folders**: `api/src/features/<name>/{routes,schemas,service,repository}.ts`. Zod validates every boundary. SQL is hand-written, with bound parameters everywhere. The one exception is the agent's guarded SQL.
- **Auth**:
  - Google ID token verified (RS256, issuer, audience, `email_verified`).
  - HS256 access token with alg pinning.
  - Refresh token stored as a SHA-256 hash and rotated by compare-and-set. Reuse outside a 30 s grace window revokes the token family.
  - `requireAuth` is stateless.
- **Async**:
  - Receipt and voice uploads go to R2, then a job row, then the ingest queue. The consumer runs OCR and transcription, then the DeepSeek parse, then `createTransaction`.
  - A 5-minute sweep re-sends stuck jobs, and a DLQ marks jobs failed.
  - Email digests fan out to the email queue.
- **Money model** (`transactions/ledger.ts`): one definition of "spent". It covers offsets and paybacks, reminder credit pools, scheduled (future-dated) rows that mature hourly, and `budget_history` so past months keep their caps.
- **Tests**: Vitest on the real local D1, about 70 test files.

### 1.3 Database (D1)
- 27 tables. Every user-owned table has `user_id → users(id) ON DELETE CASCADE`.
- Every money column is INTEGER cents with a `CHECK`.
- Partial unique indexes enforce idempotent identities: `job:<id>` captures, recurring occurrences, one reminder payment per transaction, offset pairs, email sends per period, and idempotency keys.
- Triggers keep `kind` consistent with `type`.
- Hourly purge: soft-deleted transactions after 30 days (R2 media first), jobs, sessions, usage counters and deleted notifications.
- Backup: D1 Time Travel only (30 days). R2 has no versioning.

### 1.4 Frontend (`frontend/`)
- **Styling**: `createThemedStyles` and theme constants. NativeWind is **not** used, despite the stack description.
- **State**:
  - Server state uses TanStack Query (24 h stale time, persisted to MMKV, user-scoped keys, cache buster per app and OTA version).
  - UI and session state use Zustand.
- **API client** (`src/lib/api/dimeApi.ts`): axios with a 45 s timeout, Bearer header, an ETag cache, and one forced refresh and retry on 401.
- **Auth storage**: AES-encrypted MMKV, with the key in SecureStore. Refresh is single-flight.
- **Offline outbox** (`src/lib/outbox`): creates, edits, deletes and captures are queued with idempotency keys and replayed FIFO when the app comes back online or to the foreground.
- **Realtime**: the WebSocket client has ping/pong and backoff with jitter, and applies server changes to the cache.
- **Navigation**: Root (Bootstrapping, Auth, ProfileSetup, Main). Main has tabs (Home, Transactions, Budgets, Insights) plus stack screens. The Dime AI chat is an overlay.
- **Android extras**: home-screen widgets with a capture card (`dimecard://`), deep links (`dime://`, strict whitelist, prefill only), local daily reminder, Expo push.
- **Release**: local `scripts/build-apk.mjs` (APK, arm64), self-hosted OTA signed offline (`docs/RELEASE.md`). EAS config exists but is not the main path.

---

## 2. Inventory of modules, features and flows

### 2.1 Backend modules
| Module | Endpoints (summary) | Key tables |
|---|---|---|
| core | middleware, auth guard, rate limit, errors, env, logging | n/a |
| auth | POST `/auth/google`, `/refresh`, `/sign-out` | users, auth_identities, auth_sessions |
| user-profile / settings / onboarding / feedback / push-tokens / profile-avatar | `/me*`, `/profile/avatar*`, `/feedback` | users, user_settings, user_push_tokens, user_feedback |
| transactions (incl. offsets, scheduled, maturing, purge, backfill, ledger) | `/transactions*` | transactions, transaction_offsets, recurring_skips |
| ingest + ai | POST `/transactions/receipt`, `/voice`; GET `/ingest/jobs/:id`; queue consumer | jobs, ai_usage, ai_user_usage |
| budgets / categories / limits | `/budget*`, `/categories*`, `/limits` | budgets, category_budgets, budget_history, categories |
| recurring | `/recurring*` + cron poster | recurring_items, recurring_skips |
| reminders + pay | `/reminders*`, public `/pay` + cron sender | reminders, reminder_payments |
| reports (Broke Report) | `/reports*` + monthly fan-out | monthly_reports |
| insights | GET `/transactions/month-insights` | (reads ledger) |
| brands / payees | `/brands/search`, `/payees/suggestions` | brands, brand_aliases, brands_fts |
| notifications | `/notifications*`, budget alerts, Expo push | notifications, budget_alert_marks |
| email | digests, unsubscribe, internal cron routes | email_sends |
| agent (Dime AI) | POST `/agent/chat` (SSE), `/agent/feedback` | agent_usage, agent_feedback (+ guarded read of user data) |
| realtime | GET `/realtime` (WebSocket) → UserHub DO | none |
| media | GET `/media/*` | R2 |
| updates | GET `/updates/manifest`, `/updates/assets/:hash` | R2 |
| jobs | idempotency, purge | jobs |

### 2.2 Frontend screens
Bootstrapping, Auth (welcome reel + Google), ProfileSetup (username, avatar, goal, budget), Home, Transactions (calendar and list), TransactionsList, TransactionDetail, ManualAddTransaction, EditTransaction, Budgets, EditMonthlyBudget, CreateCustomCategory, EditCategory, Insights, InsightsMonthCompare, RecurringEditor, Reminders, ReminderDetail, ReminderEditor, ReminderSettings, Notifications, BrokeReport, Settings (Account, Appearance, Haptics, Notifications, Email, BrokeReports, Glossary, Permissions, Tours, Feedback), the Dime AI overlay, receipt camera, voice capture, Android widget actions. Endpoints per screen: `docs/audit/phase1-frontend-flows.md` §1.

### 2.3 User flows to verify end to end (Phase 2)
1. Install, welcome, Google sign-in, username and profile, first-run tour
2. Manual add (online, offline, then replay)
3. Receipt scan, then queue, OCR and parse, then the auto-saved transaction and its review state
4. Voice capture, then the same path as receipts
5. List, filter, search, detail, edit (with 409 stale handling), delete with undo, restore
6. Paybacks and offsets; reminders paid from a credit
7. Budgets: monthly total, category limits, alerts, history across months
8. Recurring items: create, cron posting, skip on delete, archive
9. Reminders: create, sender cron, complete, skip, UPI pay link
10. Insights and month compare; Broke Report
11. Dime AI chat: limits, streaming, grounding, deep links
12. Notifications: push, inbox, deep-link open
13. Sign-out, session expiry, re-authentication, account switch (cache wipe)
14. Poor network, app kill mid-write, background and foreground, OTA update on launch
15. **Account deletion and data export (do not exist yet)**

---

## 3. Module audit status

Depth: **P1** = Phase 1 discovery scan (paths traced, findings captured, not exhaustive). **P2** = deep audit done.

| # | Module | Status | Depth | Notes |
|---|---|---|---|---|
| 1 | Auth and sessions (API + app) | Issues Identified | P1 | Sound core; F-02 stateless access token, F-04 expiry wipes outbox |
| 2 | Account lifecycle (delete, export) | **Improvements Required** | P1 | Missing entirely (DB-01, F-01, F-03) |
| 3 | Transactions (CRUD, offsets, scheduled) | Issues Identified | P1 | TX-1/2/3/4 integrity races |
| 4 | Ingest: receipt and voice | Issues Identified | P1 | AI-04 auto-save counted, AI-05/06/12 |
| 5 | Dime AI agent and SQL guard | Issues Identified | P1 | AI-01/02 cost, AI-08/09 grounding, AI-10 CTE |
| 6 | Budgets / categories / limits | Issues Identified | P1 | BU-1 rounding; limits clean |
| 7 | Recurring | Issues Identified | P1 | RC-1 cost; double-posting guarded |
| 8 | Reminders + /pay | Issues Identified | P1 | RM-4 non-atomic, RM-5 pay notice skipped |
| 9 | Reports (Broke Report) | Audited | P1 | No material findings |
| 10 | Insights | Audited | P1 | No findings |
| 11 | Brands / payees | Issues Identified | P1 | BR-1 full scan per keystroke |
| 12 | Notifications + push | Issues Identified | P1 | NT-1 lost push, NT-2 no retention |
| 13 | Email (digest, unsubscribe) | Issues Identified | P1 | EM-1 possible resend, EM-2 GET unsubscribe |
| 14 | Realtime | Issues Identified | P1 | F-19 socket expiry and cap; A-08 no background close |
| 15 | Media (R2) | Issues Identified | P1 | F-06 6 h unbound links |
| 16 | OTA updates | Audited | P1 | Signed, fails closed; A-15 shared channel |
| 17 | Core middleware / errors / logging | Issues Identified | P1 | F-01 config validation, F-04 multipart, F-12 log bodies |
| 18 | Database schema / migrations | Issues Identified | P1 | Strong schema; DB-02/03/04 atomicity, DB-08 indexes |
| 19 | Infra / deploy / backup | **Improvements Required** | P1 | One environment, no scheduled export, deploy gate |
| 20 | Frontend architecture / platform | Issues Identified | P1 | A-01 cleartext, A-02 no crash reporting, A-05 debug signing |
| 21 | Frontend UX flows | Issues Identified | P1 | F-05..F-10 |
| 22 | Accessibility / low-end performance | Not Started | n/a | Needs device testing (TalkBack, font scale, cold start) |
| 23 | Play Store compliance (listing, data safety, AAB) | **Improvements Required** | P1 | See §7 |
| 24 | Globalisation (currency, locale, timezone, region, i18n, legal) | **Improvements Required** | P1 | India-only: INR, `₹`/`en-IN`, IST scheduling, ungated UPI, English only. See §11 |

---

## 4. Bugs and security findings (consolidated, de-duplicated)

### 4.1 Security
| ID | Pri | Status | Finding | Fix |
|---|---|---|---|---|
| A-01 | High | Confirmed (config path) | `app.config.js:26-32`: a local `expo prebuild` with no `APP_VARIANT` allows cleartext traffic, and `scripts/build-apk.mjs:30` sets none. So locally built release APKs ship `usesCleartextTraffic="true"`. | Set `APP_VARIANT=production` in the build script; fail the build if the merged manifest still allows cleartext. |
| A-07 | Medium | Confirmed | Release builds do not enforce an `https` base URL. Combined with A-01, tokens could go out in clear text. | Throw at startup in release if the base URL is not `https://`. |
| AI-01 | High | Confirmed | When the agent turn aborts or errors, the question is refunded (`agent/routes.ts:101,114,137`), and the in-flight DeepSeek call is never charged (`service.ts:224`). Repeated disconnects get around the daily caps. | Reserve tokens before each model call; refund only for failures before the first call. |
| AI-02 | High | Confirmed | There is no global DeepSeek spend cap; all caps are per user. | Global daily token counter that fails closed. |
| AI-07 | Medium | Confirmed | `wrapToolResult` does not escape `</data>`, so a crafted payee name can break out of the data wrapper (affects that user's own session only). | Escape `<` and `>` as `<` and `>`. |
| AI-10 | Medium | Suspected | Self-referencing CTEs without the RECURSIVE keyword may run unbounded. The 3 s timeout does not cancel the D1 query. | Test on local D1; reject self-referencing CTEs. |
| F-06 | Medium | Confirmed | Receipt and voice links last 6 h and are not tied to a user. | Shorten the TTL to minutes. |
| F-03 | Medium | Confirmed | No minimum length on HMAC and JWT secrets. | `z.string().min(32)`. |
| F-04 | Medium | Confirmed | Multipart requests skip the 64 KB body cap on every route. | Allow the bypass only on the upload routes. |
| RM-5 | Medium | Confirmed | On Android, `/pay` redirects straight to the UPI app and skips the "not created by Dime" notice. Anyone can craft these links. | Show the interstitial page before handing off. |
| F-11 / F-12 | Medium | Suspected | Platform logs may capture query-string secrets (`sig`, `token`). Upstream error bodies, which can contain PII, are logged. | Check the Workers Logs settings; log only status codes. |
| A-03 | Medium | Confirmed | The query cache, outbox and widget data are stored in plaintext MMKV; only the auth store is encrypted. | Reuse the SecureStore key for every MMKV store. |
| A-04 | Medium | Confirmed | `READ/WRITE_EXTERNAL_STORAGE` and `SYSTEM_ALERT_WINDOW` are declared, and Play review flags them. | Remove them with `tools:node="remove"`. |
| F-02 | Medium | Confirmed (by design) | Access tokens stay valid for up to 1 h after sign-out. | Document it, or shorten the TTL / add a revocation list. |
| F-17 | Low | Confirmed | No rate limit on 26 authenticated GETs, `/media`, `/realtime` or `/internal/*`. | Add a read limiter and per-IP limits. |
| UP-3, PT-1/2, F-05, F-14..F-22, F-29..F-34 | Low | see reports | Smaller hardening items. | See `phase1-backend-core.md` and `phase1-backend-features.md`. |

No SQL injection was found. Tenant scoping holds on every feature query, and the SQL guard's per-user views cover all tables. Secrets: nothing sensitive is tracked in git.

### 4.2 Financial-data integrity
| ID | Pri | Status | Finding | Fix |
|---|---|---|---|---|
| TX-1 / DB-03 | High | Confirmed | Delete runs as separate writes: soft-delete, then `addSkip`, then `releaseTransaction` (`transactions/service.ts:746-754`). If a write fails partway, the recurring poster can re-post a deleted expense, and a reminder payment can stay counted. | One `db.batch`, or a trigger that writes the skip. |
| TX-3 | High | Confirmed | A reclaimed idempotency key re-runs the manual create, which has no `payment_hash` to dedupe on, so a second row is written. | Store `manual:<key>` as `payment_hash`. |
| TX-4 / AI-12 | Medium | Confirmed (optional header) | `Idempotency-Key` is optional on create, receipt and voice. The current app sends it. | Require it on capture routes; on create, require it or dedupe on a short window. |
| TX-2 / DB-02 | Medium | Confirmed | An amount or kind edit checks offset capacity in JS, then runs an unguarded UPDATE. The ledger silently clamps the result to 0. | Move the capacity check into the UPDATE's WHERE clause. |
| RM-4 / DB-04 | Medium | Confirmed | Removing a reminder payment and reopening its occurrence are not atomic. | Batch them, together with TX-1. |
| BU-1 | Medium | Confirmed | Budget amounts accept a third decimal and round it, against the "refuse, never round" contract. | `maxDecimalPlaces: 2`. |
| AI-04 | High | Confirmed (product decision) | Receipt and voice parses are saved automatically. Low-confidence and duplicate-flagged rows still count in every total and budget. | Exclude `needs_review` rows from totals until confirmed, or hold them for review. |
| AI-05 / AI-06 | Medium | Confirmed | The model's amount is not checked against the OCR or transcript text, and the parse prompt has no "this is data" guard. | Cross-check amounts; add data-only instructions. |
| NT-1 | Medium | Confirmed | The budget alert mark is written before the insert, so a failure loses the push. | Write the mark after the insert. |
| EM-1 | Medium | Suspected | A lost Brevo response can lead to a digest being sent twice. | Use a provider idempotency key if one is available. |
| DB-14, TX-9, CA-1, RM-1/2 | Low | Confirmed | Minor non-atomic or loosely bounded operations that repair themselves. | See `phase1-database.md` and `phase1-backend-features.md`. |

### 4.3 Reliability and UX bugs
| ID | Pri | Status | Finding |
|---|---|---|---|
| F-04 | High | Confirmed | A rejected refresh wipes all local data, including unsynced outbox entries, with no message to the user. |
| F-01 (core) | Medium | Confirmed | `corsFromEnv` calls `getConfig` on every request, so one bad var or secret returns 500 on every route, including `/health`. |
| F-05 | Medium | Confirmed | No "discard changes?" guard on the add, edit and editor forms. The add form resets on first focus. |
| F-06 (UX) | Medium | Confirmed | Manual add shows a generic "Check fields" alert; inline amount errors exist but are not wired. |
| F-07 | Medium | Confirmed | List and detail round to whole rupees: ₹250.50 shows as ₹251. |
| F-08 | Medium | Confirmed | After a permanent camera or mic denial there is no "Open settings" action. |
| F-09 | Medium | Confirmed | The amount, counterparty and note inputs have no accessibility labels. |
| F-10 | Medium | Confirmed | Onboarding cannot finish if the avatar upload fails, even when the avatar is unchanged. |
| A-06 | Low | Suspected | A refresh timeout followed by replay after 30 s revokes the token family. The 30 s server grace window mostly covers this. |
| A-08 / A-09 | Low | Suspected | The realtime socket stays open in the background; close code 4001 reconnects in a tight loop. |
| F-11..F-24, A-10..A-19 | Low | see reports | Polish and hygiene. |

---

## 5. Performance and architecture opportunities
| ID | Pri | Item |
|---|---|---|
| RC-1 | Medium | The recurring poster runs a full budget reconcile per posted occurrence. Batch it per user per run. |
| BR-1 | Medium | Payee suggestions scan every live transaction of the user on each keystroke. Aggregate, time-bound and cache them. |
| DB-08 / DB-09 | Low | Missing indexes for the purge predicates and for FK child columns (`notifications.action_*`, `reminders.completed_txn_id`). The idempotency lookup misses its partial index. Confirm with `EXPLAIN QUERY PLAN`. |
| F-26 | Low | ETag middleware buffers every JSON GET. Skip it for large bodies. |
| F-27 | Low | Five jobs share one `*/5` cron invocation and one CPU budget. Add per-job timings, or split. |
| F-28 | Low | Uploads are buffered fully in memory. Stream them to R2. |
| A-18 | Low | Heavy dependencies (Skia, Lottie, Victory, two share libraries). Measure cold start and APK size on a low-end device. |
| Realtime gaps | Low | Reminder, budget and recurring writes publish no realtime events (`phase1-backend-features.md` §3). |
| DB-10 | Low | Dead columns: drop them once the Worker no longer reads them. |

---

## 6. Prioritized improvement backlog

**P0: Play Store blockers** (must ship before submission)
1. **Account deletion** (DB-01, F-01): `DELETE /api/v1/me`:
   - revoke sessions;
   - delete the user's R2 prefixes (receipts, voice, avatars) and push tokens;
   - delete the `users` row (the cascade removes the rest);
   - add "Delete account" in SettingsAccount with type-to-confirm;
   - add a public web page or URL where users can request deletion (Play asks for one on the listing).
2. **Privacy policy and terms** (F-02, AI-03):
   - hosted privacy policy URL, linked on Auth and in Settings → Help;
   - disclose processing by Google, Cloudflare (Workers AI), DeepSeek, Brevo and Expo;
   - complete the Play Data Safety form to match.
3. **Release build hygiene** (A-01, A-05, A-04, A-07):
   - HTTPS-only release manifest;
   - fail the build on a missing upload key;
   - strip the storage and overlay permissions;
   - enforce an `https` base URL;
   - **produce an AAB** (Play requires App Bundles; the current script builds an APK) with a fresh `versionCode`.
4. **Crash reporting** (A-02): wire Sentry (the DSN already exists in `.env`) into `reportError`, the global JS handler and native crashes, with PII scrubbing.
4a. **Globalisation core** (§11, G1–G5; global launch decided 2026-12-06):
   - base currency per user with the ISO 4217 exponent; `country`, `locale` and a required `timezone` on the user (G1);
   - shared money and date formatters, no `₹`, `en-IN` or IST literals (G2);
   - digests and the Broke Report at 08:00 user-local time; one zone rule for the agent (G3);
   - AI capture and agent driven by the user's currency, locale and zone (G4);
   - UPI and other India-only features gated to IN/INR; regional brands and sample data (G5).
4b. **Global privacy and legal** (§11, G7, with P0-2):
   - decide how EU/UK users' data reaches the AI provider (GL-21): DeepSeek under SCCs, a different provider for those users, or AI off for them; Play availability in the EU/UK waits on this;
   - record terms and privacy acceptance with versions (GL-24);
   - privacy policy covering GDPR, UK GDPR, CCPA/CPRA, LGPD, PIPEDA and DPDP: processors, countries, storage regions, rights, contact (GL-21–23).

**P1: Fix before launch** (data integrity, cost, data loss)

5. Make delete, restore and release atomic (TX-1/DB-03, RM-4/DB-04, DB-14).
6. Make manual-create idempotency survive a reclaimed key (TX-3); require `Idempotency-Key` on captures (AI-12).
7. Guard the offset capacity inside the UPDATE (TX-2/DB-02). Reject a third decimal on budgets (BU-1).
8. Decide how AI-captured rows that need review are counted (AI-04), and add the amount cross-check (AI-05).
9. Agent cost: charge before each call and add a global DeepSeek cap (AI-01, AI-02, AI-16).
10. Session expiry must not silently discard unsynced entries; show a "session expired" message (F-04).
11. Config validation must not take down every route (core F-01). Add a deep health check (F-24).
12. Backups: scheduled `wrangler d1 export` to off-platform storage, plus a restore runbook covering R2 and the revoked-session caveat (DB-11, F-10).
13. Deploy safety: protected GitHub environment, deploy only from `main`, record a Time Travel bookmark before migrations (F-07, F-08).
14. Shorten the signed media link TTL (F-06); fix the `/pay` interstitial (RM-5); escape `<` in `wrapToolResult` (AI-07).
14a. **Data export** (F-03, GL-22): moved up from P3 by the global launch. A self-serve JSON/CSV export of the user's data; at minimum a documented request process at launch.

**P2: Launch polish**

15. Form UX: inline validation, discard guard, show paise in the detail view (F-05, F-06, F-07).
16. Permissions: "Open settings" path after a denial (F-08). Fix onboarding when the avatar upload fails (F-10).
17. Accessibility pass: input labels, font scaling, TalkBack walkthrough (F-09, A-14).
18. Encrypt the remaining MMKV stores (A-03).
19. Agent grounding: check numeric cells only, check figures under 1000, handle `finish_reason: length` (AI-08, AI-09). Test and block self-referencing CTEs (AI-10).
20. Lost budget push (NT-1); RC-1 and BR-1 performance.
20a. **i18n framework and string extraction** (§11, G6). Launching globally in English only is acceptable; G6 is still needed before the first translation, and becomes P1 once launch languages are chosen (open question 8).

**P3: Post-launch**

Staging environment (F-09), retention rules for feedback, notifications and reports (DB-07, NT-2), read rate limiter (F-17), realtime coverage gaps, indexes (DB-08/09), dead columns (DB-10), app lock (F-24 UX), Dependabot and action pinning (F-31, F-32), separate OTA channel for preview builds (A-15), translations beyond English, RTL layouts (§11). Multi-currency is out of scope by decision (§11.4).

---

## 7. Play Store submission checklist

| Item | State |
|---|---|
| In-app account deletion + web deletion link | Missing (P0-1) |
| Privacy policy URL (in app + listing) | Missing (P0-2) |
| Data Safety form (Google sign-in, financial info, audio, photos, AI processors) | Not started (P0-2) |
| Android App Bundle signed with upload key; Play App Signing enrolled | Not set up; local script builds a debug-fallback APK (P0-3) |
| targetSdk meets Play requirement | 36 (Expo default). Verify the current Play deadline. |
| Cleartext disabled in release | Fails for local builds (A-01) |
| Only necessary permissions; runtime rationale | Mostly good; remove storage and overlay permissions (A-04) |
| Crash and ANR visibility | No SDK (A-02); Play Console vitals only |
| OTA updates policy | JS/asset-only, signed. Allowed if it does not change the app's purpose; keep it that way. |
| Financial-features declaration, content rating, target audience | To fill in Play Console |
| Closed testing track (new personal developer accounts need a closed test with testers before production) | To plan. Verify the current tester and duration rules. |
| Store listing: screenshots, feature graphic, description, support email | To prepare |
| `versionCode` strategy for AAB + OTA `runtimeVersion` | Define (A-12) |
| Country availability matches what the app supports | All countries at launch (decided). Requires §11 G1–G5; EU/UK also require GL-21 resolved. Exclude only countries where Play or sanctions rules prevent distribution. |
| Data Safety and privacy policy cover non-India processing (DeepSeek transfer, storage regions) | Missing (GL-21, GL-23) |
| Localised store listing for each target language | Not started (GL-17) |

---

## 8. Post-launch improvements
Staging environment and preview deploys; scheduled exports verified by test restores; observability dashboards and alerts on `rate_limit_unavailable`, DLQ volume, neuron cap and agent spend; retention policies; data export; app lock (biometric); translations and RTL (§11); real-device performance budget for low-end Android; realtime coverage for reminders, budgets and recurring; dependency automation.

---

## 9. Overall production-readiness assessment (after Phase 1)

**Not ready for Play submission yet, but close on engineering quality.** The global-from-day-one decision adds the globalisation core (§11) to the blockers.

Strengths:
- Money is integer cents everywhere, with one ledger definition and strong DB constraints and unique identities.
- All SQL is bound, and tenant scoping is complete.
- The auth design is solid: alg pinning, hashed rotating refresh tokens, reuse detection.
- The agent's SQL guard isolates each user's data.
- The offline outbox uses idempotency keys.
- OTA updates are signed and fail closed.
- Both tiers have good test coverage (928 API, 1136 app).

Gaps:
- **Store compliance (blocking):** no account deletion, no privacy policy or Data Safety, no AAB or upload-key pipeline.
- **Release hygiene (blocking):** cleartext traffic in locally built release APKs, possible debug signing.
- **Operations:** no crash reporting, a single environment, and no backup beyond Time Travel.
- **Integrity edge cases:** a few non-atomic multi-step writes and an idempotency gap. Rare, but unacceptable for financial records.
- **AI cost and trust:** caps can be bypassed, there is no global spend cap, and auto-saved low-confidence captures count in totals.
- **Global readiness (blocking, launch is global):** the app is India-only (INR, `₹`, IST scheduling, English, ungated UPI) and not yet correct for any other country (§11).

Rough effort: P0 is 3-5 days plus 5-7 days for globalisation (G1-G5, P0-4a) and the legal work in P0-4b, which depends on counsel and the AI-provider decision; P1 is 4-6 days plus 1-2 for data export; P2 is 3-4 days plus 4-6 for string extraction (G6).

---

## 10. Phase 2 roadmap: three workstreams (owner, 2026-12-06)

Phase 2 is organised as three workstreams. The original batches B1–B9 and the globalisation steps G1–G7 are mapped into them below. Each batch still follows the project rule: explore (Haiku), then implement (Sonnet), then one review (Opus), with tests and typecheck once at the end of the batch.

| WS | Goal | Done when |
|---|---|---|
| **WS1 Global on Android, fully compliant** | Dime works for Android users in any country, currency, timezone and language. Every applicable compliance requirement is met: GDPR/UK GDPR, India's DPDP Act, CCPA/CPRA (and LGPD/PIPEDA by extension), Google Play policies, data residency, consent, and financial data sent to AI processors. iOS-ready, not iOS-built. | §11 G1–G5 and G7 shipped; GL-21 provider decision made; consent records live; region gating verified with test accounts in at least IN, US, GB, DE and JP. |
| **WS2 Play Store publishing** | Every launch blocker closed and the whole submission checklist (§7) complete. | Signed AAB accepted by Play Console; Data Safety submitted; closed testing track running; §7 all green. |
| **WS3 Review and redesign every flow** | Walk the whole app as a real user, find what is confusing, inconsistent or weak, and redesign those flows so Dime feels polished and production-grade. | Every flow in §2.3 walked on a device, redesigned where needed, and re-walked; accessibility pass done. |

### 10.1 How the existing work maps

| WS | Batches | Backlog items |
|---|---|---|
| WS1 | G1 (data model), G2 (formatting), G3 (scheduling), G4 (AI, with B4), G5 (region gating), G7 (legal), G6 (i18n framework, done inside WS3) | P0-4a, P0-4b, P1-14a (export), GL-01 to GL-26 |
| WS2 | B1 (account deletion, privacy policy, Data Safety), B2 (AAB, signing, cleartext, permissions, https guard, Sentry, versionCode), B6 (backups, deploy gate, config resilience), closed testing track | P0-1 to P0-4, P1-11 to P1-13, §7 |
| WS2 (integrity, needed for a trustworthy launch) | B3 (transaction atomicity, idempotency), B4 (AI review state, cost caps), B5 (session expiry vs outbox) | P1-5 to P1-10, P1-14 |
| WS3 | B7 (UX, accessibility, low-end performance), B8 (remaining modules deep pass), plus the redesign below | P2-15 to P2-20, F-05 to F-10 |
| All | B9 final assessment | §7, §9 |

### 10.2 Order and why

The three workstreams overlap, so the order matters to avoid doing the same screens twice.

1. **WS2 release hygiene first: B2, then B1.** Small, independent and blocking: AAB, signing, cleartext, permissions, Sentry, account deletion, privacy-policy links. Sentry also gives crash data for everything that follows.
2. **WS1 foundations: G1, then G2, G3, G5.** The data model, shared formatters, local-time scheduling and region gating change many files the redesign would touch, so they land before WS3.
3. **WS2 integrity: B3, B4 (with G4), B5, B6.** Server-side work; it can run alongside step 4 because it touches different files.
4. **WS3 review, then redesign, flow by flow.** Each redesigned screen is built on the shared formatters and with strings extracted into the i18n catalogue as it goes (G6). That avoids a separate pass over every screen.
5. **WS1 legal and WS2 submission:** privacy policy text, Data Safety form, consent records, GL-21 provider decision, store listing (needs the redesigned screens for screenshots), closed testing track.
6. **B9 final assessment** on a real device, then production rollout.

Legal work in step 5 has no code dependency. It should **start now** in parallel (counsel, AI-provider terms), because it is the item most likely to be on the critical path.

### 10.3 WS3 approach: review and redesign

1. **Walkthrough (explore, no edits):** run every flow in §2.3 on the emulator and a low-end device, as a new user and as a returning user, in light and dark mode, at large font scale, offline and on a slow network. Record per screen: what confuses, what is inconsistent (spacing, typography, copy tone, empty, loading and error states, buttons), what is slow, and what fails accessibility. Output: `docs/audit/ws3-ux-review.md` with screenshots and a severity per issue.
2. **Design foundation:** consolidate design tokens and core components (buttons, inputs, sheets, list rows, empty, error and loading states, money display) so fixes apply once. Include formatters and `t()` so every redesigned screen is global and translatable.
3. **Redesign proposals per flow**, prioritised by user impact: onboarding and first transaction, adding and editing transactions, capture review, budgets, Dime AI, reminders, reports, settings and account. Each gets a short before/after note for owner approval before it is built.
4. **Build flow by flow**, one batch per group of flows, each ending with tests, a device walkthrough and one review.
5. **Re-walk** every flow to confirm, then accessibility sign-off (TalkBack, font scale, contrast, touch targets).

### 10.4 iOS-ready, not iOS-built

Keep these in mind during WS1 and WS3 so an iOS version later is mostly configuration:
- **Sign in with Apple:** App Store rules require it (or an equivalent privacy-preserving login) when an app offers Google sign-in. Keep the auth API provider-agnostic (`/auth/google` today; design for `/auth/apple`) and the `users` table keyed by our own id. Verify the current App Store rule when iOS starts.
- **Android-only features stay behind a platform check:** the home-screen widget (`react-native-android-widget`, `src/widgets/`), UPI app intents, and any notification-based transaction detection. Shared screens must not assume them.
- **Use `expo-localization` and platform-neutral APIs** for locale, region, timezone and notifications.
- **Privacy:** the same privacy policy and data inventory will feed Apple's privacy labels; keep the WS2 data-flow inventory platform-neutral.
- **Builds and OTA:** keep `runtimeVersion` and the self-hosted update channel per platform, so iOS can be added without changing the update server.

### Open questions for the owner
1. **AI captures (AI-04):** should low-confidence or duplicate-flagged captures count in totals before the user confirms them?
2. **Data export (F-03):** settled by the global launch: before launch (P1-14a).
3. **Release path:** keep the local build for the Play AAB, or move to EAS Build?
4. **Legal:** who writes and hosts the privacy policy (DeepSeek processing location, DPDP consent)?
5. **TX-10:** should credits named "refund" or "cashback" become paybacks automatically?
6–10: globalisation questions, see §11.3.

---

## 11. Module 24: Globalisation (any country, currency, timezone, language)

**Requirement (owner, 2026-12-06):** every core feature must work for a user in any country, currency, timezone and language: transactions, budgets, receipt and voice capture, Dime AI, reminders, reports, emails and notifications. Region-specific features (UPI pay links) appear only where they apply.

**Status: Improvements Required (P1 depth).** Evidence: [docs/audit/phase1-global-backend.md](docs/audit/phase1-global-backend.md) and [docs/audit/phase1-global-frontend.md](docs/audit/phase1-global-frontend.md). Key lines re-checked in code: `0001_init.sql:15`, `user-profile/schemas.ts:14`, `ingest/pipeline.ts:121`, `core/decimal.ts:91-94`, `agent/prompts.ts:13`, `user-settings/service.ts:30`, `wrangler.jsonc:114`, `frontend/src/utils/currency.ts:18`, `useProfileSetupScreenModel.ts:100`.

**Summary.** The storage model is a good base. Money is integer minor units, timezones are IANA names, and the device zone is already synced to the server. Above that layer, Dime is India-only:
- One implicit currency (INR), two decimals assumed.
- `₹` and `en-IN` hard-coded in about 40 app files and 10 API files.
- IST fallbacks in about 15 server paths; digests and the Broke Report fixed to IST days.
- English-only copy, no i18n library.
- UPI pay links built with `cu=INR`.
- An India-only brand catalogue and sample data.

A user in London today would see `₹` on every amount, get their digest at 02:30 local time, and have "this month" in the Broke Report and digests cut at IST midnight. A foreign-currency receipt is refused with "This amount is not in rupees".

### 11.1 Findings

Priority is relative to the global-availability requirement. **Status** is Confirmed (read in code) or Inferred.

**Multi-currency**

| ID | Pri | Status | Finding | Fix |
|---|---|---|---|---|
| GL-01 | High | Confirmed | **No currency on money rows.** Only `users.currency` exists (`0001_init.sql:15`, default `'INR'`). Transactions, budgets, category budgets, recurring items, reminders, `budget_history` and `reminder_payments` store bare cents. The profile accepts any 1–10 character string (`user-profile/schemas.ts:14`), and the app always writes `"INR"` (`useProfileSetupScreenModel.ts:100`). Nothing else reads it. | v1: **one base currency per user.** Validate ISO 4217. Pick it at onboarding from the device locale, editable in Settings. Changing it after transactions exist relabels, it does not convert; warn the user. No per-transaction currency and no conversion (§11.4). |
| GL-02 | High | Confirmed | **Two decimals hard-coded.** `toCents` uses `* 100` (`core/decimal.ts:91-94`), `amountInput` uses `maxDecimalPlaces: 2` (`transactions/schemas.ts:128-137`), agent views divide by `100.0` (`sql-guard.ts:80-84`), and the app's `paise.ts` does the same. JPY and KRW (0 decimals) and KWD, BHD and OMR (3 decimals) cannot be stored or shown correctly. | Treat stored integers as **minor units** with the ISO 4217 exponent of the user's currency. One shared exponent table for API and app (mirror Intl's per-currency fraction digits in a small static map for the Worker). Route `toCents`, `formatCents`, schemas, agent views and `paise.ts` through it. Existing INR data is unchanged (exponent 2). |
| GL-03 | Medium | Confirmed | **Maximum amount is 1 crore rupees** (`transactions/schemas.ts:121-122`, `paise.ts:6`). In IDR or VND that is a routine purchase. | Make the cap per currency (a major-unit ceiling scaled by the exponent), or one generous cap in minor units that stays well inside the safe-integer range. |
| GL-04 | Medium | Confirmed | **Foreign-currency captures are refused**, not recorded (`ingest/pipeline.ts:121`, "This amount is not in rupees"). Parsing defaults a missing currency to INR (`ai/parse-output.ts:93`). A traveller cannot log a receipt from abroad. | v1: compare against the user's base currency, not `'INR'`. For a mismatch, save the row in review with the original amount and currency, and ask the user for the converted amount. No conversion or rate suggestion (§11.4). |
| GL-05 | Medium | Confirmed | **The agent assumes INR.** System prompt: "budgeting app for Indian users (currency INR, ₹)" and "Indian digit grouping" (`agent/prompts.ts:13,26`). NOW block: "Currency: INR." (`agent/dates.ts:86`). Formatter: `agent/money.ts:4-14` (lakh grouping). Grounding in `verify.ts` matches figures in that format. | Inject the user's currency, locale and zone into the NOW block. Format money with one shared `formatMoney(minor, currency, locale)`. Make `verify.ts` parse locale-formatted numbers. Add evals for USD, EUR (decimal comma) and JPY users. |

**Locale-aware formatting**

| ID | Pri | Status | Finding | Fix |
|---|---|---|---|---|
| GL-06 | High | Confirmed | **App formatting is `₹` + `en-IN` everywhere.** Formatters: `utils/currency.ts:6-7,18,38,76`. Lakh axis labels: `:46-67`. A second compact formatter with `k`, `L` and `Cr`: `reportFormat.ts:60-80`. Bypasses: `transactionDisplay.ts:124`, `nudgeMessage.ts:51-62`, `CompareSnapshotCard.tsx:21-26`. Widget mask is ₹ only (`dimeWidgetModel.ts:74`). About 40 non-test files contain a literal `₹`. | One `formatMoney` and one `formatCompactMoney` in `utils/currency.ts` using `Intl.NumberFormat(locale, { style: 'currency', currency })` and compact notation. Remove every literal `₹` and every bypass. Add a lint rule banning `₹` and `"en-IN"` outside the formatter. **Verify Hermes `Intl` on a real low-end Android device** (currency style, compact notation, several locales) before relying on it. |
| GL-07 | Medium | Confirmed | **Server-side formatting disagrees with itself.** Emails and notifications use western grouping with `₹` (`email/html.ts:32-43`, `notifications/emitter.ts:16-23`). The agent uses Indian grouping. | Same shared formatter on the server, driven by the user's stored currency and locale (GL-14). |
| GL-08 | Medium | Confirmed | **Amount input is locale-blind.** `paise.ts:25-33` strips all commas, so `1.234,56` is refused (not misread, which is good). Budget fields use `number-pad`, so no decimals at all (`ProfileGoalStep.tsx:70`). | Parse with the locale's decimal and group separators (from `Intl.NumberFormat(locale).formatToParts`). Choose `decimal-pad` vs `number-pad` from the currency exponent. |
| GL-09 | Medium | Confirmed | **Dates and weeks.** date-fns is called with no locale. The clock is fixed to 12-hour `h:mm a`. The calendar's week start is hard-coded Monday "for Indian locale" (`TransactionCalendarCard.tsx:19-25`). Weekday names are English constants (`reportFormat.ts:21-30`). AI output dates are parsed day-first (`ai/parse-output.ts:137`). | Pass the date-fns locale from the app locale; use 12/24-hour from the locale. Make week start a setting defaulted per region; weekly digests use the same value. For AI date parsing, give the model the user's locale and require ISO output, so no DD/MM vs MM/DD guess is needed. |

**Timezone-correct scheduling**

| ID | Pri | Status | Finding | Fix |
|---|---|---|---|---|
| GL-10 | High | Confirmed | **IST fallbacks across the server.** `user_settings.timezone` is nullable (`0015_reminders.sql:60`), and a missing or unknown zone falls back to IST (`user-settings/service.ts:30`, `notifications/budget-alerts.ts:90`, `reports/service.ts:25,31`, `transactions/ledger.ts:40,128`, `transactions/backfill.ts`, `0017_money_model.sql:89`). App fallbacks: `reportsApi.ts:212`, `remindersApi.ts:115`. | Make the timezone required at sign-in (the app already sends it, `syncDeviceTimezone.ts`). Backfill existing users (current users are in India, so IST is right for them). Change the remaining fallback to **UTC with a logged warning**, never IST. Remove the `"Asia/Kolkata"` literals in the app. |
| GL-11 | High | Confirmed | **Digests, the Broke Report and their "due" days are IST-wide.** The cron fires at `30 2 * * *` (08:00 IST, `wrangler.jsonc:114`). Periods, "Monday" and days 1–3 come from `localDate(IST, now)` (`email/periods.ts:75,84,119`, `email/digest-payload.ts:47,86`, `reports/fanout.ts:31,61`). A US user gets the weekly digest on Sunday evening local time, for a week that ends at IST midnight. Settings copy says "Monday 08:00 IST" (`SettingsEmailEditor.tsx:40,49`, `SettingsScreen.tsx:83`). | **Reuse the existing hourly cron** (`0 * * * *`) to fan out per user: each run picks users whose local time is in the 08:00 hour and whose local day is due, with periods in the user's zone. Keep idempotency on (user, period). Retire the `30 2 * * *` trigger. Change the copy to "08:00 your time". No new Cloudflare service needed. |
| GL-12 | Medium | Confirmed | **The agent ignores the stored zone.** It takes the zone from the request body and defaults to UTC (`agent/service.ts:152`, `agent/dates.ts:27`). Reports and ledger use the stored zone or IST, so "this month" in Dime AI can disagree with the Budgets screen. | Resolve the zone the same way everywhere: stored zone, then request, then UTC. |
| GL-13 | Medium | Inferred | **Device ranges use the device zone** (`dates.ts:29-44`), while "today" uses the stored zone (`clockZone.ts:23-30`). The Broke Report banner and `useIstNow` are fixed to India midnight (`bannerRule.ts:4`, `reportFormat.ts:119,136`). After a user travels, ranges and "today" can disagree. | Base every range helper on `clockTimezone()`. Replace `useIstNow` with a user-zone "now". Decide the travel policy (open question 10). |
| GL-26 | Low | Inferred | **Local reminders** use DAILY triggers on the device clock (`dailyExpenseReminderSchedule.ts:45-58`) with defaults 20:00 / 09:00 and quiet hours 22:00–08:00 (`settings/types.ts:89-101`). These are already local-time, which is correct; server-side reminder due dates use the stored zone. | Confirm on device that DAILY triggers follow a timezone change; no change expected. |

**Language and localisation readiness**

| ID | Pri | Status | Finding | Fix |
|---|---|---|---|---|
| GL-14 | High | Confirmed | **No locale, language or country on the user.** No column, no `Accept-Language` handling, no `expo-localization`. | Add `locale` (BCP 47) and `country` (ISO 3166-1, from the device region, editable) to the user. Send at sign-in and on change. Every server-generated string and format reads them. |
| GL-15 | Medium | Confirmed | **No i18n framework.** About 331 literal label, title, placeholder and accessibility props in TSX; an estimated 1,000+ user-facing strings in total. Plurals are `=== 1` ternaries. Several sentences splice amounts into fixed English word order. No `values-xx` resources, no `locales` in the app config, no `I18nManager` (RTL). | Adopt `expo-localization` plus an ICU-capable library (i18next with ICU, or Lingui). Extract strings feature by feature into an English catalogue, so the work ships before any translation exists. Use ICU plural and select, never concatenation. **Defer RTL** (Arabic, Hebrew) to post-launch, but write new styles with `start`/`end` rather than `left`/`right`. |
| GL-16 | Medium | Confirmed | **Server copy is English only:** emails (templates in code), push and in-app notifications, user-facing errors, the agent's prompt. Whisper has no language set and auto-detects (`ai/workers-ai.ts:121-128`), which suits multilingual voice. | Key server strings by message ID and render from the user's locale (same catalogue format as the app). Tell the agent to answer in the user's language. Keep Whisper on auto-detect; pass a hint only if the user sets one. |
| GL-17 | Low | Confirmed | **Play listing, screenshots and the onboarding reel** are English and India-themed. | Localise the listing per target language; region-neutral screenshots. |

**Region-gated features**

| ID | Pri | Status | Finding | Fix |
|---|---|---|---|---|
| GL-18 | High | Confirmed | **UPI pay links are not gated by region.** The API builds the link (`reminders/pay.ts:73`). The UPI id is a per-user opt-in setting (`user-settings/schemas.ts:57-58`). The app builds `upi://pay` with `cu=INR` (`payLinks.ts:133,140-143`). Notification-detected transactions are labelled "UPI" (`detectedViaLabel.ts:15`). The manifest declares only an https VIEW query (`AndroidManifest.xml:10-16`), so UPI apps may not be detected on Android 11+ (Inferred). | One **feature-gate helper**, `regionFeatures(country, currency)`, used by app and API. UPI requires country `IN` and currency `INR`; hide the UPI setting, pay buttons and `/pay` otherwise. Make the "detected via" label generic. Add a `upi` scheme `<queries>` entry. |
| GL-19 | Medium | Confirmed | **Brand catalogue and sample data are India-only.** About 1,353 brand rows tagged `IN` (`scripts/brands/out/brands.sql`; the build assigns `IN`, `build.ts:373`), but search never reads `country`. Tour sample data uses Swiggy, Zomato, Zepto, Rapido, IRCTC and a ₹18,620 month (`buildSampleMonth.ts:48-49`). | Filter or rank brand matches by the user's country (the column exists). Build sample data from a small regional set (IN, US, GB, EU, default) in the user's currency. |
| GL-20 | Low | Confirmed | **Tour, onboarding and nudge copy reference India.** | Review during string extraction (GL-15); keep category defaults generic. |

**Legal and privacy for users outside India**

What the audit can establish from code and config; not legal advice. Needs counsel's sign-off.

| ID | Pri | Status | Finding | Fix |
|---|---|---|---|---|
| GL-21 | High | Confirmed (code), Inferred (law) | **Cross-border processing of financial data.** Transactions, receipt text, voice transcripts and agent queries go to DeepSeek. Its data location is not verifiable from the repo and is believed to be the PRC. For EU/EEA and UK users, a transfer to a country without an adequacy decision needs a lawful mechanism (SCCs plus a transfer impact assessment), and some EU regulators have acted against this provider. | Before EU/UK availability: confirm DeepSeek's data location, retention and training terms in writing. Then choose: SCCs and a DPA; route those users to an AI provider with an EU/US DPA; or disable AI features for them. Disclose processors and countries in the privacy policy (ties to P0-2). |
| GL-22 | High | Inferred | **Data-subject rights become launch requirements.** GDPR (EU/UK), CCPA/CPRA (California), LGPD (Brazil), PIPEDA (Canada) and India's DPDP Act give rights to access/portability, deletion and correction, with deadlines. Dime has no deletion (P0-1) and no export (F-03). | Deletion is already P0. **Data export moves from P3 to P1** if any of these markets launch. Add a privacy contact and a documented request process. |
| GL-23 | Medium | Confirmed | **Data residency.** D1 has location hint `apac` (`wrangler.jsonc:92`); R2 has no jurisdiction (`wrangler.jsonc:100`). EU user data would be stored in APAC. GDPR allows this with safeguards (Cloudflare's DPA and SCCs); it does not require EU storage. | No change for launch; disclose storage regions in the privacy policy. Do not add EU-jurisdiction buckets or a second database unless a target market concretely requires local storage. |
| GL-24 | Medium | Inferred | **Consent and lawful basis.** Email digests are opt-in, but no consent, terms acceptance or policy version is recorded on the user. GDPR accountability and EU/UK e-marketing rules expect records. No age statement (GDPR digital-consent age is 13–16 by country). | Store `terms_version`, `privacy_version` and `accepted_at` at sign-up. Keep digests opt-in with a working one-click unsubscribe (fix EM-2 at the same time). Set the Play target audience to 18+ and state it in the terms. |
| GL-25 | Low | Inferred | **Regulated-finance boundaries.** Dime records spending and generates UPI deep links; it does not move money or give investment advice, which keeps it outside payment and investment regulation in most markets. | Keep it so: no in-app payments; a "not financial advice" line in the agent prompt; declare "budgeting/tracking only" in Play's financial-features declaration. |

### 11.2 Recommended scope and sequence

**Decided:** global support is **one currency per user with no conversion** (§11.4), plus locale, timezone and region gating. RTL is post-launch.

| Step | Scope | Closes | Notes |
|---|---|---|---|
| G1 | **Data model:** `country`, `locale`, required `timezone` on the user; ISO 4217 validation; currency exponent table; per-currency cap; relabel-only currency change (§11.4); backfill current users (IN / INR / en-IN / Asia/Kolkata) | GL-01, 02, 03, 10, 14 | One migration. Land **before or with B3**, since both touch amount schemas. |
| G2 | **Formatting:** shared money and date helpers for app and API; remove `₹`, `en-IN` and IST literals; lint rule; locale-aware amount input; week-start setting | GL-06, 07, 08, 09, 13 | Device test of Hermes `Intl` first. |
| G3 | **Scheduling:** per-user-local digests and Broke Report on the hourly cron; agent zone resolution | GL-11, 12, 26 | Retires the IST cron. |
| G4 | **AI:** currency, locale and zone in prompts; reply in the user's language; capture against base currency; foreign-currency review flow; locale parsing in `verify.ts`; evals per region | GL-04, 05, 16 (agent) | Fold into B4. |
| G5 | **Region gating:** `regionFeatures()`; UPI only for IN/INR; brand ranking by country; regional sample data | GL-18, 19, 20 | |
| G6 | **i18n framework:** `expo-localization` + ICU library; extract strings to an English catalogue; server message catalogue; plurals | GL-15, 16, 17 | Large but mechanical. Translations follow once languages are chosen. |
| G7 | **Legal:** DeepSeek transfer decision; consent records; export endpoint; region sections in the privacy policy | GL-21 to 25 | Fold into B1. |

Rough effort: G1–G5 about 5–7 days; G6 about 4–6 days for extraction (translation not included); G7 depends on counsel and the AI-provider decision.

**Decision (2026-12-06): global from day one.** G1–G5 and G7 are launch blockers (backlog P0-4a, P0-4b). G6 (string extraction) is P2 for an English-only global launch and becomes P1 once launch languages are chosen. EU/UK availability on Play additionally waits on the AI-provider decision (GL-21, question 9).

### 11.3 Open questions for the owner (globalisation)
6. ~~Launch countries~~: **decided 2026-12-06, global from day one.**
7. ~~Currency model~~: **decided 2026-12-06, one currency per user, no conversion** (§11.4).
8. **Languages:** which languages after English, and in what order?
9. **AI for EU/UK users:** keep DeepSeek with SCCs, switch provider for those users, or disable AI features there?
10. **Travel:** should budgets and reports follow the home timezone (recommended) or the device's current zone?

### 11.4 Currency model (decided 2026-12-06, simplified)

**Decision:** one currency per user, with **no conversion anywhere**. No exchange rates, no FX provider, no mixed-currency totals.

- **Choosing it:** at onboarding, pre-selected from the device locale (`expo-localization`), any ISO 4217 code allowed. Stored in `users.currency`.
- **Everything uses it:** all transactions, budgets, recurring items, reminders, reports, digests, notifications and Dime AI are in the user's one currency. Amount tables need **no** `currency` column, because a user's data is never in two currencies.
- **Changing it later:** Settings → Currency relabels everything without converting (₹500 becomes $500). The confirm screen says so plainly and suggests it is meant for correcting a wrong choice. One D1 batch updates `users.currency` and, only when the number of decimals differs (for example INR 2 → JPY 0), rescales stored amounts in every amount table, rounding half-even. The screen shows how many amounts will round.
- **Foreign-currency receipts and voice notes (GL-04):** saved in review with the original amount and currency shown, and the user types the amount in their own currency. No rate is suggested.
- **Region features follow the currency and country:** changing away from INR, or a country other than India, turns off UPI pay links.

Not in v1, and no plan to add: per-transaction currencies, FX rates, converting history. If travellers ask for it after launch, revisit as a new decision.

Effort: inside the G1/G2 estimate; the relabel endpoint and Settings screen add about half a day.
