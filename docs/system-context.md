# WorkSprout — system context

A briefing for an AI collaborator who has not seen this repo. Read
`AGENTS.md` for the repo rules (notably: this is Next.js 16, so read the
version-matched docs in `node_modules/next/dist/docs/` before writing App
Router code). Deeper references live in `docs/` — links are at the bottom.

---

## 1. What this is

WorkSprout is a workspace for **solo freelancers and small studios**, built
around the full client-money loop:

> client → project → tracked time → invoice → payment → report

It is deliberately **not** a CRM, booking system, or email-marketing suite.
When a freelancer needs those, the product feeds an external tool (n8n / Make
/ Zapier) through a signed integration API. The product promise is "one space"
for the work and the money, without the enterprise bloat.

**Market assumptions (deliberate, not incidental):**

- **Multi-currency billing, PHP-first.** Each workspace has a home currency
  (`profiles.currency`), each client/invoice/quotation/expense/rate carries its
  own (`lib/currency.ts`, 20 ISO codes). Mixed-currency totals aggregate via
  `lib/fx.ts` — Frankfurter (ECB) rates with an open.er-api.com fallback for
  non-ECB currencies, cached daily in `fx_rates` — and totals display with
  each currency's own symbol. Home currency drives *computations* (reports,
  margin, `≈` hints) and, on change, re-denominates every record still in the
  old currency at today's rate (`lib/currency-migration.ts`).
- **Payments can arrive in any currency.** `payments.amount` always settles
  in the invoice's currency (balances never change shape); the paid side is
  stored alongside — `currency`, `paid_amount`, `fx_rate` — plus
  `amount_home`/`home_currency`, the home-currency equivalent frozen at record
  time. Clients pick the sent currency on the public pay form
  (`payment_claims.currency`); `confirm_payment_claim` converts at confirm
  time. Manual payments convert in `addPayment`/`updatePayment`.
- **Timezone: Asia/Manila.** Timer days, cron windows, invoice cadence, and
  "today" all resolve to Manila.
- One freelancer account owns its data. Clients do not have accounts; they get
  public links or a short portal code. There is no team/multi-seat model.
- Primary deployment: Vercel + Supabase.

---

## 2. Stack and architecture

| Layer | Choice |
|---|---|
| Framework | **Next.js 16.5.0**, App Router, React 19.2.8, TypeScript |
| Styling | **Tailwind CSS 4** with a custom token layer (`app/globals.css` `@theme`, `lib/ui.ts`). No component library. |
| Data/auth/storage | **Supabase** (Postgres, Auth, Storage, RLS, Postgres functions/RPC) |
| Hosting/scheduler | **Vercel**; `vercel.json` cron → `GET /api/cron` once daily at 23:00 UTC (07:00 Manila) |
| Package manager/runtime | **Bun** (`bun dev`, `bun test`, `bun run build`) |
| Email | **Resend** (outbound + inbound webhook). Ops-gated — see gaps. |
| PDF | `pdf-lib`, generated server-side |
| AI | One OpenAI-compatible `/chat/completions` path; Vercel AI Gateway by default, `AI_BASE_URL` for local vLLM/Ollama. No vendor SDK. |

**Writes are server actions.** Every in-app mutation is a Next.js server
action, not a REST handler. The REST surface (`/api/v1`) exists only for
external integrations.

**Push invariants into Postgres.** Concurrency-sensitive paths are database
RPCs, not TypeScript: timer `start/pause/resume/stop`, atomic payment-claim
confirm/reject, `invoice_public` / `client_portal_lookup`, `call_followup`.
Follow this precedent rather than orchestrating multi-step writes in app code.

**The event log is a true outbox.** An `events` table is written by
`after insert/update/delete` triggers on invoices, payments, claims, clients,
projects, tasks, todos, calls, expenses, payment methods. Triggers also fan
events out to webhook deliveries. The event cannot be lost between the user's
write and the record because both happen in one transaction.

### How a request flows

```
browser ──> server component (Supabase session, RLS)
        └─> server action ──> Supabase (RLS + RPCs) ──> trigger: events
                                                          └─> webhook deliveries
external tool ──> /api/v1 (API key) ──> service role (explicit user scope)
Vercel cron ──> /api/cron (CRON_SECRET) ──> lib/jobs/runner.ts ──> per-user jobs
```

- The app client uses the anon key + the user's cookie; **RLS is the boundary**.
- The integration API and jobs use the service role, which bypasses RLS, so
  every query must scope to the owning `user_id` explicitly. This is a
  standing rule.
- `middleware` lives in `proxy.ts` (session refresh, safe redirects, headers).

---

## 3. Feature inventory

### Auth & accounts
- Email/password login, invite-only signup (emailed link), beta waitlist.
- Forgot/reset password with one-time emailed link.
- Email change and account deletion (Storage cleanup then auth-user delete,
  cascading all owned rows).
- New passwords are checked against HaveIBeenPwned's k-anonymity range API.
- **Not built:** MFA, session/device management.

### Clients
- CRUD, detail page, per-client outstanding balance.
- Archive vs hard delete: archive hides a client everywhere while keeping
  projects/invoices/time; hard delete cascades projects and tasks and refuses
  while invoices exist.
- A short **portal code** per client (`XXXX-XXXX`, unambiguous alphabet).

### Projects
- CRUD, hourly or fixed rate, statuses.
- Phases → tasks → subtasks with explicit `position` columns; inline rename
  and keyboard-safe up/down reorder.
- Phase/task **due dates** (new), with an inline date picker and overdue
  styling.
- **Not built:** templates, duplication, per-task rate/estimate, budget burn.

### Time tracking
- Live timer with pause/resume/stop, manual entries, edit/delete.
- Timer state lives in Postgres RPCs; the header pill and running-timer card
  share one `StopTimerDialog`.
- Runaway entries (>8h) are auto-stopped and flagged `needs_review`.
- Timesheet view by week/month (projects × Manila days, totals, billable
  split) and CSV export of both list and matrix.
- **Not built:** approval/lock, rounding rules, multi-tab timer guard.

### Invoices
- Build from unbilled time + manual lines, multiple taxes with a stored tax
  snapshot, collision-safe numbering, PDF, email, public link.
- Drafts are editable (header + line items); issued invoices are not.
- Void, payments (add/edit/delete), statuses, balance tracking.
- Public invoice page `/i/<token>` with QR payment methods, pay-proof upload,
  and a visible claim status.
- Rotatable public link (share/copy/rotate).
- **Recurring invoice templates** at `/invoices/recurring` — scheduled
  drafts, per-template opt-in auto-send, manual "Run now", and "Make
  recurring" shortcuts from any invoice or accepted quotation.
- Dunning ladder at 3/7/14 days overdue: client email + freelancer
  notification, at most one per step.
- **Not built:** credit notes, partial void, deposits/retainers.

### Quotations
- Draft → sent → accepted/declined/converted lifecycle at `/quotations`,
  emailed with a PDF and a portal deep link when the client has a hub.
- Convert-to-invoice preserves lines, taxes and notes; rate-card prices
  FX-convert into the quote's currency.
- Automation: unanswered sent quotes get a follow-up nudge after N days
  (`quoteFollowup` pref); accepted quotes auto-create a linked project when
  none exists (`quoteAutoProject` pref).
- Lifecycle events feed outbound webhooks (`quotation.sent`, `.accepted`, …).

### Payments, payment methods & claims
- Payment methods with category, label, account details, and QR uploads.
- Sensitive fields (account numbers, claim sender details, webhook secrets)
  are **encrypted at the application layer** (AES-256-GCM, key derived from
  `SUPABASE_SERVICE_ROLE_KEY`, `enc:v1:` prefix, legacy plaintext passes
  through).
- A client can submit a payment claim with reference number + screenshot.
  Claims are reviewed by the owner and confirmed/rejected through **atomic
  RPCs** (`confirm_payment_claim` / `reject_payment_claim`) with a unique
  constraint so a double-submit cannot create two payments.
- Claim screenshots are retained for audit even when rejected.

### Expenses
- CRUD, nine categories, month grouping, optional project link.
- Receipt attachments (private bucket, signed URLs, type/size limits).
- CSV export honoring the current filter.
- **Not built:** recurring expenses, mileage, reimbursable flag, vendor.

### Focus (todos & calls)
- To-dos, "add to today", calls with statuses.
- Call invites by email with an ICS attachment and a public call page.
- Calendar subscribe feed `/api/calendar/<token>.ics` (Google/Apple/Outlook
  poll it); token enabled/reset/disabled in Settings.
- Reminders at 24h and 1h; completed call automatically creates a follow-up
  to-do via an atomic RPC.
- **Not built:** notes capture after a call, reschedule UI, two-way Google sync.

### Inbox & AI triage
- Resend inbound webhook → per-user address → threads/messages with reply.
- Sender matched to `clients.email`; unknown senders offer "create client".
- AI triage (approve-first): summary, intent, urgency, lead flag, draft reply,
  and whitelisted action chips (create client, book call, draft invoice, add
  to-do). Nothing executes or sends without a click.
- Guardrails: spam/auto-submitted filter and per-message dedupe before the
  model; per-user daily token cap (`AI_DAILY_TOKEN_CAP`, default 100k);
  proposals re-validated field-by-field; invoices only ever created as
  drafts; email content treated as untrusted.

### Notifications
- In-app bell + `/notifications`, written by triggers and cron jobs.
- `dedupe_key` makes retries idempotent.
- **Not built:** notification preferences, email digest.

### Reporting
- Dashboard KPIs and business health.
- `/reports`: P&L per client plus overhead, monthly cash-flow in/out, output
  tax by rate. All CSV-exportable.
- Expenses, invoices, time entries, and timesheets also export CSV.
- **Not built:** BIR pre-filled forms, XLSX/QBO/OFX.

### Client portal
- `/portal`: no account, no session — a client enters the short code and sees
  a read-only summary of their projects, invoices, a calendar of upcoming
  calls and unpaid invoice due dates, and their next call. Each phase shows a
  **Phase Delivery Date** — the latest due date among its deliverables (tasks).
- The entered code is remembered in an `HttpOnly`, `SameSite=Lax`,
  prod-`Secure` cookie (`ws_portal_code`, 30 days) so reloads stay unlocked.

### Settings
- Business/profile and tax defaults, account (email, password, delete).
- API keys, webhook endpoints, automation preferences, calendar feed,
  feedback.

### Automations & jobs
Runs through `lib/jobs/runner.ts`, which claims an `automation_runs` row
`(user_id, kind, period_key)` so a retried or killed run cannot double-write.
Ordering is notification (idempotent) → email → done, so a reclaim skips
email that already went out.

- Timer auto-stop, completed-call follow-up to-do.
- Draft invoice from unbilled time, on a **per-user cadence**
  (off/daily/weekly/biweekly/monthly).
- Finished project → final draft invoice for the *remaining* fixed fee.
- Fixed-price projects → progress draft each time a phase's tasks all
  complete (`progressBilling` pref, capped at the unbilled balance).
- Recurring invoice templates (opt-in auto-send per template + user pref).
- Sent quotations unanswered past N days → follow-up email
  (`quoteFollowup`/`quoteFollowupDays` prefs); accepted quotations
  auto-create a project (`quoteAutoProject` pref).
- Overdue invoice ladder, payment bumps, call reminders, daily brief.
- **Hard rule: automations create drafts and notifications. They never send
  invoices or mutate issued documents** — the only exceptions are opt-in:
  recurring auto-send (template flag + user pref) and the quotation
  follow-up nudge.
- Every draft carries an `automation_period`, unique-indexed per user.
- Settings → Automation exposes cadence, due days, reminders, daily brief,
  follow-ups, and auto-stop; prefs live in one JSONB column
  (`profiles.automation_prefs`) so new automations need no migration.

### Integration API (`/api/v1`)
- Hashed API keys (shown once), managed in Settings → API keys.
- `GET /me`, `GET /events` (cursor feed), and writes for clients, calls,
  projects, tasks, time entries, expenses, draft invoices. Update/delete for
  clients and calls.
- `Idempotency-Key` support (same key + different body → 409), per-key rate
  limit (120/min, 429 + `Retry-After`).
- Push webhooks: HMAC-SHA256 signed, exponential backoff, dead-letter,
  HTTPS + public-IP checks (re-checked after DNS at send time).
- Contract: `openapi/work-sprout.v1.yaml`; guide: `docs/integration-api.md`.
- The API is deliberately **not** a database passthrough: that would bypass
  numbering, tax snapshots, derived status, and RLS.

### Public & legal
- Landing page, beta signup with Terms/Privacy consent.
- `/privacy`, `/terms`, `/cookies` and an informational cookie banner
  (strictly necessary cookies only).
- Data inventory: `docs/compliance.md`.

### Admin console
- Separate gate on `app_metadata.role`.
- Users, beta signups (CSV export), activity log, analytics, broadcast,
  feedback triage.

---

## 4. Security posture

- RLS on every user table; service-role queries must be explicitly scoped.
- Security headers + CSP in `next.config.ts`; CSP violation reporting at
  `/api/csp-report`.
- Public write endpoints are throttled in memory (burst protection only) and
  DB `CHECK` constraints are the real boundary for anonymous writes.
- Portal code in an `HttpOnly` cookie; admin access via metadata role.
- Secrets live in Vercel / `.env*` (gitignored). The repo is public.
- `bun audit --production` clean at time of writing.

Full checklist and verification commands: `docs/security-checklist.md`.

---

## 5. Testing, CI, deploy

- `bun test` — 216 tests across 34 files; pure functions, API validation,
  idempotency, money math, cron windows, automation helpers, reporting
  builders, encryption, breach check. **Server actions and DB writes are not
  covered end-to-end** — the main test gap.
- `tsc --noEmit`, `tsc -p tsconfig.test.json --noEmit`, `eslint`, `next build`.
- Husky + lint-staged (oxlint + eslint --fix) on commit.
- GitHub Actions: build-and-test, CodeQL (`Analyze`), ZAP baseline per PR,
  weekly/on-demand full ZAP, migration drift, uptime ping.
- Branch protection on `main` requires `build-and-test`, `Analyze`, and
  `ZAP baseline scan`; admins are enforced; no force-push or delete.
- Migrations live in `supabase/migrations/`; drift check compares local vs
  remote. Apply with `supabase db push`.

---

## 6. Known gaps and active risks

- **Client-facing email is not production-ready until a sending domain is
  verified** in Resend. The test sender (`onboarding@resend.dev`) only
  reaches the Resend account owner.
- Inbound mail needs `RESEND_WEBHOOK_SECRET` plus the inbound domain/MX; until
  then the webhook returns 503.
- Supabase free tier has no automatic backups/PITR. A local dump exists but is
  unencrypted and not off-site; no restore drill has been exercised.
- `SUPABASE_ACCESS_TOKEN` is absent from repo secrets, so the drift check
  skips.
- CSP still uses `'unsafe-inline'`; a per-request nonce is planned.
- Rate limiting is per-instance in memory, not distributed.
- No MFA or session management; admin access is one password away.
- No client contacts model, which blocks real CRM sync.
- No teams or client logins by design (multi-currency landed — see §1).
- Confirm the beta-hardening migrations (`20261210120000` through
  `20261213120000`) are applied to production, and run
  `scripts/encrypt-fields.ts` once to backfill plaintext. Verify against the
  remote before assuming either is done.

---

## 7. Working agreements

- One branch per phase; PR into `main`; no direct pushes.
- Migrations via `supabase db push`; drift check green before merge.
- Every new API endpoint ships with OpenAPI + `docs/integration-api.md` in the
  same PR.
- Every automation ships with an idempotency key and an audit row.
- Money paths get a test before they ship.
- Update `docs/feature-audit.md` when a feature row changes status.
- Keep PHP and Asia/Manila unless the product decision changes.
- Do not add a UI or AI SDK dependency for a few lines; the repo has a
  house style and a one-call AI path.

---

## 8. Where to read next

| File | Contents |
|---|---|
| `AGENTS.md` | Repo rules; Next.js 16 documentation pointer |
| `plan.md` | Phased build plan and explicit non-goals |
| `docs/feature-audit.md` | Honest feature-by-feature status and changelog |
| `docs/integration-api.md` | External API setup, events, writes, retention |
| `openapi/work-sprout.v1.yaml` | API contract |
| `docs/security-checklist.md` | Security controls and remaining work |
| `docs/compliance.md` | Privacy/data inventory and PH compliance notes |
| `docs/operations.md` | Env vars, backups/restore, cron, monitoring |
| `docs/design.md` | Colour/type/spacing tokens and UI rules |
| `docs/test-cases.md` | Manual test script |
