# WorkSprout — Finish Plan

The app is feature-rich but uneven: the client-facing money loop is half-closed, email is shipped but switched off, and there is no scheduler or notification layer. This plan finishes what exists before adding anything new.

**Rule for every phase:** ship it, test it, then start the next. No phase is "done" until its acceptance criteria pass.

---

## State of the system (verified)

| Area | Status |
|---|---|
| Clients, projects, phases, tasks, subtasks | ✅ complete |
| Time tracking + timer (start/pause/resume/stop) | ✅ complete |
| Invoices, tax snapshot, PDF, email, payments | ✅ complete, email env-gated |
| Expenses + receipts + reports + CSV exports | ✅ complete |
| Focus (todos, calls), client portal, QR payments | ⚠️ claim review loop unfinished |
| Integration API (read events, create client/call) | ⚠️ partial — no webhooks, 2 write endpoints |
| Scheduler / jobs | ✅ Vercel cron → `/api/cron`, `automation_runs` ledger |
| In-app notifications | ✅ bell + `/notifications`; claims trigger, cron reminders |
| Inbound email / AI triage | ❌ none |
| Tests | ⚠️ 129 unit tests pass; server actions and DB writes untested |
| Backups | ❌ runbook written, never exercised |

`bun test` → 129 pass. `tsc --noEmit` → clean. So the base is healthy; these are gaps, not breakage.

---

## Phase 0 — Unblock production (1 day)

Nothing else matters if email and the API are dead in production.

- [x] Rotate `RESEND_API_KEY` in Vercel (the old value was the literal `[SENSITIVE]` placeholder) and set `EMAIL_FROM` to `WorkSprout <onboarding@resend.dev>` in Vercel and `.env`. Verified with a real send to the account owner. **Still open:** the Resend account has no verified domain, so this only delivers to the owner — clients are not reachable until a domain is verified.
- [x] `SUPABASE_SERVICE_ROLE_KEY` is already set in Vercel.
- [ ] Supabase → Auth → URL Configuration: set Site URL to `https://work-sprout.vercel.app` and add `https://work-sprout.vercel.app/auth/confirm` + `https://work-sprout.vercel.app/**` to Redirect URLs. *(Needs dashboard access or a personal access token.)*
- [x] `GET /api/health` → 200 and `GET /api/v1/me` unauth → 401 on production; outbound email verified via the Resend API; password reset triggered (confirm inbox).
- [ ] Send a real invoice and call invite through the app (needs a signed-in session with a client email).
- [x] Uptime check added: `.github/workflows/uptime.yml` pings `/api/health` every 15 min and fails loudly. Stopgap until a real monitor account exists.
- [ ] Add `SUPABASE_ACCESS_TOKEN` repo secret so the drift check runs. *(Needs a token from the Supabase dashboard.)*
- [ ] Take the first DB backup and run one restore drill (`docs/operations.md`). `libpq` is installed; **needs the database password**.
- [x] Housekeeping: local `main` reset to `origin/main` (`70f9e44`).

**Acceptance:** invoice email arrives, password reset arrives, `/api/v1/me` returns 200, monitor is green, one restore verified. **Domain caveat:** until a sending domain is verified, email only reaches the Resend account owner; treat client-facing email as not production-ready.

---

## Phase 1 — Close the money loop (3–5 days)

The only unfinished feature with a financial failure mode.

### 1.1 Atomic claim confirmation
- [x] Migration: `public.confirm_payment_claim(p_claim_id uuid)` and `public.reject_payment_claim(p_claim_id uuid)`, both `security definer`, `set search_path = ''`, `select … for update`, verify `auth.uid() = user_id` and `status = 'pending'`, insert the payment, update the claim, return the payment id. *(Shipped in `20261203120000_claim_review.sql`; confirm returns `{payment_id, invoice_id}` so the caller can revalidate the right page.)*
- [x] Belt-and-braces: unique partial index on `payment_claims(payment_id) where payment_id is not null`.
- [x] Rewrite `confirmPaymentClaim` / `rejectPaymentClaim` to call the RPCs. The auth check is now inside both functions.
- [x] Dedupe public submissions: partial unique index on `(invoice_id, reference_number) where status <> 'rejected'`; `23505` maps to "That payment was already submitted — we'll review it." Rejected claims are excluded so a corrected resubmission is allowed.

### 1.2 Make claims visible
- [x] Event trigger: `payment_claims` inserts/updates → `payment.claimed` / `payment.claim_reviewed` events (dedicated trigger function, `record_event` untouched).
- [x] Add a `notifications` row on claim insert — shipped in Phase 2 (`notify_payment_claim` trigger).
- [x] Pending-claim badge on the invoices list and a dashboard banner ("N payments to review" → `/invoices`).
- [x] Invoices list fetches pending counts for the visible page in one query, not N.

### 1.3 Close the loop for the client
- [x] Extend `invoice_public` RPC to return the latest claim status for that invoice.
- [x] `/i/[token]` shows "Payment submitted — awaiting confirmation", "Payment confirmed", or "We couldn't verify that payment — please contact us." The pay form is hidden while a claim is pending.
- [x] Keep the screenshot for audit on reject (do not delete).

**Acceptance:** a claim can be confirmed exactly once under a double submit; a second confirm returns an error and creates no payment; the freelancer sees a badge without opening the invoice; the client sees the outcome. **Verified against the live database in a rolled-back transaction:** first confirm records exactly one payment, second confirm is refused, duplicate reference is blocked, `invoice_public` returns `claim.status = confirmed`. `test/payment-claims-simple.test.ts` covers the error mapping.

---

## Phase 2 — Notifications + scheduler (3–4 days)

The enabler for every reminder and automation.

### 2.1 Notifications
- [x] Migration `notifications` (`20261203140000`): `id`, `user_id`, `kind`, `title`, `body`, `href`, `read_at`, `created_at`, plus `dedupe_key` — RLS `auth.uid() = user_id`; index `(user_id, read_at, created_at desc)`; unique partial index on `(user_id, kind, dedupe_key)` so retried jobs can't double-write.
- [x] `lib/notifications.ts` — `createNotification` returns `{ inserted }` so callers can skip non-idempotent side effects (email) on replay.
- [x] Bell in `components/app-shell.tsx` with unread count (layout query); `/notifications` page with per-item and mark-all-read.
- [x] Rows are written by triggers (`notify_payment_claim` on `payment_claims` insert) and by cron jobs.

### 2.2 Cron runner
- [x] `vercel.json` `crons` → `app/api/cron/route.ts` daily at `0 23 * * *` UTC (7am Manila), gated by `CRON_SECRET` (Bearer). **Needs `CRON_SECRET` set in Vercel**; Hobby rejects sub-daily expressions at deploy time, so `*/15` is a Pro-only change — see `docs/operations.md`.
- [x] Migration `automation_runs`: `(user_id, kind, period_key)` unique, plus `status`, `ran_at`, `error`. Owner read-only via RLS; service role writes.
- [x] `lib/jobs/runner.ts` dispatcher: claim run → execute → record outcome. Stale `running` rows (15 min) and `failed` rows (1 h backoff) are reclaimable, so a killed run retries safely. Ordering inside jobs: idempotent notification first (dedupe key), then email, then `done` — a reclaim that finds the notification skips the email, so a mid-run kill loses at most one reminder, never duplicates one.
- [x] `lib/log.ts` gained `logInfo`/`logWarn`; every run logs `cron run completed`, failures log `cron job failed` and surface as `automation.failed` notifications.

### 2.3 First jobs
- [x] Overdue invoice ladder: 3 / 7 / 14 days after `due_date`, `base_status='sent'`, balance > 0. Client gets a reminder email (`lib/reminder-email.ts`, links to `/i/<token>`); the freelancer gets an in-app notification. Max one email per step; a late-discovered invoice fires only the highest reached step.
- [x] Call reminders: 24h and 1h before `scheduled_at` for `status='scheduled'` calls, in-app only. The 24h reminder requires the call to have been booked ≥24h ahead.
- [x] Daily brief: one notification per user after 7am Manila — todos due today, calls today, invoices ≥3 days overdue. Skips empty days.

**Acceptance:** `automation_runs` claims make retried cron runs idempotent; notification `dedupe_key` + claim-before-side-effect ordering means a retried or killed-then-rerun job never double-sends email or double-writes a notification. Verified by construction + unit tests on the pure window/step logic (`test/jobs-simple.test.ts`); a live kill-mid-run drill is still worth doing once against staging.

---

## Phase 3 — Real automations (1 week, three slices)

Writes with no human click, behind guards. Ship slice by slice, one commit per slice, so a bad automation is easy to isolate.

**Non-negotiable for every slice:** automations may create drafts and notifications, never send money-related email or mutate issued invoices.

### 3A — Shared write path + small automations
The plumbing 3B and 3C depend on, plus two low-risk jobs that prove it.
- [x] **Schema:** `time_entries.needs_review` (+ clear it in `update_manual_entry`); `calls.follow_up_todo_id` + the `call_followup` RPC.
- [x] Reuse `lib/jobs/runner.ts` as the executor — it already claims `automation_runs` and scopes to a `user_id`. No second dispatcher; `lib/automations/` only for logic shared by jobs.
- [x] Extract invoice creation from `createInvoice` (`app/(app)/invoices/actions.ts`) into `lib/invoice-draft.ts` taking `(userId, input)`; the server action becomes a thin wrapper. It writes `automation_period` as null when unset; the one combined migration ships the column with 3A.
- [x] **Auto-stop runaway timer:** open `time_entries` older than 8h → stop at start + 8h, flag the entry for review.
- [x] **Call completed → follow-up todo.**
- [x] One small test per automation; auto-stop must leave `invoice_id` untouched.

### 3B — Draft invoices from work
- [x] **Schema:** `invoices.automation_period` + the partial unique index on `(user_id, automation_period)`.
- [x] **Weekly draft invoice from unbilled time:** billable, uninvoiced entries → draft via the shared create path. Draft only, never sends.
- [x] **Project finished → draft final invoice:** all tasks done → propose a draft; never auto-archive.
- [x] Period keys `weekly:<iso-week>:<client>` and `project-final:<project>`; the DB index, not a code check, is what stops a retry from double-drafting.

### 3C — Recurring invoices
The biggest slice; keep it separate.
- [x] **Schema:** `recurring_cadence` enum + `recurring_invoices` table (RLS, updated-at trigger).
- [x] `recurring_invoices` template table (`client_id`, `lines jsonb`, `cadence`, `next_run_on`, `auto_send`) + UI at `/invoices/recurring`.
- [x] Generate through the shared create path; period key `recurring:<template>:<next_run_on>`; unique draft per period enforced in the DB.
- [x] Cadence calculated in Asia/Manila. Ship `auto_send` defaulting to false — draft-only until approve-first says otherwise.

**Acceptance per slice:** idempotent, auditable, reversible. No automation can create a second invoice for the same period.

---

## Phase 4 — Integration surface (1 week)

Make the app genuinely automatable from n8n / Make / Zapier.

- [x] Extend `record_event` triggers to `payment_claims`, `payment_methods`, `projects`, `tasks`, `todos`. Skip `time_entries` unless needed (volume).
- [x] **Push webhooks:** `webhook_endpoints` (`user_id`, `url`, `secret`, `events[]`, `active`) and `webhook_deliveries` (`status`, `attempts`, `next_attempt_at`). HMAC-SHA256 signature, exponential backoff, dead-letter after N attempts. Reject non-HTTPS and private IPs (SSRF).
- [x] More write endpoints, all reusing `lib/api-mutations.ts`: projects, tasks, time entries, expenses, invoices (create only). Update/delete for clients and calls.
- [x] Update `openapi/work-sprout.v1.yaml` and `docs/integration-api.md` in the same commit as each endpoint.
- [x] Rate limiting on `/api/v1` (simple per-key token bucket).

**Acceptance:** an n8n workflow can subscribe, receive a signed `payment.claimed`, create a task, and retry safely. Contract and docs match the routes.

---

## Phase 5 — Inbound email + AI triage (2–3 weeks)

The "one space" promise. Builds on Phases 2–4.

### 5.1 Inbox
- [x] Enable Resend receiving on a subdomain; set MX. *(app side done — the `in.worksprout.app` MX records and Resend inbound domain still need to be configured in Resend + DNS; see `docs/operations.md`)*
- [x] `app/api/webhooks/resend/inbound/route.ts` — verify signature, dedupe on Resend id / `Message-ID`.
- [x] Migrations: `inbox_threads`, `inbox_messages`, `inbox_actions`; add `message_id` as a fourth `attachments` parent.
- [x] Per-user address routing (`you@in.worksprout.app`). Tenant isolation by `user_id`.
- [x] Inbox UI: thread list, message view, reply via Resend threaded reply.
- [x] Match sender to `clients.email`; propose "create client" when unknown.

### 5.2 AI (approve-first)
- [x] Provider module: `AI_BASE_URL` / `AI_MODEL` (local vLLM/Ollama) with AI Gateway as default. One code path. *(implemented as a plain OpenAI-compatible `/chat/completions` call in `lib/ai/provider.ts` — same env contract, no `ai` SDK, matching the repo's no-SDK convention; output validated by `parseTriageProposal` instead of Zod)*
- [x] `lib/ai/triage.ts`: classified proposal → `{ intent, is_lead, urgency, summary, reply_draft, proposed_actions[] }`.
- [x] Persist the proposal + model + prompt version in `inbox_actions` (kind `triage`, chips embedded in payload).
- [x] Action chips execute through existing mutations after approval: create client, book call, draft invoice, add todo.
- [x] Spam/dedupe filter **before** the model call (sender patterns + `Auto-Submitted` header; one triage row per message). Per-user daily spend cap via `ai_usage_daily` (`AI_DAILY_TOKEN_CAP`, default 100k tokens/day).

### 5.3 Guardrails
- [x] Never auto-send a reply. *(the model only produces `reply_draft`, shown with a copy button — sending still goes through the reply box)*
- [x] Never let the model write to invoices, payments, taxes, or numbering. *(draft_invoice goes through `insertInvoiceDraft` as `status: 'draft'` only, idempotent via `automation_period = ai-inbox:{action}:{chip}`; taxes come from the profile, never the model)*
- [x] Treat email content as untrusted input; only approved, typed actions execute. *(email body is quoted in the prompt under an explicit untrusted-content instruction; `proposed_actions` are whitelisted kinds re-validated by `parseTriageProposal` and executed only via `approveInboxChip`)*
- [x] Attachments go to Storage, scanned/limited by type and size. *(done in 5.1 — mime allowlist + 10 MB cap enforced before upload)*

**Acceptance:** a real client email lands in the inbox, is matched to the client, produces a summary + draft reply + at least one proposed action, and nothing leaves without a click.

---

## Phase 6 — Calendar, hardening, tests (1 week)

- [x] Per-user ICS subscribe feed (`/api/calendar/<token>.ics`) from `calls`; `profiles.calendar_token`, enable/reset/disable in Settings.
- [x] Google Calendar two-way **only if demanded** — deferred per the plan default; ICS subscribe is the surface.
- [x] Account lifecycle: email change (Supabase confirm-link flow), account deletion (Storage cleanup → `auth.admin.deleteUser` cascade). Session management and MFA remain open — Supabase exposes no session inventory API and MFA needs a client-side TOTP flow; both are real features, not checkboxes.
- [ ] Integration tests: local Supabase (or a test project) driving the money actions — claim confirm, payment, invoice create. This is the gap that hid the confirm race. **Blocked:** needs Docker (`supabase start`) or a dedicated test project — neither is available in this environment.
- [x] Client contacts model (`client_contacts`) only if CRM sync is actually requested — deferred, still unrequested.
- [x] Sentry (optional) — skipped; `logError`/`instrumentation.ts` coverage is the chosen observability path for now.

---

## Explicit non-goals

- An n8n/Make clone or a visual workflow builder.
- A general CRM, booking page, or email-marketing suite.
- Spreadsheet UI (Sheets is an export/sink via automation, not a feature).
- Multi-currency (PHP is deliberate).
- Direct database access for external tools — the API stays the supported surface.
- Auto-sending client-facing prose.

---

## Working agreements

- One branch per phase; migrations via `supabase db push`; drift check green before merge.
- Every new endpoint ships with OpenAPI + `docs/integration-api.md` in the same PR.
- Every automation ships with an idempotency key and an audit row.
- Money paths get a test before they ship.
- Secrets stay in Vercel / `.env` (gitignored), never in a commit or CI artifact.
- Update `docs/feature-audit.md` when a row changes status.

---

## Open decisions

1. Inbound address: shared `in.worksprout.app` alias (cheap) vs custom domain per user (better, more ops). **Default: shared.**
2. AI: cloud model vs local 7B. **Default: cloud triage, local optional via `AI_BASE_URL`.**
3. Google Calendar two-way: required or is ICS enough? **Default: ICS only until asked.**
4. Recurring invoices: ship in Phase 3 or defer to demand? **Default: Phase 3, draft-only.**
5. Notification delivery: in-app only, or in-app + email digest? **Default: in-app first, daily email opt-in later.**

---

## Sequence summary

```
Phase 0  Unblock production       1 day
Phase 1  Close the money loop     3–5 days
Phase 2  Notifications + cron     3–4 days
Phase 3  Real automations         1 week
Phase 4  Integration surface      1 week
Phase 5  Inbound email + AI       2–3 weeks
Phase 6  Calendar + hardening     1 week
                                   ~7–8 weeks
```

Start at Phase 0. Do not begin Phase 5 before Phase 2's runner exists — the inbox needs somewhere to deliver and something to execute.
