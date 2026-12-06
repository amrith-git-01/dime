# Dime backend core and infrastructure: read-only audit

Repo: `C:\Dime` (branch main, HEAD 4394f948). Scope: `api/src/index.ts`, `api/src/app.ts`, `api/src/core/*`, auth, health, realtime, media, updates, jobs, email routes and unsubscribe, `api/wrangler.jsonc`, `api/package.json`, `api/DEPLOY.md`, `api/README.md`, `docs/RELEASE.md`, `docs/rewrite/GO-LIVE.md`, `.github/workflows/*`, `.dev.vars.example`, secret hygiene.

Method: Grep and Read only. Nothing was built, run, deployed or edited. Line numbers are from the files as they are at HEAD. Items marked SUSPECTED need a runtime or dashboard check.

---

## 1. Architecture

**Entry points**
- `api/src/index.ts:18-59`: default export with three handlers. `fetch` is `app.fetch`. `queue` dispatches by queue name (`dime-ingest-dlq` before `dime-ingest`, `dime-email-dlq` before `dime-email`; unknown queues are acked, index.ts:22-32). `scheduled` switches on the cron string (index.ts:34-58).
- Crons (`wrangler.jsonc:114`): `*/5` runs sweep, recurring posting, reminders and two backfills in one invocation via `Promise.allSettled`, then rethrows the first failure (index.ts:36-46). `30 2 * * *` (08:00 IST) runs the email digest fan-out (index.ts:48-50). `0 * * * *` runs scheduled-transaction maturing (index.ts:51-54).

**Middleware order (`api/src/app.ts:35-45`)**
1. `requestId` (`core/request-id.ts:14-30`): accepts a safe `X-Request-ID`, opens the AsyncLocalStorage log context, emits one access-log line with the path only.
2. `noStore` on `/api/v1/*` (`core/cache-control.ts:12-19`): `private, no-store`, runs after the handler so errors are covered.
3. `etag` on `/api/v1/*` (`core/etag.ts:34-52`): buffers every 200 JSON GET to hash it.
4. `limitJsonBody` on `/api/v1/*` (`core/body-limit.ts:37-41`): 64 KB unless multipart or path ends in `/agent/chat`.
5. `corsFromEnv` on all paths (`core/cors.ts:14-16`): calls `getConfig` on every request. CORS is off in production (`wrangler.jsonc:24`, `CORS_ORIGINS: ""`).
6. `onError` and `notFound` (`core/errors.ts:117-144`).

**Mounts (`app.ts:47-85`)**: `/`, `/static/email/*` (301), `/media` (`features/media/routes.ts`), `/pay` (`features/reminders/pay.ts`) at root. Everything else under `/api/v1` via `app.basePath`, one router per feature. `emailRoutes` is mounted at the `/api/v1` root (app.ts:85).

**Auth (`core/auth.ts`, `features/auth/*`)**
- Access token: HS256 JWT, 1 h (`features/auth/service.ts:12`). Verified by `jwtVerify` with `algorithms:['HS256']`, issuer, audience and required claims (`core/auth.ts:31-52`). The alg header is checked first (core/auth.ts:34-38).
- `requireAuth` (`core/auth.ts:58-83`) is stateless. It does not read `auth_sessions`, so `sid` is only used for local sign-out.
- Google sign-in: ID token verified against Google JWKS, RS256 only, issuer and audience checked, `email_verified` required (`features/auth/service.ts:33-53`). First sign-in links to the oldest account with the same email (service.ts:123-130; `repository.ts:22-30`).
- Refresh: 32 random bytes, stored as SHA-256 (service.ts:61-81). Rotation is a compare-and-set in one D1 batch (`repository.ts:88-104`). Reuse outside a 30 s grace window revokes the whole family (service.ts:164-187).
- Sign-out (service.ts:203-216): `global` revokes every session of the user; `local` revokes one session, scoped by `user_id` (`repository.ts:123-133`).

**Config and secrets (`core/env.ts`)**: one zod schema (lines 48-95), parsed once per isolate and cached in a WeakMap (248-259). Secrets are optional and declared in `SecretBindings` (9-21). A missing secret makes that feature return 503. An invalid value throws `ConfigError`, which becomes a 500 (`core/errors.ts:136-141`).

**Errors and logs**: domain errors extend `AppError` (`core/errors.ts:14-31`) and map to `{detail, code?}`. Unhandled errors return `{detail:"Internal error", request_id}` with status 500 (errors.ts:141). Logs are one JSON line each via `console` (`core/logging.ts:22-29`).

**Realtime**: `GET /api/v1/realtime` verifies the bearer token from `Authorization` or from a `bearer.<token>` subprotocol (`features/realtime/routes.ts:19-45`). It then forwards the upgrade to `USER_HUB.idFromName(userId)` with `x-dime-exp` set by the Worker (`routes.ts:43-45`). The Durable Object (`user-hub.ts:29-97`) uses the hibernation API. Events are sent via `publishChanges` (`features/realtime/publish.ts:9-21`), run through `waitUntil` for HTTP requests (`core/background.ts:11-22`).

**Media**: R2 binding `MEDIA`. `/media/*` (`features/media/routes.ts:34-74`) serves public `avatars/` and HMAC-signed `receipts/` and `voice_inputs/`. The signature covers `key\nexp` (`features/media/storage.ts:40,54-66`). Keys are validated (`features/media/refs.ts:20-24`).

**Updates**: self-hosted expo-updates protocol v1 (`features/updates/routes.ts:66-126`). The Worker reads a pointer and precomputed bytes from R2 and never signs. The app checks the signature against `frontend/certs/certificate.pem` (`frontend/app.json:133`).

**Email and jobs**: digest fan-out to `EMAIL_QUEUE`; consumer acks or retries by error class (`features/email/consumer.ts:57-87`). Brevo sends are never retried (`features/email/brevo.ts`). The ingest queue (`dime-ingest`, max_concurrency 2) has a recovery sweep every 5 min (`features/ingest/sweep.ts:34-79`) and an hourly purge (`features/jobs/purge.ts:49-107`).

**Public pay page**: `GET /pay` (`features/reminders/pay.ts:162-181`). Strict allow-list parsing, escaped HTML, CSP `default-src 'none'`, no-store, rate-limited.

**Data**: D1 binding `DB` (`wrangler.jsonc:94-96`). Migrations `api/migrations/0001..0020` (hand-written SQL, no ORM, `core/db.ts:1-9`). CI applies them with `d1 migrations apply --remote` (`deploy-api.yml:60-67`).

**Deploy**: `push` to main, CI success, then `workflow_run` deploy job (`.github/workflows/deploy-api.yml:13-18,31-33`). Steps: migrations, then `wrangler deploy`, then smoke tests (health plus a bogus bearer must get 401; `deploy-api.yml:77-90`).

**Tests**: Vitest with `@cloudflare/vitest-pool-workers` (`api/package.json:29`). Around 70 files in `api/test/`, including `auth.test.ts`, `media.test.ts`, `updates.test.ts`, `realtime.test.ts`, `core.test.ts`. CI runs `npm test` in `api/` (`ci.yml:41`).

**Checked and found sound**
- JWT alg confusion is blocked: HS256 only, `none` rejected (`core/auth.ts:38,44`). Google tokens are RS256 only (`features/auth/service.ts:40`).
- Constant-time compares: `safeEqual` hashes both sides (`core/crypto.ts:11-23`) for the cron secret (`features/email/routes.ts:37`) and unsubscribe HMAC (`features/email/tokens.ts:53`). Media uses `crypto.subtle.verify` (`features/media/storage.ts:57`).
- Refresh tokens are never stored in clear and rotation is race-safe (`repository.ts:88-104`).
- Sign-out cannot revoke another user's session (`repository.ts:123-130`; test `auth.test.ts:308`).
- SSRF allow-list for avatar URLs: https only, allow-listed host, no credentials, redirects not followed, size-capped (`features/profile-avatar/fetch.ts:13-32,47-50,74-95`).
- Pay page escapes all output and sends a strict CSP (`reminders/pay.ts:113-159`).
- Per-user scoping on the job and idempotency lookups (`jobs/repository.ts:81-87`; `ingest/routes.ts:155-159`).

---

## 2. Route inventory (auth and rate limit per route)

Limiter key is the user id when authenticated, else `CF-Connecting-IP` (`core/rate-limit.ts:20`). `WRITE` is 60/min, `AI` is 10/min (`wrangler.jsonc:120-123`).

**Root and unauthenticated**
| Route | Auth | Limiter | Ref |
|---|---|---|---|
| GET / | none | none | app.ts:47 |
| GET /static/email/* | none | none (301) | app.ts:51 |
| GET, HEAD /media/* | none for `avatars/`; `exp`+`sig` for receipts and voice | **none** | media/routes.ts:34 |
| other methods /media/* | none | 405 | media/routes.ts:76 |
| GET /pay | none | WRITE | reminders/pay.ts:162 |

**`/api/v1`, public or self-authenticated**
| Route | Auth | Limiter | Ref |
|---|---|---|---|
| GET /health | none | none | health/routes.ts:5 |
| POST /auth/google | none | WRITE | auth/routes.ts:15 |
| POST /auth/refresh | none | WRITE | auth/routes.ts:20 |
| POST /auth/sign-out | Bearer | WRITE | auth/routes.ts:25 |
| GET /updates/manifest | none (signed content) | WRITE | updates/routes.ts:66 |
| GET /updates/assets/:hash | none (content-addressed) | **none** | updates/routes.ts:112 |
| GET /realtime (WS) | Bearer in header or subprotocol, checked in route | **none** | realtime/routes.ts:31 |
| GET /email/unsubscribe | HMAC token (90 d) | **none** | email/routes.ts:27 |
| POST /internal/email/run | `X-Email-Cron-Secret` | **none** | email/routes.ts:47 |
| POST /internal/reports/run | `X-Email-Cron-Secret` | **none** | email/routes.ts:65 |

**`/api/v1`, Bearer required** (every router calls `use(requireAuth)` unless noted)
| Route | Limiter | Ref |
|---|---|---|
| GET /me (side effects: welcome email, email persist) | **none** | user-profile/routes.ts:18 |
| PUT /me/profile | WRITE | user-profile/routes.ts:29 |
| GET /me/settings | **none** | user-settings/routes.ts:20 |
| PATCH /me/settings | WRITE | user-settings/routes.ts:22 |
| PUT, DELETE /me/push-token | WRITE | push-tokens/routes.ts:16,23 |
| GET /me/onboarding-progress | **none** | onboarding/routes.ts:13 |
| POST /profile/avatar (multipart, 5 MB + envelope) | WRITE | profile-avatar/routes.ts:22-25 |
| POST /profile/avatar/from-url | WRITE | profile-avatar/routes.ts:50 |
| GET /categories | **none** | categories/routes.ts:18 |
| POST /categories; PATCH /categories/:id; DELETE /categories/:id | WRITE | categories/routes.ts:22,26,37 |
| GET /categories/:id/delete-impact | **none** | categories/routes.ts:33 |
| GET /brands/search | **none** | brands/routes.ts:15 |
| GET /payees/suggestions | **none** | brands/routes.ts:25 |
| GET /budget; GET /budget/categories | **none** | budgets/routes.ts:19,28 |
| PATCH /budget; PUT and DELETE /budget/categories/:categoryId | WRITE | budgets/routes.ts:24,30,46 |
| GET /notifications; GET /notifications/unread-count | **none** | notifications/routes.ts:16,20 |
| PATCH /notifications/:id/read; DELETE /notifications/:id | WRITE | notifications/routes.ts:22,26 |
| GET /transactions, /home, /month-summary, /month-insights, /scheduled | **none** | transactions/routes.ts:52-82 |
| GET /transactions/:id, /:id/offsets, /:id/payback-candidates | **none** | transactions/routes.ts:86-94 |
| POST /transactions | WRITE | transactions/routes.ts:104 |
| PATCH /transactions/:id; DELETE /transactions/:id; POST /transactions/:id/restore | WRITE | transactions/routes.ts:178,194,200 |
| POST /transactions/offsets; DELETE /transactions/offsets/:id | WRITE | transactions/routes.ts:65,69 |
| POST /transactions/receipt (multipart, 10 MB) | WRITE + AI | ingest/routes.ts:77-81 |
| POST /transactions/voice (multipart, 15 MB) | WRITE + AI | ingest/routes.ts:110-114 |
| GET /ingest/jobs/:id (polled; no limiter on purpose) | **none** | ingest/routes.ts:145-146,155 |
| GET /recurring; GET /recurring/month | **none** | recurring/routes.ts:36,41 |
| POST /recurring; POST /:id/link; PATCH /:id; DELETE /:id | WRITE | recurring/routes.ts:46-59 |
| GET /reminders | **none** | reminders/routes.ts:16 |
| POST /reminders; PATCH /:id; DELETE /:id; POST /:id/complete; POST /:id/skip | WRITE | reminders/routes.ts:20-37 |
| GET /reports; GET /reports/:period | **none** | reports/routes.ts:16,18 |
| POST /reports/:period/viewed | WRITE | reports/routes.ts:22 |
| GET /limits | **none** | limits/routes.ts:14 |
| POST /feedback | WRITE | user-feedback/routes.ts:16 |
| POST /agent/chat (1 MB body cap) | AI | agent/routes.ts:65-66 |
| POST /agent/feedback (16 KB body cap) | WRITE | agent/routes.ts:147 |

Count: 26 authenticated GET routes have no limiter. Those are the reads listed above with **none**. Every authenticated write (POST, PUT, PATCH, DELETE) has WRITE, except `/agent/chat`, which has AI.

---

## 3. Findings

Status: CONFIRMED = seen in code at the cited line. SUSPECTED = needs a runtime, dashboard or docs check.

| ID | Priority | Status | File:line | Why | Fix |
|---|---|---|---|---|---|
| F-01 | High | CONFIRMED | core/cors.ts:15; core/env.ts:251-254; app.ts:43 | `corsFromEnv` runs on every request and calls `getConfig`. One invalid value (a bad secret put, or a bad var) turns every route into a 500, including `/`, `/media`, `/pay` and `/api/v1/health`. The deploy smoke test only runs for deploys, not for `wrangler secret put`. | Validate config once and cache a status. Do not let CORS throw. Make `/health` report config status without throwing. Run the smoke test after any secret change. |
| F-02 | Medium | CONFIRMED (by design, tested) | core/auth.ts:58-83; features/auth/service.ts:203-216; test/auth.test.ts:321 | Access tokens are stateless. Sign-out, global sign-out and refresh-reuse family revocation do not stop an access token for up to 1 h. Open realtime sockets also live until `exp`. | Accept and document, or keep a short revocation list keyed by `sid` for the access TTL, or drop the access TTL to 15 min. |
| F-03 | Medium | CONFIRMED | core/env.ts:48-52,85,91; core/auth.ts:19-23; docs DEPLOY.md:77-91 | No minimum length or entropy check on `AUTH_JWT_SECRET`, `MEDIA_URL_SECRET`, `AGENT_MEMORY_SECRET`, `EMAIL_UNSUBSCRIBE_SECRET`, `EMAIL_CRON_SECRET`. A short HS256 key can be brute-forced from any issued JWT. A short media key can be brute-forced from any signed URL. | zod `min(32)` on each, and reject values that look like placeholders. |
| F-04 | Medium | CONFIRMED | core/body-limit.ts:37-41 | Multipart requests skip the global JSON cap on every route, not only upload routes. A JSON route that receives multipart buffers the whole body before failing (`validate('json')` reads it). Only the platform request-size limit bounds it (value not verified here). The test at core.test.ts:216 covers Content-Length only. | Skip the global cap only for routes that opt in, or cap multipart too. Add a test for multipart on a JSON route. |
| F-05 | Medium | SUSPECTED | features/auth/service.ts:123-130; features/auth/repository.ts:22-30 | First Google sign-in links to the oldest account with the same email. Safe while Google `email_verified` holds, but a recycled Workspace address would open an old account. | Link only on identical `sub`, or require an explicit link step. At least document the trust decision. |
| F-06 | Medium | CONFIRMED | wrangler.jsonc:20; features/media/routes.ts:53; features/media/storage.ts:61-66 | Receipt and voice links are valid for 6 h (`SIGNED_URL_TTL_SECONDS`), are not bound to a user or session, and are cached `private` for the full TTL. Anyone holding a link can read the receipt or voice note for 6 h. | Shorten the TTL to minutes (the app re-reads transactions for fresh links), or bind the link to a session. |
| F-07 | Medium | CONFIRMED | .github/workflows/deploy-api.yml:31-33,36-39 | `workflow_dispatch` deploys whatever ref is selected to production. The deploy job has no `environment:` with required reviewers. | Restrict deploy to `refs/heads/main`. Add a protected GitHub environment with required reviewers. |
| F-08 | Medium | CONFIRMED | .github/workflows/deploy-api.yml:60-76; api/DEPLOY.md:158 | Migrations are applied before `wrangler deploy`. If the deploy fails, the schema is ahead of the code. `wrangler rollback` does not revert D1. No Time Travel bookmark is recorded before the migration. | Add a step that prints `wrangler d1 time-travel info DB` before migrations. Keep migrations additive, and add a check that old code still works on the new schema. |
| F-09 | Medium | CONFIRMED | api/wrangler.jsonc:16; deploy-api.yml:13-18 | One environment (production). Every merge to main changes prod config and schema directly. No staging D1 or Worker. | Add a staging environment (wrangler `env.staging` with its own D1, R2 and queues), or at least preview deploys. |
| F-10 | Medium | CONFIRMED (docs); SUSPECTED (retention) | api/DEPLOY.md:160-167; docs/rewrite/GO-LIVE.md:68 | R2 receipts and avatars have no versioning or backup. D1 relies on Time Travel (documented as 30 days, Paid plan). Nothing exports D1 on a schedule. Time Travel retention could not be checked here. | Schedule a D1 export to R2 (or a second bucket), and enable an R2 lifecycle or replication for `receipts/` and `voice_inputs/`. Verify the Time Travel window in the dashboard. |
| F-11 | Medium | SUSPECTED | api/wrangler.jsonc:8; core/request-id.ts:24-29 | The app logs only the path. Platform request logs (observability on) may still capture full URLs, including `sig=` on `/media`, `token=` on `/email/unsubscribe` and `pa`, `pn`, `am` on `/pay`. | Check Workers Logs settings. Redact or disable query capture if possible. Keep TTLs short (see F-06). |
| F-12 | Medium | SUSPECTED | core/http.ts:99-101; features/ai/http.ts:14; features/ai/workers-ai.ts:49; features/email/brevo.ts:82; features/profile-avatar/fetch.ts:54,69 | Upstream error bodies are logged (first 500 chars). A Brevo or DeepSeek error can echo a recipient address or user text. The avatar fetch logs the full URL. | Log status and provider error code only, not the body. Strip query strings from logged URLs. |
| F-13 | Low | CONFIRMED | agent/routes.ts:116,138; email/consumer.ts:39,43,79,83; realtime/publish.ts:14; ingest/consumer.ts:89; reports/service.ts:139; email/service.ts:119; user-profile/service.ts:48; profile-avatar/repository.ts:20,29 | Raw user ids go into logs. `agent/service.ts:135` hashes the id with `hashId`, so the practice is inconsistent. User ids are pseudonymous, so this is Low. | Use `hashId` in every log that carries a user id. |
| F-14 | Low | CONFIRMED | email/routes.ts:47,65; email/routes.ts:33-39; core/env.ts:91 | The two `/internal` cron endpoints have no limiter. The secret has no minimum length (see F-03). Each call enqueues one message per opted-in user. | Add a limiter, and fix F-03. |
| F-15 | Low | CONFIRMED | core/auth.ts:20; features/auth/service.ts:34 | Unauthenticated clients get 503 messages that name the missing variable (`missing AUTH_JWT_SECRET`, `missing GOOGLE_WEB_CLIENT_ID`). | Return a generic message. Keep the detail in logs. |
| F-16 | Low | CONFIRMED | user-profile/routes.ts:18-27; user-profile/service.ts:37-48 | `GET /me` has side effects (sends the welcome email, persists `email` from the token) and no limiter. | Move side effects to a POST, or limit the route. |
| F-17 | Low | CONFIRMED | see section 2 (26 GET routes); media/routes.ts:34; updates/routes.ts:112; email/routes.ts:27; realtime/routes.ts:31 | Rate-limit gaps. Reads are not limited (cost and D1 rows-read only). `/media` (R2 operations per miss), `/updates/assets`, `/email/unsubscribe` and `/realtime` (unlimited sockets) are not limited. | Add a read limiter with a higher ceiling. Limit `/media` and `/realtime` per IP. |
| F-18 | Low | CONFIRMED | core/rate-limit.ts:20,24-26 | Requests with no `CF-Connecting-IP` share one `anonymous` bucket. A limiter error fails open. | Fail closed on auth routes, or log and alert on `rate_limit_unavailable`. |
| F-19 | Low | CONFIRMED | features/realtime/user-hub.ts:43-44,53-68,87-96 | Expired socket tokens are closed only on the next message or broadcast. No cap on sockets per user, so one user can hold many. | Use a DO `alarm()` at `exp` to close each socket. Cap sockets per hub. |
| F-20 | Low | CONFIRMED | features/auth/service.ts:13,79,191-197 | Each rotation sets a new 60-day expiry, so an active device stays signed in forever. No absolute session lifetime. | Carry an absolute `family_expires_at` on the family and stop rotation past it. |
| F-21 | Low | CONFIRMED (documented) | features/auth/service.ts:14-15,158-186 | A token stolen and replayed within 30 s gets a live session. Accepted trade-off in the code comment. | Keep, or shorten the grace window. |
| F-22 | Low | CONFIRMED (documented) | features/auth/service.ts:166-167; jobs/purge.ts:30 | Purge deletes revoked session rows after 7 days. A replay after that gets 401 without revoking the family. | Keep, or retain the family record longer. |
| F-23 | Low | CONFIRMED | features/jobs/idempotency.ts:13 | An `Idempotency-Key` reused with a different payload replays the first response. Documented gap. | Store a hash of the request body with the key and return 422 on mismatch. |
| F-24 | Low | CONFIRMED | features/health/routes.ts:5; .github/workflows/deploy-api.yml:82-90 | Health is shallow: no D1 or config check. The smoke test checks only that a bogus bearer gets 401. | Add a deep check (D1 `SELECT 1` and config status), restricted or cheap. |
| F-25 | Low | CONFIRMED | features/agent/routes.ts:19 | Error envelope differs: the agent returns `{error}`, the rest of the API returns `{detail}`. Media and pay build their own. | Use one error shape, or document the agent exception. |
| F-26 | Low | CONFIRMED | core/etag.ts:42 | Every 200 JSON GET under `/api/v1` is cloned and fully buffered to hash it. This adds CPU and memory on large lists. | Drop the ETag on large responses, or hash only responses under a size limit. |
| F-27 | Low | SUSPECTED | index.ts:36-46; features/transactions/backfill.ts:33-36,35 | Five jobs share one scheduled invocation and its 30 s CPU cap (`wrangler.jsonc:10`). The backfill calls `resolveUserTimezone` once per user per tick. Subrequest and CPU headroom are unmeasured. A failure in one job fails the invocation with no per-job retry. | Split the crons, measure with `wrangler tail`, and log per-job timings. |
| F-28 | Low | SUSPECTED | features/ingest/routes.ts:62,99,132; features/profile-avatar/routes.ts:32 | Uploads are read fully into memory (`formData()`, `parseBody()`), then copied with `arrayBuffer()`. Concurrent uploads on one isolate multiply the memory. | Stream to R2, or cap concurrency per isolate. |
| F-29 | Low | CONFIRMED | features/reminders/repository.ts:247-249 | `deletePayment` deletes by id only. No caller today, but it is a latent IDOR if wired to a route. | Delete it, or scope by `user_id`. |
| F-30 | Low | CONFIRMED | core/env.ts:92 | `EMAIL_PUBLIC_BASE_URL` defaults to `http://127.0.0.1:8787`. If the var is removed, unsubscribe and media links break silently. | Remove the default in production, or fail at startup when it is missing. |
| F-31 | Low | CONFIRMED | .github/workflows/deploy-api.yml:36,40,61,70; ci.yml:14-15; deploy-api.yml:66,75 | Actions are pinned to tags, not SHAs. `wrangler-action` uses `wranglerVersion: "4"` (floating), not the version in `api/package-lock.json`. No secret scanning in CI. | Pin actions by SHA. Pin the wrangler version to the lockfile. Add gitleaks. |
| F-32 | Low | CONFIRMED | git ls-files (no dependabot, renovate or SECURITY.md) | No automated dependency updates or security policy tracked. | Add Dependabot and a SECURITY.md. |
| F-33 | Low | SUSPECTED | api/.dev.vars.example; git history commits ae7db91, 33bb247, 8f2f5f1 | Secret-named keys appear in past versions of the example file. Current values are low-entropy and placeholder-looking (values not printed). Not proof of a leak. | Confirm none of those values was ever used in production. Rotate if any was. |
| F-34 | Low | CONFIRMED | frontend/google-services.json (tracked since commit c48fae8) | A Firebase API key is committed. Value not printed. Client keys are public by design, but they must be restricted in the Google Cloud console. | Restrict the key to the Android package name and SHA-1. |
| F-35 | Info | CONFIRMED | .gitignore:86; api/.gitignore:3-5; `git log --all` | Local-only key material exists in `C:\Dime\keys\` (release keystore, OTA private key, Firebase admin SDK json, `credentials.json`) and `api/.dev.vars`. All are ignored and absent from history. Each is a single copy. | Keep an encrypted offline backup. `docs/RELEASE.md:17` already warns that losing the OTA key forces a new APK. |
| F-36 | Info | CONFIRMED | frontend/certs/certificate.pem | Public certificate only (one `BEGIN CERTIFICATE` block, no private-key marker). Intentional, used by app.json:133. Not a secret. | None. |

No Critical findings were confirmed.

---

## 4. Secrets

- Tracked and sensitive: none found. `git ls-files` shows no `.env`, `.dev.vars`, `keys/`, `*.pem` private key, `*.jks`, `adminsdk` json or `credentials.json`. The git log search for those names found only the public certificate and `google-services.json`.
- Secret-shaped assignments in history: `api/.dev.vars.example` in ae7db91, 33bb247 and 8f2f5f1 (F-33). No `sk-` tokens or PEM private-key blocks in history.
- Runtime secrets: set with `wrangler secret put` (`api/DEPLOY.md:73-91`). GitHub secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (`deploy-api.yml:6-8`), plus `EVAL_BASE_URL`, `EVAL_JWT_SECRET` or `EVAL_ACCESS_TOKEN` (`agent-evals.yml:42-44`).
- `EVAL_JWT_SECRET` is documented as the non-prod Worker's key (`agent-evals.yml:9-12`). If that Worker shares the production `AUTH_JWT_SECRET`, CI holds the prod signing key. Verify they differ.
- Client-visible values: `GOOGLE_WEB_CLIENT_ID` in `wrangler.jsonc:19` is public by design. `frontend/.env.example` holds only `EXPO_PUBLIC_*` placeholders.
- Rotation: `AUTH_JWT_SECRET` rotation invalidates access tokens only, and `MEDIA_URL_SECRET` rotation invalidates links in flight (`DEPLOY.md:77-78`). No rotation runbook for the others.

---

## 5. Environment separation, deploy, rollback, backup

- Environments: one (production), `wrangler.jsonc:16`. No `env` blocks (grep count 0). The eval Worker in `agent-evals.yml:3-4` is an ad hoc non-prod Worker, not a configured environment.
- Deploy path: CI success on main, then migrations, deploy, smoke test (`deploy-api.yml:13-90`). The concurrency group prevents overlapping deploys (`deploy-api.yml:24-26`).
- Rollback: `npx wrangler rollback` restores code and vars, not secrets changed since, not queue messages, not D1 (`DEPLOY.md:147-158`). Migrations are not rolled back.
- DB backup: D1 Time Travel documented (`DEPLOY.md:160-167`). No scheduled export. R2 is not versioned (`DEPLOY.md:167`).

---

## 6. Workers limits

- CPU: `limits.cpu_ms: 30000` (`wrangler.jsonc:10`). Each cron tick has five jobs in one invocation (F-27).
- Subrequests: the ingest pipeline and the digest make external calls (DeepSeek, Brevo, Workers AI, D1). Exact accounting for D1, R2 and Workers AI bindings was not verified (see Unknowns).
- `waitUntil`: `core/background.ts:11-22` is used for realtime broadcasts (`features/realtime/publish.ts:19-21`), budget alerts (`notifications/budget-alerts.ts:282-284`), agent usage and refunds (`features/agent/routes.ts:101-134`), and welcome email (`user-profile/routes.ts:31-33`). Failures are logged and swallowed (background.ts:12-14).
- Memory: in-memory uploads (F-28). Etag buffering (F-26).
- Queue batching: `sendBatch` is chunked to 100 (`ingest/queue.ts:4-20`, `email/queue-fanout.ts:3-41`).

---

## 7. Unknowns and gaps

- Context7 was not loaded in this session (no ToolSearch tool), so Workers limits (request body max, D1 and R2 subrequest accounting, memory) and the Time Travel retention window are not checked against current docs.
- Hono `bodyLimit` behaviour for chunked bodies is taken from the code comment (`core/body-limit.ts:11`), not from the library docs.
- `wrangler-action` behaviour with `wranglerVersion: "4"` versus the lockfile is not verified (F-31).
- Workers Logs query-string capture is not verified (F-11).
- Production secret values and whether any historical placeholder was ever set in production: not checkable from the repo (F-33).
- No dependency vulnerability scan was run (`npm audit` would need network and is out of read-only scope).
- The code graph (`graphify`) was not used. The repo has about 1,475 tracked files, and building the graph writes cache files, which is outside read-only scope. Grep and Read were used instead.
- No runtime or test execution. Route inventory is from static reading of routers and `use()` calls; sub-router mount paths were inferred from `app.ts`.
- Repository-level tenant scoping (every SQL `WHERE` by `user_id`) was spot-checked, not audited line by line. Only `reminders/repository.ts:247-249` surfaced as unscoped.
