# WorkSprout — Feature Audit & Automation Readiness

**Date:** 20 October 2026
**Branches:** `fix/invite-link-flow` in review — everything else merged is on `main`.
**Method:** static inventory of `app/**` routes, server actions, route handlers, `supabase/migrations/*.sql`, database functions and triggers, and CI workflows. No runtime walkthrough.

Legend: ✅ built · ⚠️ partial · ❌ absent

---

## 1. System insight

### 1.1 CRUD completeness — Update is the systematic gap

The app was complete on Create / Read / Delete and weak on Update. The Update column is now largely closed (see the changelog at the end).

| Entity | Create | Read | Update | Delete |
|---|---|---|---|---|
| Clients | ✅ | ✅ | ✅ | ✅ |
| Projects | ✅ | ✅ | ✅ | ✅ |
| **Expenses** | ✅ | ✅ | ✅ | ✅ |
| **Invoices** | ✅ | ✅ | ✅ draft only | draft only |
| Invoice items | via invoice | ✅ | ✅ via invoice | ✅ via invoice |
| Payments | ✅ | ✅ | ✅ | ✅ |
| Phases | ✅ | ✅ | ✅ rename | ✅ |
| Tasks | ✅ | ✅ | ✅ rename + status | ✅ |
| Subtasks | ✅ | ✅ | ✅ rename + status | ✅ |
| Time entries | ✅ | ✅ | manual only | ✅ |
| Calls | ✅ | ✅ | status only | ✅ |
| Todos | ✅ | ✅ | toggle only | ✅ |

Invoices used to be **immutable** once created — no `updateInvoice`, no line-item editing, no correcting a typo — and expenses and payments had no correction path either. That was the largest basic-feature gap, and the one automation collides with hardest: automated writes with no correction path make every bad write permanent. Those three paths now exist.

### 1.2 There is a programmatic surface now, but it only reads

| Automation primitive | Status |
|---|---|
| Authenticated public API | ⚠️ partial — reads (`GET /api/v1/me`, `/events`) plus creates for clients, calls, projects, tasks, time entries, expenses and draft invoices, and update/delete for clients and calls. No update/delete for the rest, and invoices are create-only (draft). |
| User API keys / tokens | ✅ `api_keys` — hashed, shown once, managed in Settings → Automation |
| Event emitter | ✅ `events` — written by triggers on invoices, payments, calls, clients, expenses, payment_claims, payment_methods, projects, tasks, todos (time_entries excluded for volume) |
| Webhook *delivery* | ✅ push — `webhook_endpoints` + `webhook_deliveries`, HMAC-SHA256 signed POSTs enqueued by trigger, exponential backoff, dead-letter after 8 attempts, HTTPS+public-IP only (checked again after DNS resolution at send time). Managed in Settings → Automation with a recent-deliveries view. |
| Rate limiting | ✅ per-key fixed window, 120 req/min on `/api/v1` → `429 rate_limited` + `Retry-After` (in-memory per instance) |
| Scheduled jobs | ✅ Vercel cron → `GET /api/cron` (`CRON_SECRET`-gated) with an `automation_runs` idempotency ledger. Daily on Hobby; the jobs are period-keyed so a coarser schedule only delays them, never duplicates them. |
| Internal automations | ✅ draft-only: 8h timer auto-stop (`needs_review` flag, cleared on edit), completed call → follow-up to-do (atomic `call_followup` RPC), Friday weekly draft invoice per client, all-tasks-done → final draft invoice, recurring invoice templates. Every draft carries `automation_period`, unique-indexed per user — a retried run cannot double-draft. Sending stays manual. |
| Idempotency | ✅ **Both surfaces.** API writes via `Idempotency-Key` + `idempotency_keys` (service-role, RLS deny-all). App mutations via a per-form `submission_key` + `form_submissions` (session-scoped, `auth.uid() = user_id`) — a resubmit of `addPayment` / `createInvoice` replays the first result instead of double-writing. |
| Tests | ⚠️ `bun test` harness — 146 tests covering API validation and idempotency, the form-idempotency helper, the drift summariser and log formatter, the **pure money paths**: invoice tax math, timer elapsed, money/quantity parsing, currency and hour formatting, the cron job window/step logic, the Phase 3 automation helpers (ISO week keys, cadence advance, entry bucketing, auto-stop duration, recurring-line parsing), the shared invoice writer's replay guard, and the Phase 4 webhook/rate-limit helpers (signature, SSRF URL guard, backoff, window counter). **The server actions and DB writes are still untested.** |
| CI | lint + typecheck + tests + build (plus CodeQL + ZAP). The test step runs. |

Every app mutation is still a Next.js server action — a private RPC bound to a session cookie. `/api/v1` is now a real integration surface: an external tool can read the event feed or receive signed pushes, create clients, appointments, projects, tasks, time entries, expenses and draft invoices, and update or delete clients and appointments. The remaining gaps are update/delete for projects, tasks, time, expenses and invoices — and anything that sends or voids an invoice, which stays a human decision.

### 1.3 The good precedent already exists

The concurrency-sensitive paths are partly safe already: the timer runs through DB RPCs (`start_timer` / `pause_timer` / `resume_timer` / `stop_timer`) and invoice numbering uses collision retry. The team already knows the pattern of pushing invariants into Postgres — that is the precedent to follow for automation rather than doing it in TypeScript.

The event log follows it: `events` is written by an `after insert or update or delete` **trigger**, not by application code. The trigger runs in the same transaction as the change it describes, so an event cannot be lost to a crash between the write and the insert, and every writer is captured — including any added later. Its body is wrapped so a fault in recording can never fail the user's actual write.

---

## 2. Every basic feature, laid out

### Auth & accounts
- ✅ Login, logout, invite-only signup by emailed link, waitlist, DB-level signup gate
- ✅ Password reset / forgot-password page (in-app: request → emailed one-time link → `/auth/confirm` completes the session in the browser → `/reset-password`)
- ✅ Email change flow — Settings → Account; Supabase sends a confirmation link to the new address and `profiles.email` mirrors it.
- ✅ Account deletion — Settings → Danger zone (type DELETE); removes all Storage objects (attachments + payment-method QRs) then deletes the auth user, cascading every owned row.
- ❌ Session/device management
- ❌ MFA

### Clients
- ✅ CRUD, detail page, per-client outstanding balance
- ✅ Archive vs hard delete — `archived_at` pulls a client out of every list and picker while their projects, invoices, time, and attachments stay intact; restore clears it. Hard delete remains for real removal, and stays destructive: it cascades projects and tasks, and refuses while invoices exist.
- ❌ Client-facing portal or login
- ❌ Contact persons / multiple emails per client — **this is what blocks CRM sync**; `clients` holds a single `email`, so there is no contact to map a CRM to

### Projects
- ✅ CRUD, hourly + fixed rates, statuses, phases, tasks, subtasks, progress
- ✅ Rename and reorder phases, tasks, subtasks — inline rename on the project page; up/down reorder scoped to each phase (or Unassigned), parent task, or project. `tasks` and `subtasks` gained a `position` column (`20261018120000`, backfilled from `created_at` so nothing visibly moved); `phases` already had one.
- ❌ Templates, duplication, per-task rate or estimate
- ❌ Budget vs actual burn

### Time tracking
- ✅ Live timer with pause/resume, manual entries, edit/delete
- ✅ Editing timer-generated entries — the same `update_manual_entry` path handles them; it only requires a stopped, unbilled entry. (An earlier version of this audit marked this ❌ by inferring from the function's name rather than reading its SQL.)
- ⚠️ Runaway timers — an open entry older than 8h is auto-stopped at start + 8h and flagged `needs_review` (a "Review" chip on `/time`, cleared by editing); ❌ approval/lock, rounding rules
- ✅ Timesheet view by week/month + export — `?view=timesheet&period=week|month&start=` on `/time` renders projects as rows against Manila-day columns with a totals row, a billable/non-billable footer, and prev/next period browsing that never leaves the current period; the same matrix exports as CSV, and the list view exports its filtered entries too.

### Invoices
- ✅ Build from unbilled time + manual lines, multi-tax, numbering, PDF, email, public link, payments, void, statuses
- ✅ **Edit after creation** — draft invoices only, header plus line items
- ❌ Duplicate/repeat invoice, credit notes, partial void
- ⚠️ Recurring invoices — ✅ templates + weekly/monthly draft generation (`/invoices/recurring`), per-template opt-in auto-send (gated by template flag AND the `autoSendRecurring` user pref), and a manual "Run now" per template; ❌ retainers, deposits
- ✅ Dunning/reminder schedule — cron ladder at 3/7/14 days overdue emails the client and notifies the freelancer
- ✅ Multi-currency — home currency per workspace, billing currency per client/invoice/quotation/expense/rate (20 ISO codes), live FX via Frankfurter + open.er-api fallback cached daily in `fx_rates`, rate-card prices convert into document currency, home-currency re-denomination on settings change, honest per-currency labels for mixed totals

### Quotations
- ✅ Draft → sent → accepted/declined/converted lifecycle, emailed with PDF + portal deep link, convert-to-invoice preserving lines/taxes
- ✅ Automation — unanswered sent quotes get a follow-up nudge after N days (`quoteFollowup` pref); accepted quotes auto-create a linked project when none exists (`quoteAutoProject` pref)
- ✅ Webhook events — `quotation.created/sent/accepted/declined/converted/updated/deleted` via a dedicated trigger (`record_quotation_event`)
- ❌ Quotation templates, versioning

### Expenses
- ✅ Create / read / delete, 9 categories, month grouping, project linking, modal capture
- ✅ **Edit** — `updateExpense` and an edit modal
- ✅ Receipt attachment — each expense row opens a receipts panel (upload, signed-URL preview, removal)
- ❌ Recurring/subscription expenses
- ❌ Mileage, reimbursable flag, vendor field
- ⚠️ Export (CSV / accounting) — CSV export of the full filtered list exists (Export CSV in the page header); accounting-package formats (QBO/OFX) do not.

### Calls
- ✅ Scheduling, statuses, email invite with ICS, public page, timezone-correct
- ✅ Bookable from outside the app (`POST /api/v1/calls`)
- ✅ Calendar subscribe feed — `/api/calendar/<token>.ics` (METHOD:PUBLISH, all calls, cancelled shown as CANCELLED); token lives on `profiles.calendar_token`, enabled/reset/disabled from Settings → Automation. Google/Apple/Outlook poll it.
- ⚠️ Two-way calendar sync (Google) — deliberately deferred per plan default; ICS subscribe is the supported surface until demanded.
- ✅ Reminders before the call — in-app notifications at 24h and 1h
- ⚠️ Follow-up tasks — a completed call gets a "Follow up: …" to-do via the atomic `call_followup` RPC; ❌ recording/notes capture, reschedule/edit

### Attachments
- ✅ Direct-to-Storage upload, signed URLs, 10 MB cap, type allowlist, cleanup on delete
- ✅ Expenses as parents (receipts)
- ❌ Clients as parents
- ❌ Versioning, virus scanning, quota display

### Notifications & comms
- ✅ Outbound email via Resend for invoices, invites, broadcasts
- ✅ In-app notifications — bell + `/notifications`; written by the claim trigger and cron jobs, with `dedupe_key` for retry safety
- ❌ Notification preferences, email digest
- ✅ Inbound email — Resend `email.received` webhook (`/api/webhooks/resend/inbound`, svix-verified, deduped on `(user_id, resend_id)`), per-user `you@in.worksprout.app` addresses auto-assigned from the signup email, `/inbox` thread list + conversation view, threaded replies (In-Reply-To/References + stored outbound Message-ID), sender→`clients.email` matching with a "create client" proposal, attachments into the private bucket. **Ops gate:** needs `RESEND_WEBHOOK_SECRET`, the `in.worksprout.app` inbound domain (MX) in Resend, and that domain verified for sending if replies should come from the inbox address.
- ✅ AI triage (approve-first) — inbound mail is summarized and classified after filing: intent/urgency/lead badges, a draft reply (copy-only, never auto-sent), and whitelisted action chips (create client, book call, draft invoice, add to-do) that execute through the same mutations as the UI only after a click. Provider is one OpenAI-compatible `/chat/completions` path (`lib/ai/provider.ts`): Vercel AI Gateway by default, `AI_BASE_URL`/`AI_MODEL` for local vLLM/Ollama. Guardrails: automated-sender + `Auto-Submitted` filters and a per-message dedupe run before the model; `ai_usage_daily` enforces `AI_DAILY_TOKEN_CAP` (default 100k tokens/user/day); proposals are re-validated field-by-field and the model can only ever produce `status: 'draft'` invoices via the shared draft path.
- ⚠️ Email is env-gated and currently **off** (blank `RESEND_API_KEY` / `EMAIL_FROM`) — this also blocks appointment reminders and inbox replies

### Reporting
- ✅ Dashboard KPIs, business health, project margins, admin analytics
- ⚠️ Per-client / per-period P&L export, tax reports (BIR), cash-flow view — `/reports` builds P&L (per client + Overhead, with a client filter), monthly cash-flow buckets with in/out bars, and an output-tax summary by rate — each CSV-exportable. BIR pre-filled form generation is still absent (needs requirements).
- ⚠️ Any export other than invoice PDF and admin signups CSV — CSV exports now cover expenses, invoices, time entries, timesheets, and all three reports; still CSV-only (no XLSX, QBO/OFX).

### Platform / ops
- ✅ RLS on user tables, `updated_at` triggers, admin audit log, four CI workflows (build, ZAP, CodeQL, migration drift)
- ⚠️ **Tests of any kind** — a `bun test` harness now exists (see the changelog) with 101 tests, covering the API layer, the form-idempotency helper, the drift summariser and log formatter, the pure money paths (tax math, timer elapsed, money parsing, formatting), plus the CSV, period, and report builders behind the exports. Still nothing exercises the server actions end-to-end or asserts against a real database.
- ✅ CI runs a real test step (was: nothing to run)
- ❌ Rate limiting (deferred with the dormant API layer)
- ⚠️ Pagination — invoices, expenses, and time entries fetch 50 rows per page with a Previous/Next footer, and an out-of-range `?page=` redirects to the last real page. The bounded workspace lists (clients, projects) and every picker still load in full by design.
- ✅ Search on expenses and invoices — server-side `?q=`, sanitised so free text cannot break the PostgREST filter, starting back at page 1 on every new query
- ✅ Observability beyond `console.error` — every server failure path logs one line of JSON through `logError` (`lib/log.ts`; all 89 former `console.error` sites migrated) with a stable `event` key and normalized error details, uncaught server errors (route/action/render/proxy) are captured by `instrumentation.ts`'s `onRequestError`, and `GET /api/health` gives an uptime monitor something to probe. `docs/operations.md` says where to look and how to wire a monitor or Sentry; client-side error capture and an alerting service are the documented extension points, not built.
- ✅ Migration baseline — `config.toml` exists, every migration is recorded in the remote history (0 pending), and a CI drift check (`.github/workflows/drift.yml` + `scripts/check-drift.ts`) now fails on any local↔remote mismatch, on pushes/PRs plus a weekly schedule. It is gated on the `SUPABASE_ACCESS_TOKEN` repo secret and skips with a notice until that secret is added — see `docs/operations.md`.
- ⚠️ Backups/restore runbook — `docs/operations.md` documents both dump paths (CLI `db dump` with Docker/Podman, or `pg_dump` over the pooler without), what a dump does and does not contain (Storage object bytes are **not** included), cadence, off-site storage (never in this public repo), and a restore drill. Still ⚠️ because no dump has ever been taken: this machine has no Docker or libpq, the free tier has no automatic backups, and the runbook's dump commands are documented-but-unexercised until the drill is run once.

---

## 3. What automation needs first

Ordered by dependency, not preference.

1. ~~**Update paths** — `updateInvoice`, `updateExpense`, `updatePayment`, plus line-item editing.~~ **Done** — all four exist as of the changelog below. Automation without correction is a liability, so this was the blocker.
2. ~~**An authenticated API surface**~~ **Done.** `api_keys` authenticate `/api/v1`: the event feed, creates for clients/calls/projects/tasks/time/expenses/draft invoices, update+delete for clients and calls, per-key rate limiting, and push webhooks with signed deliveries. Target contract: `openapi/work-sprout.v1.yaml`.
3. ~~**Idempotency**~~ **Done for both surfaces.** The API (`Idempotency-Key`, replayed from `idempotency_keys`) was the urgent case, because a machine retries where a person does not. The app's own money mutations are now covered too: `addPayment` and `createInvoice` carry a per-form `submission_key` checked against `form_submissions`, so a resubmit replays the first result rather than double-writing.
4. ~~**Event/outbox table**~~ **Done** — `events`, written by triggers, which is a true outbox. **Push webhooks shipped with it**: `webhook_endpoints`/`webhook_deliveries`, an enqueue trigger on `events`, and a cron delivery worker with HMAC signatures, backoff and dead-lettering.
5. **A test harness** — ⚠️ **well started.** `bun test` is wired up and runs in CI, with a fake supabase client. 101 tests now cover API validation, API idempotency, the form-idempotency helper, the drift summariser and log formatter, and the pure money paths the audit worried about — tax math, timer elapsed, money parsing, formatting — plus the CSV, period, and report builders behind this batch's exports. What is still missing is integration-level coverage: no test drives a server action end-to-end or asserts against a real database.
6. **Then** recurring invoices — dunning and call/daily reminders shipped with the Phase 2 scheduler; push webhooks are now unblocked too (the delivery worker the pull feed lacked exists as `/api/cron`).

---

## 4. Open questions before committing to automation

1. ~~**What does "automation" mean here**~~ **Answered:** emails, CRMs and appointments, delivered by an **external tool** (n8n / Make / Zapier) that WorkSprout feeds. WorkSprout is not becoming a CRM, booking system or email marketing suite; it exposes what happened and lets the external tool own those domains. CRM sync is deferred, and blocked on the missing contacts model (see Clients above).
2. **Who is the actor** — you, your clients, or a machine? Client-facing automation implies a client portal, which does not exist and is a far bigger build than an API.
3. **Which single manual task hurts most right now?** "I forget to send invoices" → dunning + scheduler, not an API. "Entering expenses" → receipt parsing, which needs storage parents extended first.
4. ~~**Will you freeze features to build the platform layer** (write API, events, tests)?~~ **Answered:** no freeze, but the platform layer is being built alongside — write API, events, tests. The write endpoints, the test harness, and coverage of the pure money math are in. What remains untested is the server actions themselves, which need a real database to test honestly.
5. **Is PHP-only, single-user, no-team deliberate** or accidental? It decides whether automation must be tenant-aware from day one. It also decides whether a single `clients.email` is a real limitation or a deliberate one.
6. **What is the success metric** — hours saved per week, invoices sent on time, or data captured without touch?

---

## Appendix — Evidence

**Route handlers (13)**

| Path | Purpose |
|---|---|
| `app/i/[token]/pdf/route.ts` | public invoice PDF |
| `app/c/[token]/ics/route.ts` | public calendar file |
| `app/attachments/[id]/route.ts` | signed-URL redirect |
| `app/admin/(console)/signups-export/route.ts` | admin CSV export |
| `app/api/health/route.ts` | public liveness probe (no auth) |
| `app/api/cron/route.ts` | Vercel cron entry — runs scheduled jobs (`CRON_SECRET` Bearer) |
| `app/api/v1/events/route.ts` | integration API — poll the event log |
| `app/api/v1/me/route.ts` | integration API — verify an API key |
| `app/api/v1/clients/route.ts` | integration API — create a client |
| `app/api/v1/calls/route.ts` | integration API — book an appointment |
| `app/(app)/expenses/export/route.ts` | session-gated expenses CSV (honours `?q=`) |
| `app/(app)/invoices/export/route.ts` | session-gated invoices CSV (honours `?q=`) |
| `app/(app)/time/export/route.ts` | time entries + timesheet matrix CSV |
| `app/(app)/reports/export/route.ts` | P&L / cash-flow / tax CSV for a range |

**Server actions by module**

| Module | Actions |
|---|---|
| Clients | `createClient`, `updateClient`, `deleteClient`, `archiveClient`, `restoreClient` |
| Projects | `createProject`, `updateProject`, `deleteProject`, `addPhase`, `updatePhase`, `movePhase`, `deletePhase`, `addTask`, `updateTask`, `moveTask`, `setTaskStatus`, `deleteTask`, `addSubtask`, `updateSubtask`, `moveSubtask`, `setSubtaskStatus`, `deleteSubtask` |
| Time | `startTimer`, `pauseTimer`, `resumeTimer`, `stopTimer`, `addManualEntry`, `updateManualEntry`, `deleteTimeEntry` |
| Invoices | `createInvoice`, `updateInvoice`, `sendInvoice`, `markInvoiceSent`, `voidInvoice`, `deleteInvoice`, `addPayment`, `updatePayment`, `deletePayment` |
| Expenses | `createExpense`, `updateExpense`, `deleteExpense` |
| Focus | `createTodo`, `toggleTodo`, `addToToday`, `deleteTodo`, `createCall`, `deleteCall`, `setCallStatus`, `sendCallInvite` |
| Attachments | `recordAttachment`, `deleteAttachment` |
| Settings | `updateProfile`, `changePassword`, `createApiKey`, `revokeApiKey` |
| Notifications | `markNotificationRead`, `markAllNotificationsRead` |
| Feedback | `submitFeedback` |
| Admin | `sendInvite`, `login`, `logout`, `deleteSignup`, `bulkDeleteSignups`, `setUserRole`, `setUserBanned`, `sendBroadcast`, `updateFeedbackStatus`, `deleteFeedback` |

**Database functions / RPCs**

`handle_new_user`, `add_manual_entry`, `update_manual_entry`, `admin_is_admin`, `admin_list_users`, `admin_set_admin_role`, `admin_set_user_banned`, `admin_usage_stats`, `call_public`, `call_followup`, `invoice_public`, `hook_restrict_beta_signup`, `is_beta_signup`, `pause_timer`, `resume_timer`, `start_timer`, `stop_timer`, `set_updated_at`, `record_event`, `invoice_outstanding`, `expense_totals`, `time_totals`

**Database triggers**

`record_event` on `invoices`, `payments`, `calls`, `clients`, `expenses`, `payment_methods`, `projects`, `tasks`, `todos`; `record_payment_claim_event` on `payment_claims`; `enqueue_webhook_deliveries` on `events` (fans each event out to matching endpoints); `notify_payment_claim` on `payment_claims` (`after insert`, writes the bell notification). One `set_updated_at` trigger per mutable table.

**Explicitly not present:** pg_cron or queue usage, realtime subscriptions.

---

## Changelog

### Correction paths (branch `feat/correction-paths`)

| Change | Notes |
|---|---|
| `updateExpense` + edit modal | Verifies the update landed via `.select()`, so a missing row errors rather than reporting a false success. |
| `updatePayment` + edit dialog | Rejects payments on a void invoice, matching `addPayment`. |
| `updateInvoice` + line-item editor | Draft only. Recomputes subtotal/tax/total from invoice items; reuses the invoice's own tax snapshot. |
| `update_manual_entry` guard | Migration `20261017120000`. |
| Migration baseline | `config.toml` added; `initial.sql` renamed; all migrations recorded remotely. |

### Integration API, phase 1 — reads (branch `feat/integration-api`)

| Change | Notes |
|---|---|
| `api_keys` | SHA-256 hash only; the raw key is shown once. Managed in Settings → Automation; revoke is soft, so the row survives as an audit trail. |
| `events` + `record_event` trigger | Append-only log with a monotonic identity `id` that doubles as the polling cursor. Emitted by trigger, so it is transactional with the mutation and catches every writer. `public_token` is stripped from payloads. |
| `GET /api/v1/events` | Cursor feed: `after`, `limit` (max 500), `type`. One extra row reveals `has_more` without a second count. |
| `GET /api/v1/me` | Connection test for wiring an external tool up. |
| `openapi/work-sprout.v1.yaml` | The contract, and the artifact n8n / Make / Zapier import to generate actions. |
| `docs/integration-api.md` | Setup, polling semantics, event catalogue, retention. |

Deliberate limits that have since been lifted: push webhooks, write endpoints and rate limiting all shipped in Phase 4. `SUPABASE_SERVICE_ROLE_KEY` is required; without it `/api/v1` returns `503 not_configured`.

Two decisions worth keeping: the API is **not** a passthrough to the database — a generic Postgres connector would bypass invoice numbering, the generated `amount` column, the tax snapshot, derived status and RLS — and the service-role client it uses must scope every query to the key's `user_id` explicitly, since it bypasses RLS.

### Integration API, phase 2 — writes (branch `feat/integration-api`)

| Change | Notes |
|---|---|
| `POST /api/v1/clients` | Creates a client; returns `201` with the new id. |
| `POST /api/v1/calls` | Books an appointment. `scheduled_at` is an ISO 8601 instant stored UTC; `client_id`, if given, must belong to the same account. |
| `idempotency_keys` + `Idempotency-Key` | A retrying caller is the normal case, so a write is deduplicated on a caller-supplied key: the first request runs and records its response, the rest replay it. Same key with a different body → `409 idempotency_conflict`; a key still running → `409 request_in_progress`. RLS is deny-all; only the service role touches the table. |
| `lib/api-mutations.ts` | The create rules, **shared with the app's own server actions** — `createClient` and `createCall` were refactored to call it, so a rule cannot apply to the API and not to the form. |
| OpenAPI + `docs/integration-api.md` | Contract and walkthrough for writing, including the idempotency rules. |

Scope was chosen for the brief rather than the easy win: a client and an appointment are exactly what the external tool owns (CRM contacts, bookings). Update, delete, and the other entities are not built — an endpoint is now a function plus a thin route, since auth, idempotency, body parsing and error mapping are generic.

The failure mode this closes is the one that matters for money and calendars: a timeout retried into a duplicate appointment. The app's own `addPayment` and `createInvoice` still lack it, and are the next candidate.

### Test harness (branch `test/api-integration`)

| Change | Notes |
|---|---|
| `bun test` + `tsconfig.test.json` | The runner ships with Bun, so no new test framework. `bun-types` was added only so the tests type-check. The main tsconfig now excludes `test/`, so `next build` does not try to compile it. |
| `test/fake-supabase.ts` | A hand-written stand-in for supabase-js. No module mocking and no network. |
| 3 smoke tests | API input validation and the idempotency outcomes (run, replay, conflict, in-progress) plus the `Idempotency-Key` length limit. The suite has since grown to 50 — see the app-side idempotency and money-path test entries below. |
| CI | `typecheck`, `test:types` and `bun test` now run before the build. |

This closes "zero test files" and nothing more. The money paths this audit actually worries about — invoice math, payments, the timer — have since been covered at the pure-function level, though the server actions themselves remain untested.

What made this cheap is a decision from phase 2: `createClientRecord`, `scheduleCall` and `withIdempotency` take their supabase client as a *parameter*. That was done to share rules with the server actions; it also means the tests need no module mocking. The harness is the enabling change — the coverage is the remaining work.

### CI fix (branch `fix/codeql-configuration`)

| Change | Notes |
|---|---|
| CodeQL language identifier | `languages: javascript, typescript` → `javascript-typescript`, plus an explicit `category`. TypeScript is analysed by the JavaScript extractor; the legacy and combined names are treated as *different* configurations, which made the "Code scanning results" check report "1 configuration not found" and fail every PR. |

### Rename & reorder (branch `feat/rename-reorder`)

| Change | Notes |
|---|---|
| `updatePhase`, `updateTask`, `updateSubtask` | Inline rename on the project page — the title is a button until clicked, then a focused input; Enter/blur saves, Escape cancels. Each update verifies the row landed via `.select()` (same pattern as `updateExpense`), so a deleted-elsewhere row errors instead of reporting a false success. Closes the last CRUD gap: Phases Update. |
| `movePhase`, `moveTask`, `moveSubtask` | Up/down reorder. Siblings are read in page order, the pair swaps, and `writeOrder` rewrites only the rows whose position changed — reporting a failure rather than claiming success. Scope matches the UI: project for phases, (project, phase) with null phase as its own bucket for tasks, parent for subtasks. |
| Migration `20261018120000` | `tasks` and `subtasks` had no `position` column (phases did) — they were listed by `created_at`. Both gained one, backfilled by `row_number()` over the existing `created_at` order so nothing visibly moved, plus indexes for the ordered reads. `addTask`/`addSubtask` now append (`max + 1`) into their group like `addPhase` already did. |
| Order alignment | The project page, `/focus`, and the timer's task dropdown now read the same order — the dropdown sorts the flat list by phase position then task position to mirror how the page groups them. |

Rename was the correction testers would hit fastest ("I typo'd a task name and can't fix it"); reorder rides on the same controls. Deliberately up/down buttons, not drag-and-drop — no new dependency, keyboard-accessible, and consistent with the existing select/button vocabulary.

### App-side idempotency (branch `feat/app-idempotency`)

| Change | Notes |
|---|---|
| `form_submissions` | Migration `20261017170000`. The mirror of `idempotency_keys` for the app, and deliberately the *opposite* RLS model: that table is deny-all so only the service-role client reaches it, while this one is `auth.uid() = user_id`, because server actions have a session and no service role. The unique `(user_id, key)` constraint is what actually serialises a double-submit. |
| `lib/form-idempotency.ts` | `claimFormSubmission` / `storeFormResponse` / `releaseFormClaim`. Three explicit steps rather than a wrapper, because `createInvoice` ends in `redirect()` — which throws `NEXT_REDIRECT` and must stay outside any try/catch, so a wrapper that caught everything would swallow it. |
| `lib/use-submission-key.ts` | Mints the key client-side and rotates it after each success. |
| `addPayment` / `createInvoice` | Claim before writing, replay the stored result on a resubmit, release the claim on every failure path. `createInvoice`'s replay redirects to the invoice the first attempt created. |

The two money paths were not equally exposed, and the difference is worth recording: `addPayment` had **no guard at all**, so a resubmit wrote a second row and double-counted the money. `createInvoice` had *accidental* partial protection — line 84 only collects entries whose `invoice_id` is still null, so tracked time was already safe — but **manual lines were not**: a resubmit minted a second invoice containing them, and with no manual lines the user got the baffling "Add at least one line" error on a form they had clearly filled in.

Two constraints shaped the key, and both were found by reading the code rather than assuming:

- **It must rotate after every success.** `PaymentForm` is rendered *inline* on the invoice page (`invoices/[id]/page.tsx:149`) and stays mounted — it is not in a dialog. A "one key per mount" rule would let payment #1 consume the key and then silently swallow payment #2 as a duplicate: a real money loss, not a cosmetic bug.
- **It cannot be deterministic.** `useId()`-style ids survive a page reload, so payment #2 after a reload would collide with payment #1. The key is a `crypto.randomUUID()` minted in an effect, which also keeps it out of SSR and avoids a hydration mismatch. Until that effect runs the key is empty, and the server treats an empty key as "no key": the mutation simply runs.

Scope is **resubmits only** — double-click, back button, network retry. A second browser tab has its own key, so it is not covered; that case needs time entries locked when the new-invoice form opens, with expiry and stale-lock UX, and is better taken as its own batch. On a replay the user sees the **same success as the original** ("Payment recorded.", or a redirect to the same invoice) rather than an "already recorded" notice: they clicked once and exactly one payment exists, so warning them would be noise.

### Money-path tests (branch `test/money-paths`)

| Change | Notes |
|---|---|
| `test/tax-simple.test.ts` | `round2`, `coerceTaxes`, `taxLines`, `taxTotal`. |
| `test/timer-simple.test.ts` | `timerElapsedSeconds`, `formatElapsed`. |
| `test/format-simple.test.ts` | `decimalHours`, `hoursFromMinutes`, `peso`, `formatPercent`. |
| `test/money-entry-simple.test.ts` | `money` and `quantity` from `lib/validation`, built on a real `FormData`. |

Suite: 13 → **50 tests**. This closes the audit's "invoice math, payments and the timer are still untested" — for the **pure functions only**. Nothing here drives a server action or touches a database, so the row stays ⚠️ rather than becoming ✅.

Two findings worth recording, both of which came from verifying against real output instead of trusting an intuition about how the code "should" behave:

- **The rounding invariant in `tax.ts` is real and load-bearing.** The comment promises the invoice total always matches the sum of the displayed lines. For subtotal `1.01` with two 33.33% taxes, rounding each line then summing gives **0.68**, while rounding the raw sum gives **0.67**. An invoice whose printed lines did not add up to its printed total would be an obvious credibility problem, so the invariant is now pinned rather than assumed.
- **`addPayment` re-implements `money()` inline.** `lib/validation.ts` already exports a `money()` parser doing exactly the same `₱`/comma/leading-`p` stripping that `app/(app)/invoices/actions.ts:564` copies by hand. The two disagree narrowly — `money()` rejects negatives and accepts `0`; `addPayment` requires `> 0` — so it is duplication, not a defect, and both are now tested. Worth folding `addPayment` onto the shared helper at some point, but that is a production change and did not belong in a test batch.

**Three of the first assertions written were wrong and were corrected against observed behaviour**, which is the whole argument for running tests rather than reasoning about them: `round2(0.065)` rounds *up* to `0.07` (the product is exactly `6.5`), not down to `0.06`; `round2(0.145)` rounds *down* to `0.14` (`14.499999999999998`); `formatPercent(null)` renders `"0%"`, not an em dash. A fourth, `formatElapsed(3_600_000)`, was simply bad arithmetic on my part — that is 1000 hours, not 100.

### Password reset (branch `feat/password-reset`)

| Change | Notes |
|---|---|
| `app/forgot-password/` | Server action calls `resetPasswordForEmail` with `redirectTo: /auth/callback?next=/reset-password`. Success answers the same whether or not the account exists — a different message would let anyone probe which emails have WorkSprout accounts — with rate-limit as the one error that is reported honestly. |
| `app/auth/callback/route.ts` | Exchanges the emailed PKCE `code` for a real session (without it `/reset-password` has no session to act on), only ever redirects to an in-app path, and sends a bad/expired code to `?expired=1` instead of a dead end. |
| `app/reset-password/` + login link | The in-app new-password form, and the "Forgot password?" entry point the audit's ❌ pointed at. |

Rides Supabase's auth email service, so it is independent of the app's Resend config — the two email paths stay separate. **Operational gate:** `https://<site>/auth/callback` must be in Dashboard → Authentication → URL Configuration → Redirect URLs, or the emailed link lands on the Site URL and the flow breaks there.

> **Superseded** by [Reset-link hardening](#reset-link-hardening-branch-fixreset-password-hardening): new links come back as a session in the URL fragment and are finished by `/auth/confirm`, not by a server route. `/auth/callback` and the redirect URL above are kept alive so links already in inboxes still resolve.

### CI typegen fix (branch `fix/ci-typegen`)

| Change | Notes |
|---|---|
| `next typegen` before typecheck | `build-and-test` had failed on **every** run since it landed — on `main` itself included. A fresh checkout has no `.next`, so `tsc --noEmit` could not resolve the generated global `LayoutProps` in `app/layout.tsx`, and the step exited before tests and the build ever ran. It went unnoticed because nothing enforced the check, so merges went through red. Next.js 16 documents `next typegen && tsc --noEmit` for exactly this case — route types are generated during `next dev`/`next build`, or standalone. The pipeline went fully green (build, ZAP, CodeQL) for the first time on the next run. |

### Expense receipts (branch `feat/expense-receipts`)

| Change | Notes |
|---|---|
| Migration `20261018130000` | `attachments` gains `expense_id` (FK, `on delete cascade`) as a third parent, and `attachments_parent_check` now demands exactly one of project / invoice / expense. The RLS `with check` grew a branch proving the expense belongs to the caller. Storage policies needed no change — they only inspect the owner-id folder segment, which `expense` fits into as a path segment. |
| `recordAttachment` / `deleteAttachment` | Accept `expense` as a parent type; the parent-ownership probe goes through one `PARENT_TABLE` map, and removals revalidate `/expenses` (there is no expense detail page — receipts live on the list). |
| `deleteExpense` | Removes Storage objects before the cascade drops their metadata rows — the pre-delete cleanup invoices and projects already do, without which the object would outlive its row. |
| `ReceiptsDialog` | A per-row "Receipt (n)" button on the expenses table opening the standard modal with the existing uploader + list. Content mounts only while open, matching the edit dialog. |

Receipts attach from the saved expense's row, not inside the add-expense form: the upload target needs an id that does not exist until the insert lands, and keeping upload out of the create form leaves that money-adjacent action's shape untouched. Deleting a project does **not** delete its expenses — the FK is `on delete set null` — so receipt cleanup belongs solely to `deleteExpense`, and no project/client cascade had to grow an expense branch.

### Client archive (branch `feat/archive-clients`)

| Change | Notes |
|---|---|
| Migration `20261018140000` | `clients.archived_at` (nullable timestamptz). NULL = active. Visibility only: no backfill, no RLS change (the owner policy already covers the update), no index (per-user lists are tiny and always scanned under `user_id`). |
| `archiveClient` / `restoreClient` | Flip the timestamp and verify the row landed with `.select()` — the same row-verify the update actions use. Both revalidate the list and the detail page. |
| Clients list | Active clients by default; an `Archived (n)` link opens `?archived=1`, where rows carry an `Archived` badge and the third column shows the archive date instead of "Client since". Each empty state points at the other view. |
| Client detail page | `Archived` badge in the header, an Archive/Restore card above the danger zone, and the "New project" / "Create one" invitations hidden while archived. Projects and invoices stay visible — history never disappears, and delete remains available. |
| Pickers exclude archived clients | New project, new invoice, the focus page's call form, and the dashboard's client count and panel all filter to active clients. Deep links keep their preselected client visible (validated with `isUuid` before it enters a PostgREST `or()`), and edit forms keep the record's *own* client selectable via `archived_at.is.null,id.eq.<current>` — a form can never silently repoint a record at someone else. |
| Server-side guards | `createProject`, `createInvoice`, `updateInvoice` (only when *switching* to an archived client), and the shared `scheduleCall` — app form and integration API alike — refuse archived clients. Pickers are the convenience; the actions are the rule. `createProject` also gained the client-existence probe it never had: the read is RLS-scoped, so it now rejects ids owned by other users too, which the bare FK insert previously allowed. |

Archiving does not cascade: projects, invoices, time, and expenses are untouched, and the dashboard counts active clients only. To bill or schedule for an archived client, restore first — the error says so. The disproven claim at the old line 67 ("delete is destructive and cascading" as the *only* option) is replaced above: delete is still destructive, but it is no longer the only option.

### Pagination & search (branch `feat/pagination-search`)

| Change | Notes |
|---|---|
| Paginated lists | Invoices, expenses, and time entries fetch 50 rows per page (`.range()` + `count: 'exact'`) with a Previous/Next footer inside the table card; a `?page=` beyond the end redirects to the last real page instead of rendering an empty table. Page math lives in `lib/pagination.ts`, pinned by `test/pagination-simple.test.ts`. Clients and projects still load in full — they are bounded per account, and pickers need every option anyway. |
| Search on expenses and invoices | A GET form (same pattern as the admin console) filtering server-side: invoices on number + client name, expenses on description + note + category. Every new search drops back to page 1, pagination links carry the query along, and zero-result states offer a Clear link. |
| Filter-safe search text | `sanitizeSearch` (`lib/search.ts`) swaps `, ( ) \`, and control characters for LIKE's `_` wildcard before the term enters an `.or()` — a raw comma fails PostgREST's filter parsing (PGRST100) and turns the whole page into a 400, verified live — and the wildcard still matches the original text, so "Smith, John" finds "Smith, John". Dots, spaces, hyphens, and other punctuation were probed too and pass through untouched. |
| Stats moved into SQL | Migration `20261019100000_list_stats.sql`: `invoice_outstanding()`, `expense_totals(date)`, and `time_totals(uuid)` aggregate in Postgres under the caller's own RLS, so the headers keep reporting true totals (outstanding balance, all-time spend, unbilled hours) now that a page only ever receives one 50-row slice. Applied remotely via `supabase db push`. |
| Time page project filter | Moved from in-memory filtering to a `tasks!inner` join in the query — the old "fetch every entry, then filter" approach cannot survive pagination. A malformed `?project=` (not even a UUID) is now treated as no filter instead of handing PostgREST a cast it rejects. |

### Ops hardening (branch `feat/ops-hardening`)

| Change | Notes |
|---|---|
| `lib/log.ts` — structured logger | One line of JSON per event with a stable `event` key and normalized error details (`Error` → `message`/`name`/`stack`, Supabase errors keep `code`/`details`/`hint`, newlines escaped so a failure never splits across log lines). Context keys cannot spoof `level`/`event`. `formatLogRecord` is pure and pinned by `test/log-simple.test.ts`. |
| All 89 `console.error` sites migrated | Across 26 files in `app/` and `lib/`. The messages people already wrote became the `event` keys, so grepping the old strings still works — the difference is that Vercel can now filter and group on fields instead of us regexing prose. `console.error` survives only inside `logError` itself. |
| `instrumentation.ts` — `onRequestError` | Uncaught server errors (route handler, server action, RSC render, proxy) were only reaching Next's default stderr. They are now logged as `unhandled request error` with path, method, route type, and React's error digest — which is what identifies an error whose message React stripped. |
| `app/api/health/route.ts` | Public, unauthenticated liveness probe: `200 {status:"ok", database:"up"}` when a head-count query reaches PostgREST/Postgres (RLS hides the rows; the query still runs — verified live with the anon key), `503` with `down`/`unconfigured` otherwise, `Cache-Control: no-store`. Point a free uptime monitor at it — that is the step which turns downtime into an alert, and it needs an account on your side. |
| Drift check in CI | `.github/workflows/drift.yml` + `lib/drift.ts` (pure summariser, tested) + `scripts/check-drift.ts` (exit 1 with a per-migration verdict). Runs on pushes/PRs to main plus a weekly schedule, so a dashboard edit is caught without a deploy. Gated on the `SUPABASE_ACCESS_TOKEN` repo secret; without it the job prints a notice and passes. The whole recipe (token env var → `link --yes` → `migration list --output-format json`) was verified end-to-end against the real project from a clean, non-interactive environment; the drift verdicts were exercised with a fake migration file and a doctored JSON input. |
| `docs/operations.md` — runbook | Where logs live and how they are formatted, the health endpoint and monitor setup, the Sentry extension point, enabling the drift check, and backups/restore. The backup section is blunt about the facts: the free tier takes **no** automatic backups, a dump needs Docker/Podman (`supabase db dump`) or libpq (`pg_dump` over the pooler) — **neither exists on this machine, so no dump has ever been taken** — Storage object bytes are not in a dump, and a dump must never become a commit or CI artifact in this public repo. Includes a restore-drill checklist. |

Suite: 58 → **70 tests**. Test counts quoted elsewhere in the audit were stale at 50 (the pagination batch had taken it to 58) and are refreshed.

Two corrections to earlier assumptions, both from running things instead of trusting memory: `supabase db dump` **requires Docker/Podman** (it failed here with `docker: command not found`; `migration list`/`db push` do not need Docker, but `db dump` does) — the runbook documents both the Docker and the libpq path as a result. And the CLI's credentials live in the macOS keychain, which is exactly why CI must receive `SUPABASE_ACCESS_TOKEN` as a secret rather than inheriting anything local.

### Exports & reporting (branch `feat/exports-reporting`)

| Change | Notes |
|---|---|
| `lib/csv.ts` | `csvCell` / `toCsv` (RFC 4180 quoting, plain decimal numbers, null → empty cell) plus the dated `text/csv` attachment headers, shared by every export route — the admin signups export dropped its local copy for this one. Pinned by `test/csv-simple.test.ts`. |
| `lib/period.ts` | Day arithmetic on `YYYY-MM-DD` strings: ISO-week starts, month bounds, inclusive day lists, Manila-day bucketing of timestamps, `resolveRange` (validates `?from=`/`?to=`, caps the span at 24 month buckets) and `resolvePeriodRange` (timesheet windows — a malformed or future `?start=` collapses to the period containing today). Replaces the `monthKey`/`monthLabel` copy the expenses page carried. `test/period-simple.test.ts`. |
| `lib/reports.ts` | Pure builders: `buildTimesheet` (entries → project × day minute matrix, rows sorted by hours), `buildPnl` (income per client, expenses attributed through their project, an Overhead row for the rest; rows always foot to the totals because `invoices.client_id` is `NOT NULL ON DELETE RESTRICT` and archived clients stay in the query), `buildCashflow` (monthly in/out buckets over the range), and `summarizeTaxes` (output tax grouped by each invoice's snapshotted label+rate, footing to the stored `tax_amount`). `test/reports-simple.test.ts`. |
| `lib/export.ts` | `fetchAll` walks PostgREST in 1000-row pages until a short page says the data has run out; a query error or the 50 000-row safety stop returns null so the route answers 500 instead of shipping a truncated file. Tested against stub pages. |
| Four export routes | `/expenses/export`, `/invoices/export`, `/time/export`, `/reports/export` — session-gated via `getClaims` (401 without one, verified live against `next start`), honouring the list's current `?q=` / `?project=` filter. The report route runs the same loader and builders as the page, so the file cannot drift from the screen. |
| Timesheet view | `?view=timesheet&period=week|month&start=` on `/time`: projects as rows × Manila-day columns, totals row, billable/non-billable footer, prev/next period links that never navigate past the current period, and a List/Timesheet toggle that carries the project filter. Range bounds are fetched as fixed `+08:00` instants so the matrix buckets exactly what the query fetched. |
| `/reports` | P&L cards + per-client breakdown, a monthly cash-flow table with shared-scale in/out bars (no chart library — none is installed), and an output-tax summary by rate with a footnote saying plainly that BIR form generation is not built. Preset range links, `from`/`to`/client filters, per-section CSV exports. A query failure renders an explicit error card rather than a table of zeroes — a failed report must not read as "no activity". |
| Nav | "Reports" link between Expenses and Settings. |

Suite: 70 → **101 tests**. Three audit lines move to ⚠️ rather than ✅ on purpose: accounting-package export formats (QBO/OFX) do not exist, BIR pre-filled forms cannot be claimed without requirements, and everything new is CSV-only.



- **"Editing timer-generated entries" was never missing.** `update_manual_entry` only requires a stopped, unbilled entry, and the time list filters out running timers. The ❌ came from inferring behaviour from the function's name instead of reading its SQL.
- **`invoice_items.time_entry_id` is dormant.** The column exists, is indexed, has `on delete set null` and a comment promising line-level provenance to tracked time — but nothing in `app/` or `lib/` ever writes it. Billing groups many entries into one line, so a single FK cannot express the relationship; the design changed and the column was left behind. Consequence: **you cannot tell which line on an existing invoice came from tracked time.** The editor therefore replaces lines without touching time links, and releasing hours back to the unbilled pool remains void's job.

### Reset-link hardening (branch `fix/reset-password-hardening`)

Reported as "the reset link just goes back to the landing page without letting anyone change their password". Three separate things were wrong at once, and only two of them are in this repo.

| Change | Notes |
|---|---|
| `app/auth/confirm/page.tsx` | Where the emailed link lands now. Supabase answers `/auth/v1/verify` with the session in the **URL hash** (`303 → …/auth/confirm?next=/reset-password#access_token=…`), and a fragment is never sent to a server — so the page completes it in the browser with `setSession` and hands over to `/reset-password`. Reading it here also removes the dependency on a verifier cookie written when the email was requested, which is what makes the link work from any browser or device. |
| `components/auth-link-catcher.tsx` | Mounted in the root layout. When Supabase will not accept the redirect the app asked for it silently swaps in the **Site URL**, so the session lands on the home page — the reported symptom, exactly. This forwards that fragment to `/auth/confirm` rather than letting it die in the address bar. Narrow on purpose, since it runs on every page; widened to invite links in the next section. |
| `app/forgot-password/actions.ts` | The request now goes through the session-less client instead of the PKCE one, so Supabase does not attach a `code_challenge`. That is the other half of being device-independent: a PKCE `code` can only be exchanged by the browser holding the verifier cookie. |
| `app/auth/callback/route.ts` | Reduced to the legacy path. Links already in inboxes carry a PKCE `code`, which their requesting browser can still exchange server-side; with no `code` the route hands off to `/auth/confirm`, and the browser carries the fragment across that redirect (a 3xx Location with no fragment inherits the original's). |
| `lib/supabase/client.ts` | `detectSessionInUrl: false`. One deliberate consumer of a recovery fragment instead of an accidental one: with detection on, whichever page happened to instantiate a browser client first would swallow the session and leave the user signed in on a page with no password form. |
| `components/link-expired-card.tsx` | One explanation for an unusable link, shared by `/reset-password` (no session) and `/auth/confirm` (refused, already used, or no token at all). |
| `lib/safe-next.ts`, `test/safe-next-simple.test.ts` | `?next=` is only ever followed when it is a path inside the app: `//host` and `/\host` are rejected along with absolute URLs. |

**Why the template was not changed.** The tidy fix is Supabase's documented one — point the Recovery template at `/auth/confirm?token_hash={{ .TokenHash }}` and call `verifyOtp` server-side. `PATCH /v1/projects/{ref}/config/auth` refuses it: *"Email template modification is not available for free tier projects using the default email provider."* So the whole fix had to live in the app, and it has to work with the fragment Supabase sends.

**Measured, not assumed.** A recovery link was minted with the admin API (no email sent) and followed with no cookies, imitating a different device: `303 → …/auth/callback?next=/reset-password#access_token=…&type=recovery`. The old route read only `?code=`, so every fragment-shaped click fell through the `!code` branch to `/forgot-password?expired=1` — "This link has expired" — while a PKCE-shaped link worked only in the browser that asked for it.

**A second, quieter fault in the same URL.** Whichever redirect the app asks for must also be listed in Dashboard → Authentication → URL Configuration, and the fallback when it is not is not an error: GoTrue replaces it with the Site URL. Two measured cases: `http://localhost:3000/auth/confirm` is **not** honoured even though `http://localhost:3000/*` is listed there, and any preview-deployment origin is not listed at all. Both end with the session sitting on the home page, which is the report. `AuthLinkCatcher` now catches that, but the entry itself is the thing to fix.

End-to-end verified in headless Chrome against the local dev server with real minted links: valid fragment → reset form; refusal fragment → expired card; `/auth/confirm` with no token → expired card; fragment dropped on the site root → forwarded, then the form; legacy `/auth/callback` with a bad code → `/forgot-password?expired=1`.

### Invite link (branch `fix/invite-link-flow`)

Found while reading the mailer config for the section above: the invite email carries a **link and nothing else** — no template in this project fills `{{ .Token }}`, and the free tier refuses template edits — while `app/signup/actions.ts` finished signup with `verifyOtp({ email, token, type: 'email' })`, a one-time code typed by the invitee. The first person invited would have met a form waiting for a code that was never sent. Nobody outside had hit it yet: both `beta_signups` rows and all three auth users are the owner's own addresses.

| Change | Notes |
|---|---|
| `app/admin/actions.ts` | `emailRedirectTo` points at `/auth/confirm?next=/reset-password` instead of `/signup?email=…`. The link is now the whole sign-up — GoTrue verifies it, `/auth/confirm` turns the fragment into a session, and the set-password form turns that into a password. |
| `components/auth-link-catcher.tsx` | Renamed from `recovery-link-catcher.tsx` and widened to carry `magiclink`/`signup` fragments as well as `recovery`. Still deliberately narrow — it runs on every page — but an invite sent from a host outside the redirect allow-list (localhost included) has its session dropped on the site root, and without this the invitee would have no way forward. It also rescues invites sent before this change, whose links still point at `/signup`. |
| `app/signup/page.tsx` | No longer a form. Beta access is invite-only and the invite is a link, so there is nothing to type: the page says so and sends someone without an invite to `/join`. |
| `app/signup/actions.ts`, `app/signup/signup-form.tsx` | Deleted — the code path cannot be satisfied by any email this project can send. Recoverable from git if a custom SMTP provider ever makes `{{ .Token }}` editable again. |
| `components/link-expired-card.tsx` | "Reset links work once" → "Email links work once": the card is the invitee's dead end too (an invite link that was already used), and its way out — request a fresh link — works for both, because the invited account already exists. |
| `app/login/login-form.tsx` | "No account yet? Sign up" → "Been invited? Start here". Self-serve signup does not exist, so the login page should not offer it. |

Verified end-to-end against the dev server with real minted invites and a throwaway user (created through the admin API, deleted afterwards): an allow-listed invite lands on the set-password form; an invite whose redirect is *not* allow-listed is dropped on the site root and picked up from there by `AuthLinkCatcher`; an invite sent before this change — its link still pointing at `/signup` — is rescued the same way; and `/signup` with no fragment shows the new card. The first is the only case that needs a warm dev server: on the very first cold render of the route it had not finished inside the harness's virtual-time budget, and it passed on the re-run.

### Bugs found while doing this

- **`update_manual_entry` reported success for writes that never happened.** It had no `if not found then raise`, unlike `start_timer`/`pause_timer`/`resume_timer`. A stale edit form, an entry invoiced since the page loaded, or one deleted in another tab returned void, and the action still answered "Time entry updated." Fixed by the migration above.
- **`initial.sql` was invisible to the migration system**, and there was **no migration pipeline at all** — CI lints and builds only, with no `db push`, no `config.toml`, and no drift check. All 16 migrations had been applied by hand with an empty history table, so the CLI believed every one was pending; a naive `db push` would have replayed them against objects that already existed. Baselined instead.
- **`unauthorized()` hardcoded HTTP 401**, discarding the status on the auth result, so an unconfigured API answered `401` where it should have been `503`. Caught by a smoke test of the failure paths; replaced with `authFailure()`, which preserves the status.
- **The CodeQL workflow could not match configurations on `main`**, so the code-scanning check failed on every pull request. Fixed by the CI change above. Whether `main`'s configuration comes from this workflow or from GitHub's *Default setup* could not be determined without repository-settings access — if both are configured, they will keep conflicting until one is removed.
- **Password reset was broken twice over, and neither cause was in the app.** Supabase reports a verified recovery link as a `303` whose session sits in the **URL fragment**, which no route handler can read — and it silently redirects to the Site URL instead of the requested URL when that URL is not in the allow-list. Either one alone produces "the link just goes to the landing page". Both are recorded in the hardening section above.
- **Invite emails asked for a code they did not contain** — found while reading the mailer config for the line above, and fixed in [Invite link](#invite-link-branch-fixinvite-link-flow). `app/signup/actions.ts` finished signup with `verifyOtp({ type: 'email' })`, a code typed by the invitee, but the project's `invite`, `magic_link` and `confirmation` templates all carry only `{{ .ConfirmationURL }}`; `reauthentication` is the only template with `{{ .Token }}`. Since the invitee's account is created when the invite is sent, the link now drives the flow end to end and the code page is gone.

### The ledger look (branches `design/ledger`, `design/sweep`)

Requested as "make the app feel premium enough that people would pay", with the
brand and its colours unchanged. Both branches are presentation only: no route,
query, action, or schema moved.

The diagnosis was that hierarchy had been drawn by **fading Ink** — secondary
text was Ink at 50–75% over a green canvas, which renders as translucent
grey-green and drops under 4.5:1. So the fix was a system *between* the four
brand colours, not a different palette.

| Change | Notes |
|---|---|
| `app/globals.css` | A five-step Ink ramp mixed toward the canvas rather than toward grey, `line`/`line-strong` hairlines, `canvas`/`panel` surfaces, a real type scale (12/13/15/17/22/28/34), three radii, and three depths, all as `@theme` tokens. The four brand values are byte-identical to before, plus `mango-strong` (`#E9A82A`) which was already in use as Mango's hover. |
| `lib/ui.ts` | Every shared class string rewritten on the tokens: `panel`/`card`, `meta`, `panelHeader`/`panelTitle`, the button set (`btnPrimary`, `btnMango`, `btnSecondary`, `btnGhost`, `btnDanger`), `input`, `tableHead`/`th`/`rowHover`, `alertError`/`alertOk`. |
| Dashboard, invoices | The two screens restructured first: four stat cards became one hairline-divided strip, the month's figures became a definition list, and invoice rows read as a ledger — tabular figures right-aligned, a balance in Ink when it is owed. |
| The rest of the app | Swept onto the same tokens: ~63 files, so the ramp, hairlines, radii, and sentence-case meta labels are now one vocabulary everywhere. Five pages that had grown their own field/label/error/CTA strings now import the shared ones. |
| `lib/fonts.ts` | Figtree retired: the body face is Geist (already set on `<html>`), and Bricolage is kept for page titles, hero figures, and the invoice document. |
| `app/(app)/loading.tsx`, `dashboard/loading.tsx`, `error.tsx` | New. Before this, a click showed nothing until the server in Sydney answered; now the shape of the next screen paints immediately, and a failed render says so inside the frame instead of looking like a broken product. |
| `app/(app)/layout.tsx` | The profile and active-timer reads were independent but sequential — one wasted round trip to `ap-southeast-2` on every cold load. Now `Promise.all`. |
| Tailwind v4 important modifier | Fixing the sweep turned up 32 `!px-*` / `!py-*` classes that had been silently ignored since the v3→v4 upgrade — v4 moved the modifier to the end of the utility (`px-2.5!`). Every dense table button had therefore been rendering at its full size. |
| `app/page.tsx` (branch `design/landing`) | The marketing page swept last, after its pending local edit had landed as its own commit (`29ed521`, the hero's "Free beta" badge removed). It was the final home of Figtree and of hand-written hexes; it now uses `canvas`/`ink`/`sprout-deep`/`mango`/`mango-strong` and the shared field and Mango CTA from `lib/ui`. Every computed colour is byte-identical to what it rendered before. |

**The v4 important-modifier bug was found by checking the rendering, not the
source.** A browser pass that collected every class on each workspace route and
looked each one up in the stylesheet reported `/reports` with two classes that
did not exist — every other page was clean, because only dense table controls
used them. Nothing in lint, types, or the build could have caught it: the class
names are strings.

`docs/design.md` records the tokens, the two colour rules, and the checklist.

## Auth email moved off Supabase's sender

Requested as "I don't want the Supabase email styling" for invites and password
resets. Supabase's auth service sends both, in its own template, and the free
tier gates both the template editor and custom SMTP — so there is no setting
that restyles them. The only way is to stop asking Supabase to send them.

Supabase separates *making* a link from *sending* it. `generateLink` returns the
same URL `signInWithOtp` / `resetPasswordForEmail` would have emailed, without
dispatching anything, so the link can ride the app's own Resend config — our
sender, our design — while still landing on `/auth/confirm`, which turns it into
a session exactly as before.

| Change | Notes |
|---|---|
| `lib/auth-link.ts` | `generateAuthLink({kind, email, redirectTo})` — mints an `invite` or `recovery` link via the admin API. Gated on `adminClientConfigured()`; until `SUPABASE_SERVICE_ROLE_KEY` is set it returns `notConfigured` and the caller says so rather than crashing. |
| `lib/auth-email.ts` | The two messages: `renderInviteEmail` and `renderResetEmail`. Table-based with inline styles like `lib/call-email.ts`, in the four brand colours, with a Mango button. |
| `app/admin/actions.ts` | `signInWithOtp` → `generateAuthLink` + `sendEmail`. Checks Resend first (2 ms, no network) so an unconfigured app fails before minting a link. |
| `app/forgot-password/actions.ts` | `resetPasswordForEmail` → `generateAuthLink` + `sendEmail`, keeping the property that matters: an unknown address is answered exactly like a known one, so nobody can probe which emails have accounts. That now also covers the send-failure case. |
| `components/auth-link-catcher.tsx` + `lib/auth-link-shared.ts` | **The subtle part.** `generateLink` only ever preserves a *bare origin* in `redirect_to` — ask for `…/auth/confirm?next=/reset-password` and it hands back `https://host`. The path and query are dropped, so the session always arrives at the site root. The catcher is what forwards it, and it did not carry `type=invite` (that is what `generateLink` labels an invite's verify URL; the old OTP flow produced `magiclink`). Without that one word, an invited person would land on the marketing page holding a session nothing claimed. |

**Verified against the live project, not just the types.** `generateLink`
returns a working `action_link` for both kinds and creates the user for
`invite`; the rendered message carries that link in HTML and plain text and uses
the brand colours. The redirect-stripping above was found by inspecting the
generated URL's `redirect_to` parameter for a full path, a bare origin and a
localhost path — only the bare origin survived. The unstyled path was confirmed
in a browser: with `RESEND_API_KEY` unset the invite stops at
"Email is not configured yet" and never mints a link.

Two things this does **not** change. Auth mail now bypasses Supabase's own
rate limiting (`rate_limit_email_sent`), so Resend's limits are the only ones —
the invite path still reports its rate-limit error honestly. And the plain-text
part of each email shows the underlying `…supabase.co/auth/v1/verify?token=…`
URL, which is unavoidable while Supabase performs the verification; the OTP
emails had the same shape.

**Also fixed here:** the admin console's invite copy still said "We email them a
one-time code", which was never what the flow did and is certainly not now.



### Billing automation suite & multi-currency (branch `feat/billing-automation-suite`)

| Change | Notes |
|---|---|
| Quotation email + follow-up nudges | `sendQuotation` emails a branded PDF quote with a portal deep link; the `quotation-followup` job nudges unanswered `sent` quotes after `quoteFollowupDays` (pref-gated, fires once). |
| Quote → project on accept | `setQuotationStatus` creates and links a project when an accepted quote has none (`quoteAutoProject` pref); best-effort, never fails the status change. |
| Recurring auto-send + run-now | Per-template `auto_send` flag AND the `autoSendRecurring` user pref both required; failures degrade to the draft-ready notification. `runRecurringNow` drafts immediately without moving the schedule; "Make recurring" seeds a template from any invoice or accepted quotation. |
| Progress billing | `progress-billing` job drafts `fixed_rate / phases` per completed phase, capped at the remaining unbilled balance; `project-final` now bills only the remainder at completion. |
| Focus billing card | To-dos tab surfaces overdue invoices then send-ready drafts (max 6). |
| Multi-currency completion | Currency switch reprices every line in invoice/quotation/draft editors via `convertAmounts`; `createInvoice` converts project hourly rates client→invoice currency server-side; FX gained an open.er-api fallback for non-ECB currencies (AED/SAR/VND); `moneyLabel` shows per-currency symbols, never converts for display; home currency is for computations (reports, margin) and `≈` hints. |
| Home-currency re-denomination | `redenominateCurrency` (`lib/currency-migration.ts`) converts every record still in the old currency when Settings → Home Currency changes — clients, projects, rate card, invoices + items/payments/claims, quotations, expenses, recurring lines. Idempotent per `from`-currency rows; runs before the profile write so retries are safe. |
| Quotation webhook events | `record_quotation_event` trigger emits `quotation.created/sent/accepted/declined/converted/updated/deleted`; `public_token` stripped; EXECUTE revoked like the other trigger functions. |
| FX SSRF fix | Pair rates are derived from pivot rate tables (EUR/USD) so no request URL contains user-influenced data — clears the CodeQL request-forgery alert. |
