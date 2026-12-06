# Dime AI audit: discovery report (read-only)

Date: 2026-12-05. Repo: `C:\Dime`. Scope: `api/src/features/{ai,ingest,agent}`, `api/evals`, `docs/rewrite/agent-v2.md`, frontend agent and capture UI.
No repo file was changed. No tests, builds or migrations were run. Line numbers are as read on `main`.

## Flows

### A. Receipt and voice capture (ingest)

1. Client `POST /api/v1/transactions/receipt|voice` with `Idempotency-Key`: `frontend/src/features/transactions/api/submitTransactionApi.ts:41, 173, 375, 385`.
2. Route: `api/src/features/ingest/routes.ts:77-107` (receipt), `:110-141` (voice). Rate limits WRITE and AI (`:79-80`, `:112-113`); body limit (`:81`, `:114`); query validation (`:82`, `:115`). Key parsed (`:86`, `:119`). Replay of a known key answered before any upload (`:89-90`, `:121-122`). Size cap (`:68`). Magic-byte sniff (`:95-96`); CAF refused for voice (`:129`).
3. `captured_at` bounds: `ingest/schemas.ts:31-41` (max 30 days old, 5 min future slack).
4. Accept: `ingest/service.ts:51-93`. Order: `claimUpload` (`ai/neuron-cap.ts:152-168`: global neuron read `:161`, per-user atomic claim `:165`) → R2 put (`service.ts:58`) → insert `pending` job holding only the object path (`:72-81`) → enqueue (`:88`). Enqueue failure is swallowed (`ingest/queue.ts:23-26`); the sweep recovers it.
5. Consumer: `ingest/consumer.ts:110-164`. `claimJob` pending → processing with attempts+1 (`jobs/repository.ts:142-162`). Pipeline (`:135`). `markDone` with two tries (`:143-162`), then ack (`:163`). Transient failure: `releaseJob` and retry after 5/10/30 s (`:172-181`). Otherwise `markFailed` and notify (`:184-190`). DLQ: `:212-233` (`failIfUnfinished`).
6. Pipeline: `ingest/pipeline.ts:180-233`. Re-run guard: a row with `payment_hash = job:<id>` short-circuits (`:196-197`). Assert daily limit (`:219`, `:227`). OCR: `ai/service.ts:21-29` → `ai/workers-ai.ts:84-115` (Llama 4 Scout) or Whisper (`:121-137`). Parse: `ai/deepseek.ts:68-95` (chain from `AI_PARSE_FALLBACK`, `json_object` mode `:43`) → `parse-output.ts:179-244` (zod: amount >0 and ≤ 1 crore, `transactions/schemas.ts:122`; currency kept as given; category whitelisted `:113-123`; future or pre-2000 dates dropped `:227`; `kind` model-chosen `:224-225`; confidence 0-1 `:85`).
7. Finish: `pipeline.ts:118-173`. Non-INR → review, no row (`:121`). Confidence below 0.6 → row saved with `needs_review` (`:122`, `:156`). `createTransaction` (`transactions/service.ts:462-545`) keyed on `job:<id>` (`pipeline.ts:154`; unique partial index `migrations/0017_money_model.sql:108-109`). Duplicate heuristic flags `needs_review` and does not block (`transactions/service.ts:502-525`). Auto-notification (`pipeline.ts:164-168`).
8. Sweep: `ingest/sweep.ts:34-64`, cron `*/5` (`:13`). Re-sends `pending` jobs older than 10 min (`:48`). Requeues stale `processing` jobs (`:18`, `:51`). Limit 50 per kind (`:20`).

### B. Agent turn (SQL agent)

1. `agent/routes.ts:65`: `requireAuth`, AI_LIMITER (10/min per user, `wrangler.jsonc:122`), 1 MB body (`:46`), zod (`agent/schemas.ts:12-20`: content ≤4000; history items ≤8000 but no item-count cap).
2. Refusal: kill switch and per-user token budget, read-then-run (`routes.ts:50-58`). Question claimed atomically, 5/day (`agent/usage.ts:39-55`, `routes.ts:84`). Refund on any error (`routes.ts:101`, `:114`, `:137`). Client disconnect aborts the turn (`routes.ts:125`).
3. `agent/service.ts:128-186`: 25 s deadline (`:149-150`); memory token verified (`:161`, `memory.ts:69-92`); pre-pass; clarification short-circuit (`:188-191`).
4. Loop: model call with fallback model only if ≥4 s remain (`:199-233`, `:41`). Max 6 tool steps (`:293-305`). At most 3 parallel tools (`:236-290`).
5. Client: `agent/llm.ts:189-260`. The full message list, including tool rows, goes to DeepSeek (`:198-200`). `max_tokens` 1200 (`:70`, `:203`). Timeout per call (`:196`). `finish_reason` parsed (`:111`, `:251`) but never read outside `llm.ts` (grep). Usage added only after a successful call (`service.ts:224`).
6. Tools: `agent/tools.ts:155-279`. `run_sql` ≤12 per turn (`:73`, `:161`), through `runGuardedSql` (default wiring `agent/queries.ts:31-41`). Shown rows capped at 50 and 6000 chars (`:75-76`, `:144-153`). `find_entities` (`:191-207`). `link_transactions` checks ownership (`:209-253`, `queries.ts:19-29`). `show_chart` built from rows (`:255-279`).
7. SQL guard: `agent/sql-guard.ts`. Lexer (`:129-183`) rejects bind params, NUL and unterminated quotes. Forbidden words (`:190-193`), names and prefixes (`:196-199`). One statement, balanced parentheses, CTE-name shadow check (`:209-271`). Wrapper (`:285-288`): views bound to `?1` (`:79-87`), then empty shadows for every other table (`:39-69`, `:86`). Run under a 3 s race (`:336-363`); `LIMIT 201` (`:287`); 200 rows kept (`:26`).
8. Verification: `agent/verify.ts:78-85`. Allowed figures are the shown rows plus the question's numbers (`service.ts:326`). One regeneration (`:343-353`). Else deterministic template (`agent/fallback.ts:27-34`).
9. Accounting: `routes.ts:101-106`, `:119`, `:141` (recorded in finally, via `defer`).
10. Memory: HMAC-SHA256, 24 h TTL, user-bound (`memory.ts:14`, `:54-92`; `service.ts:172`).

### C. Frontend

- Deep link: `frontend/src/features/agent/components/AgentChatOverlay.tsx:257` → `utils/agentDeepLink.ts` (typed params, in-app navigation). No WebView or external URL.
- Answers render as plain text (`AgentMessageRenderer.tsx`; no HTML rendering).
- Capture: `frontend/src/features/widgetActions/utils/pollIngestJob.ts:40-42` handles `needs_review`. Old clients get `failed` (`api/src/features/ingest/routes.ts:162-168`).

### D. Controls that hold (checked)

- SQL scoping: the model cannot name a raw table (shadow CTEs; `test/agent-sql-guard.test.ts:153-156` enforces coverage). No views exist in migrations (grep), and `tz_fixed_offsets` and `notifications_new` are dropped or renamed.
- Model output is zod-validated before any write (`parse-output.ts:65-87`, `:207-221`). Category ids are derived server-side (`:195-202`).
- Payment-hash idempotency for captures (`pipeline.ts:154`, `:196-197`; `transactions/repository.ts:130-137`).
- Per-user atomic claims (usage.ts:39-55; neuron-cap.ts:116-128). Global Workers AI cap at 8000 neurons (`env.ts:69`).

## Findings

Priority: Critical, High, Medium, Low. Status: CONFIRMED (code path read) or SUSPECTED (needs a test or a runtime check).

| ID | Pri | Status | Location | Why | Fix |
|---|---|---|---|---|---|
| AI-01 | High | CONFIRMED | `agent/service.ts:224`; `agent/routes.ts:101`, `:114`, `:125`, `:137` | Usage is added only after a model call succeeds. A client that disconnects mid-call aborts it, and the question is refunded. Tokens sent to DeepSeek are neither charged to the budget nor counted against the 5-a-day cap. Bounded only by the 10/min limiter, so up to about 14k unrecorded calls a day per account. | Charge a reserved estimate before each call and reconcile after. Refund only for failures before any model call. |
| AI-02 | High | CONFIRMED (absence) | `agent/routes.ts:50-58`; `core/env.ts:83` | No global DeepSeek spend cap. The only daily caps are per user, and the global cap covers Workers AI neurons only (`ai/neuron-cap.ts`). Spend grows with account count. | Add a global daily token or cost counter, like `ai_usage`, that fails closed. |
| AI-03 | High | CONFIRMED (data flow); legal SUSPECTED | `agent/llm.ts:200`; `agent/prompts.ts:95-98`; `ai/deepseek.ts:41`; `ai/workers-ai.ts:96` | Transaction rows (counterparty names, amounts, dates, categories), receipt OCR text and voice transcripts go to DeepSeek. Receipt images go to Cloudflare Workers AI. No privacy or consent text exists in the repo. `research_notes/.../android_and_india_considerations.md:74` cites DPDP consent notices (notified Nov 2025, enforceable about May 2027). | Add in-app disclosure and consent. Minimise what is sent (aggregate in SQL, pseudonymise payee names). Confirm DeepSeek's processing location and terms. Legal review. |
| AI-04 | High | CONFIRMED | `ingest/pipeline.ts:121`, `:156-172`; `transactions/service.ts:525`; `transactions/ledger.ts` (no `needs_review` reference) | Parsed receipts and voice notes are saved directly, with no confirmation step. Low confidence (below 0.6) and duplicate-flagged rows are saved and still counted in every total. A wrong amount or a model-chosen `kind` (`transfer`, `payback`, `income`) changes spend and budgets silently. | Exclude `needs_review` rows from ledger totals until the user confirms, or hold low-confidence captures for review before posting. |
| AI-05 | Medium | CONFIRMED (absence) | `ai/parse-output.ts:207-218`; `ai/pipeline.ts` (no cross-check) | The model's amount is not checked against the OCR or transcript text. A hallucinated or misread total is posted if it passes the zod bounds. | For receipts, require the amount string to appear in the OCR text, or flag for review. For voice, flag numbers that are absent from the transcript. |
| AI-06 | Medium | CONFIRMED | `ai/prompts.ts:111-113`, `:137-139` | OCR and transcript text is wrapped in `---` with no "treat as data" instruction, unlike the agent prompt (`agent/prompts.ts:32`). Injected text can set amount, type, kind or date on a saved record. Scope is the user's own data; no cross-user path, because SQL is user-scoped. | Add explicit data-only instructions. Route injected or inconsistent output to `needs_review`. |
| AI-07 | Medium | CONFIRMED | `agent/prompts.ts:95-98` | `wrapToolResult` uses `JSON.stringify`, which does not escape `<` or `/`. A payee name containing `</data>` (from a receipt, up to 120 chars, `parse-output.ts:66`) closes the wrapper, and the text after it reaches the model as if it were instruction. The model's own system prompt says `<data>` is data (`prompts.ts:32`). | Escape `<` and `>` in the JSON (for example `\u003c`) before wrapping. |
| AI-08 | Medium | CONFIRMED | `agent/service.ts:326`; `agent/verify.ts:56-63`, `:41-42` | Grounding is weaker than documented. (a) `numbersIn` takes every digit run inside string cells, so dates, timestamps, UUIDs and payee names count as "shown", and a hallucinated amount can match a fragment of an id. (b) Numbers under 1000 with no ₹, Rs, comma, % or k are never checked, so "You spent 850" passes. | Allow only numeric cells. Match full numeric tokens, not fragments of strings. Check every money-like figure, including those under 1000. |
| AI-09 | Medium | CONFIRMED | `agent/llm.ts:70`, `:111`, `:203`, `:251`; no reader in `agent/service.ts` | A truncated answer (`finish_reason: length` at 1200 tokens) is accepted if its figures verify. Truncated tool-call JSON is caught later as a `ToolArgError`, so only the final answer is affected. | Treat `finish_reason: length` as a failed draft and regenerate or fall back to the template. |
| AI-10 | Medium | SUSPECTED (keyword ban); CONFIRMED (race) | `agent/sql-guard.ts:232-233`, `:344-351`, `:301`; `test/agent-sql-guard.test.ts:245-247` | The guard bans the word RECURSIVE only. SQLite is believed to accept a self-referencing CTE without it, so `WITH c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c) SELECT count(*) FROM c` may run until the 3 s race fires. The code's own comment (`:301`) says the D1 query cannot be cancelled, so it keeps running server-side. The outer LIMIT does not bound aggregate queries. Not tested: the test covers only the keyword forms. | Verify against local D1 first. Reject any CTE whose body references its own name. Cap work with a row-read budget if D1 allows it. |
| AI-11 | Medium | CONFIRMED (allowed); impact SUSPECTED | `agent/sql-guard.ts:196-199` | Functions not in the blocklist: `printf`, `replace`, `hex`, `like`, `group_concat`. `printf` with a huge width can allocate large strings against the Worker's 128 MB memory, and cartesian joins are limited only by D1. Impact is self-denial and D1 cost, not data exposure. | Allowlist the functions the agent needs. Cap result string size. Limit join count in the validator. |
| AI-12 | Medium | CONFIRMED | `ingest/routes.ts:86`, `:119`; `jobs/idempotency.ts` (`parseIdempotencyKey` returns null when absent) | The idempotency key is optional for captures. A client that omits it and retries creates a second job and a second transaction (the payment hash is per job, `pipeline.ts:154`). The app sends the key (`submitTransactionApi.ts:41`). | Require the key on `/receipt` and `/voice` (contract C2), or dedupe on a hash of the R2 object. |
| AI-13 | Low | CONFIRMED | `transactions/service.ts:502-525` | Duplicates across separate uploads are flagged `needs_review` but not blocked. Both rows are counted in totals. Covered by AI-04. | Same fix as AI-04. |
| AI-14 | Low | SUSPECTED (rare) | `ingest/pipeline.ts:196`; `transactions/repository.ts:133` (`deleted_at IS NULL`) | If the user soft-deletes an auto-created row, then a re-run of the same job (only after `markDone` fails twice and the sweep requeues it) inserts a new row. The partial unique index also ignores deleted rows (`migrations/0017_money_model.sql:108`). | Check the job identity including soft-deleted rows, or keep a tombstone. |
| AI-15 | Low | CONFIRMED (structure) | `ai/neuron-cap.ts:161` (read), `:87-95` (add after success); `pipeline.ts:209-215` | Global neuron cap is check-then-act. Concurrent uploads overshoot by about 208 neurons per receipt in flight. The 2000-neuron margin under the free 10k covers it. | Accept, or reserve the estimate atomically. |
| AI-16 | Low | CONFIRMED | `agent/usage.ts:28-31`, `:52-53`; `routes.ts:53-54` | Both quotas fail open on DB errors (unlimited questions and tokens during an outage). Combined with AI-01, a DB outage removes all agent cost caps. | Fail closed for the question claim, or add a per-IP fallback limiter. |
| AI-17 | Low | CONFIRMED | `routes.ts:53-54` (read), `:101-106` (write after) | Token budget is check-then-record. Concurrent turns can overshoot by about one turn each (bounded by 5 questions). | Reserve an estimate on claim. |
| AI-18 | Low | CONFIRMED | `docs/rewrite/agent-v2.md:136` ("UTC day"), `:139` (`AGENT_SQL_TIMEOUT_SECONDS` in `wrangler.jsonc`); code: `routes.ts:71-72`, `sql-guard.ts:27`, absent from `wrangler.jsonc` | Docs drift. The budget day follows the user's timezone, and the SQL timeout is a hard-coded 3000 ms. | Update the doc. |
| AI-19 | Low | CONFIRMED (config); model names Unknown | `wrangler.jsonc:27` (`deepseek-chat`), `:40` (`deepseek-v4-pro` fallback); `service.ts:41`, `:205` | The fallback agent model is larger and costs more, used on bad turns. The parse chain's second model `deepseek-chat` is an alias whose current status I could not confirm (no Context7 access here). | Confirm model names and deprecation status. Bound fallback spend. |
| AI-20 | Low | CONFIRMED | `ai/parse-output.ts:190-191`, `:188` | Invalid `counterparty_type` is silently set to `merchant`. Missing name becomes `Unknown`. Wrong defaults feed payee grouping. | Mark as review when coerced. |
| AI-21 | Low | CONFIRMED | `agent/schemas.ts:17` (no item-count cap); body limit `routes.ts:46` | `history` has no item cap. The 1 MB body limit bounds it. Only user text is used (`prompts.ts:42-54`). | Add `.max(20)`. |
| AI-22 | Low | CONFIRMED | `routes.ts:150` | Feedback accepts any `turn_id`. Rows are user-scoped, so there is no cross-user read. | Check the turn belongs to the user, or accept as is. |
| AI-23 | Low | CONFIRMED | `agent/memory.ts:14-16`; `service.ts:382` | The memory token returned to the client carries a 300-char summary of the Q and A. It is signed, not encrypted, and valid 24 h after sign-out. | Acceptable for now. Note it in the privacy disclosure. |
| AI-24 | Low | CONFIRMED | `ingest/consumer.ts:23`; `wrangler.jsonc:59-65`; `ai/parse-output.ts` and `env.ts:63` (45 s budget) | Batches of 5 run serially at concurrency 1. Each receipt can take up to about 90 s (OCR plus parse), so a batch can take several minutes. Claims prevent double processing. | Raise concurrency only after AI-02 is fixed. Or shorten timeouts. |

## Evals and docs

- `api/evals/golden.jsonl`: 109 cases, one prompt-injection-like case (grep). `evals/README.md:69` says the guard tests cover "every injection trick", but the test file has no SQL-escape tests that exercise SQLite itself beyond the current list (see AI-10).
- The eval harness was not run.

## Unknowns

- SQLite self-referencing CTE without RECURSIVE (AI-10): not run.
- Whether D1 stops a running query after the Worker's 3 s race fires (AI-10, AI-11).
- Whether DeepSeek bills prompt tokens for a request whose client disconnected (AI-01): assumed, not checked.
- DeepSeek processing location, retention and terms (AI-03).
- Current status of `deepseek-chat` and `deepseek-v4-*` names (AI-19).
- Not fully read: `agent/prepass.ts`, `entities.ts`, `trigram.ts`, `range.ts`, `dates.ts`, `blocks.ts`, `chart.ts`, `schema-context.ts`; `ingest/categories.ts`; `ai/errors.ts`; the body of `ledger.ts` (only grepped for `needs_review`).
- The Context7 tool was not available in this session, so SQLite and DeepSeek behaviour above is from the code and comments only.
