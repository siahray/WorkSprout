# Operations runbook

Logging, monitoring, migration hygiene, and backups. Written for this
deployment (Next.js on Vercel, Supabase free-tier project, GitHub Actions);
each section says what is built, what is not, and the one-time setup that
activates it.

---

## Where to look when something breaks

**Vercel → Observability (function logs).** Every server failure path logs
through `logError` (`lib/log.ts`) as one line of JSON:

```json
{"error":{"message":"...","code":"23505",...},"level":"error","event":"create client failed"}
```

- `event` is a stable identifier ("create client failed", "resend send
  failed") — search it directly, or filter `"level":"error"` for everything.
- `error` is normalized: `Error` instances become `{ message, name, stack }`,
  Supabase errors keep `code` / `details` / `hint`, and newlines are escaped
  so one failure is always one log line.
- **Uncaught** server errors — an exception that escapes a route handler,
  server action, render, or the proxy — are captured by `instrumentation.ts`
  (`onRequestError`) and logged as `unhandled request error` with the path,
  method, route type, and React's error digest.

Browser errors are captured too: `instrumentation-client.ts` initialises the
Sentry browser SDK, so client-component crashes reach the same project.

## Health endpoint & uptime monitoring

`GET /api/health` is a public, unauthenticated liveness probe:

| Response | Meaning |
|---|---|
| `200 {"status":"ok","database":"up"}` | The app can reach the database. |
| `503 {"status":"unavailable","database":"down"}` | Query to Supabase failed (network, PostgREST, permissions). Logged as `health database probe failed`. |
| `503 {"status":"unavailable","database":"unconfigured"}` | `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` missing. |

**One-time setup:** point a free uptime monitor (UptimeRobot, Better Stack,
cron-job.org — all fine) at `https://<site>/api/health`, checking every
~5 minutes. That is what turns "nobody noticed the site is down" into an
alert; it requires an account on your side and cannot be automated from
this repo.

## Function region (where server code runs)

Server code runs in **`syd1` (Sydney)**, pinned by `regions` in
`vercel.json`, because the Supabase project lives in `ap-southeast-2`.
Vercel's default is `iad1` (Washington, D.C.), and with that default every
database round trip crossed the Pacific twice — roughly 200 ms each, and a
single page issues several, which is what made navigation feel like
seconds. Hobby plans may pin exactly one region; `regions` has to be a
single entry there.

To check what a request actually used, read the `x-vercel-id` response
header — it is `<edge>::<function>::<request>`, for example
`sin1::syd1::…` for an edge in Singapore and a function in Sydney. If the
middle value is `iad1`, the deployment predates this setting (or the file
was removed). If you ever move the database, this is the setting to move
with it.

## Error tracking (Sentry — wired, env-gated)

`@sentry/nextjs` is installed and initialised in three places, all gated on
`NEXT_PUBLIC_SENTRY_DSN` — with no DSN set, nothing initialises and nothing
leaves the server:

- `sentry.server.config.ts` / `sentry.edge.config.ts` — loaded by
  `instrumentation.ts`'s `register()` per runtime. Tracing is off
  (`tracesSampleRate: 0`); this is error alerting, not APM.
- `instrumentation-client.ts` — browser errors (React crashes, unhandled
  rejections) go to the same project.
- `lib/monitoring.ts` — registers an error reporter on `logError`, so
  *handled* failures that never reach `onRequestError` (a dead cron run, a
  failed FX fetch, a webhook delivery error) also become Sentry events.
  `logError` wraps the call, so a monitoring outage can never break a
  request. Unhandled errors are captured by the SDK itself — don't also
  report them via `logError` expecting dedup; Sentry groups by stack.

**One-time setup:** create a Sentry project (platform: Next.js), copy the
DSN into Vercel env as `NEXT_PUBLIC_SENTRY_DSN`, redeploy. In Sentry,
configure alert rules (e.g. new issue → email/Slack) and review **data
scrubbing** — `logError` contexts can contain user data; Sentry's default
server-side scrubbing strips common secret patterns but you should add
`public_token`, `sender_account_number`, and `secret` to the scrub list.
Source-map upload is not wired (needs `SENTRY_AUTH_TOKEN` + the
`withSentryConfig` wrapper) — stack traces still work, just minified.

## Security scanning

Automated coverage runs in CI (`.github/workflows/`):

| Check | When | What it does |
|---|---|---|
| `bun audit --production` | every CI run | Fails on known-vulnerable dependencies. Dependabot opens weekly update PRs. |
| CodeQL | push/PR + weekly | SAST over the TypeScript/JavaScript surface. |
| ZAP baseline | push/PR + manual | Passive DAST against a locally built app — headers, cookies, mixed content. Non-blocking while the report is being cleaned up. |
| ZAP full scan | weekly + manual only | Active scan (spider + attack probes, 20-min cap). Findings are filed as a GitHub issue. Never runs per-PR — it is slow and aggressive. |

Both ZAP jobs boot `next start` against the **real** Supabase project using
repo secrets, so they only see the unauthenticated surface — everything
behind login is invisible to them. An authenticated scan needs a dedicated
test user and is not wired yet.

Database-side, run the Supabase security advisors any time:

```sh
bunx supabase db advisors --linked --type security
```

It flags `SECURITY DEFINER` functions executable via `/rest/v1/rpc`. The
remaining warnings are **intentional**: `invoice_public`, `call_public`,
`invoice_payment_methods`, and `client_portal_lookup` are capability-URL
RPCs granted to `anon` on purpose (unguessable tokens are the credential),
and the `admin_*`/`confirm_payment_claim`/`reject_payment_claim` functions
are `authenticated`-only and check `admin_is_admin()`/`auth.uid()`
internally. Internal trigger functions had `EXECUTE` revoked in migration
`20261210120000` — trigger firing does not need it. The one non-code item
it reports, `auth_leaked_password_protection`, is a Supabase Auth dashboard
toggle (Auth → Password Security) that requires the Pro plan. On the free tier
the app implements the equivalent check itself: `lib/password-check.ts` queries
the HaveIBeenPwned Pwned Passwords range API (k-anonymity — only the first 5
SHA-1 hex chars leave the server) before accepting a new password in
`/reset-password` and Settings → password change. It fails open if the API is
unreachable, so a third-party outage can't lock users out. If the project is
upgraded to Pro later, enable the dashboard toggle anyway — it's defense in
depth, and the app-level check can stay.

## Field-level encryption & link rotation

Sensitive columns are encrypted at the application layer (`lib/field-crypto.ts`,
AES-256-GCM) on top of RLS — ciphertext format `enc:v1:…`, key derived from
`SUPABASE_SERVICE_ROLE_KEY`:

- `payment_methods.account_number`
- `payment_claims.sender_account_number`
- `webhook_endpoints.secret` (decrypted only inside the delivery job)

`decryptField` passes unprefixed legacy plaintext through, so reads work before
and after encryption. To encrypt rows written before this shipped:

```sh
bun scripts/encrypt-fields.ts   # idempotent, safe to re-run
```

**Rotation caveat:** the field key derives from the service-role key — rotating
`SUPABASE_SERVICE_ROLE_KEY` makes existing ciphertext unreadable. Re-run the
backfill script after such a rotation (decrypt will fail first, so keep the old
key until re-encryption is done — plan rotations accordingly).

Public capability links (`/i/<token>` invoices, `/c/<token>` calls) can be
rotated from the UI — invoice detail has a "Client payment link" card, calls
have "Rotate public link" inside Edit. Rotation kills every previously emailed
link; resend to issue the fresh URL.

The `payment.claimed` webhook event no longer includes `sender_account_name` /
`sender_account_number` (migration `20261211120000`) — automation gets status,
amount, reference number, and invoice number only.

---

## Migration drift check

`supabase/migrations/` and the remote history can disagree in two ways:

- **local-only** — a migration file that was never `db push`ed.
- **remote-only** — a schema change applied by hand in the dashboard with
  no migration file. This is the dangerous one: the next `db push` and any
  fresh clone now disagree with production.

`.github/workflows/drift.yml` runs `supabase migration list` and
`scripts/check-drift.ts` on pushes/PRs to `main`, plus a weekly schedule
(so a dashboard edit is caught even with no deploy).

**One-time setup to activate it:** create a token at
<https://supabase.com/dashboard/account/tokens>, then repo *Settings →
Secrets and variables → Actions → New repository secret* named
`SUPABASE_ACCESS_TOKEN`. Until then the job prints a notice and passes —
CI stays green but nothing is checked.

Run it locally the same way CI does:

```sh
bunx supabase migration list --output-format json > /tmp/migrations.json
bun scripts/check-drift.ts /tmp/migrations.json   # exit 1 on any drift
```

The project ref (`qjvrmyqvucwnihwrtkuj`) is public — it is inside
`NEXT_PUBLIC_SUPABASE_URL` in the client bundle — so it is hard-coded in
the workflow rather than kept as a secret.

---

## Backups & restore

### What Supabase does for you

- **Free tier: nothing.** No automatic backups, no point-in-time recovery
  (pricing page: "Automatic backups — not included in free"). If this
  project is on the free tier, everything below is manual.
- **Pro:** daily backups with 7-day retention. PITR is a separate paid
  add-on (~$100/mo) and is not needed for a beta of this size.

### Taking a backup

The database password is needed for both paths (Dashboard → Connect →
set or reset it). **Neither path has been exercised on this machine** — it
has no Docker/Podman and no libpq, so `db dump` fails with
`docker: command not found`. Run a dump and a restore drill before
trusting either.

*With Docker or Podman* (the official CLI path):

```sh
bunx supabase db dump --linked -f backup-$(date +%Y-%m-%d).sql
```

*Without Docker* (pg_dump over the session pooler):

```sh
brew install libpq
"$(brew --prefix libpq)/bin/pg_dump" "$SESSION_POOLER_URL" -f backup-$(date +%Y-%m-%d).sql
```

`$SESSION_POOLER_URL` is the session-pooler URI from Dashboard → Connect.

### What a dump does and does not contain

- **Contains:** every table's rows — clients, projects, invoices, items,
  payments, expenses, time entries, API-key hashes, events, idempotency
  records — plus `auth` (accounts) and storage *metadata*.
- **Does not contain:** the attachment files themselves. Receipts and
  invoice PDFs live in Supabase Storage, which is outside the database and
  outside `pg_dump`. Export the attachments bucket separately
  (Dashboard → Storage → bucket → select → Download, or rclone). Missing
  this is the classic false-positive backup: the rows restore, every
  attachment 404s.

### Cadence & where dumps live

- Weekly, plus one before any risky migration.
- **Never commit a dump, and never upload one as a CI artifact** — this
  repository is public, so either would publish every user's data.
  Store dumps off-repo: encrypted disk, a password-manager attachment, or a
  private cloud folder.

### Restore drill (run once, then annually)

A backup you have not restored is a hypothesis. The clean target is a
**fresh** Supabase project — restoring over a live one collides with
existing tables.

1. Create a scratch Supabase project; wait for it to boot.
2. `"$SESSION_POOLER_URL_NEW" psql -f backup-<date>.sql` — or
   `psql` with the new project's session-pooler URI.
3. Verify: sign in (accounts restored), open an invoice, and check an
   attachment URL still resolves (metadata restored; re-upload storage
   exports if bytes are missing).
4. If this is a real move rather than a drill: point Vercel at the new
   project (`NEXT_PUBLIC_SUPABASE_URL`, keys), `bunx supabase link
   --project-ref <new-ref>`, and re-add the auth redirect URL (below).

---

## Pre-beta verification

Two runnable checks cover what unit tests can't:

**Smoke test** — `bun scripts/smoke.ts` against any environment
(`SMOKE_BASE_URL=https://…`). Read-only: verifies `/api/health`, auth
rejection on `/api/v1/*`, anonymous redirect on `/dashboard`, the public
invoice 404, cron lockdown, and — with `SUPABASE_URL` +
`SUPABASE_SERVICE_ROLE_KEY` — money-path invariants in the DB (confirmed
claims always have payments, invoice arithmetic holds, no orphaned
payments). Add `SMOKE_API_KEY` to also exercise `/api/v1/fx` with real
auth. Run it after every deploy during beta.

**DB invariant tests** — `supabase/tests/critical_invariants.test.sql`
(pgTAP): RLS cross-tenant isolation, payment/claim constraints,
`confirm_payment_claim` atomicity and double-confirm rejection,
`invoice_balances` correctness, and event-trigger emission. Requires
Docker: `supabase start && supabase test db`. CI does not run these —
run them before any release touching payments, claims, RLS, or triggers.
They roll back, so they are safe on a scratch/local database only —
**never against the linked production project**.

---

## One-time setup checklist (beta)

| Where | What | Why |
|---|---|---|
| Supabase → Auth → URL Configuration | `https://<site>/auth/confirm` in Redirect URLs | Every emailed link points here — password reset and invite alike. A redirect that is *not* listed is silently replaced by the Site URL, which shows up as the link landing on the home page; `AuthLinkCatcher` rescues that, but the entry is the real fix. Note the wildcard does not cover the port: `http://localhost:3000/*` was measured as **not** matching `http://localhost:3000/auth/confirm`, so an invite sent from a local dev server falls back to the site root too. |
| Vercel env | `SUPABASE_SERVICE_ROLE_KEY` | Enables `/api/v1` (returns `503 not_configured` without it). |
| Vercel env | `RESEND_API_KEY` + `EMAIL_FROM` | Invoice email; off until both are set. |
| Vercel env | `RESEND_WEBHOOK_SECRET` | Verifies svix signatures on `POST /api/webhooks/resend/inbound` — copy the signing secret from the Resend inbound webhook. Route 503s without it. |
| Resend + DNS | Inbound domain `in.worksprout.app` | Add the domain in Resend → Receiving, publish the MX records it gives, then point a webhook at `https://<site>/api/webhooks/resend/inbound` subscribed to `email.received`. Verify the domain for **sending** too if inbox replies should go out from `you@in.worksprout.app` (otherwise replies fall back to `EMAIL_FROM` via `reply_to`). Each user's `profiles.inbox_address` is auto-assigned on signup as `<email-local-part>@in.worksprout.app`. |
| Vercel env | `AI_BASE_URL` + `AI_MODEL` (+ `AI_API_KEY` or `AI_GATEWAY_API_KEY`/`VERCEL_OIDC_TOKEN`) | Inbox AI triage. Defaults to the Vercel AI Gateway (`https://ai-gateway.vercel.sh/v1`, model `openai/gpt-4o-mini`); set `AI_BASE_URL` to a local vLLM/Ollama `/v1` endpoint for self-hosting — same OpenAI-compatible request shape. Triage is skipped silently when unset. |
| Vercel env | `AI_DAILY_TOKEN_CAP` | Optional per-user daily token budget for triage (default 100,000). Usage is metered in `ai_usage_daily`. |
| Vercel env | `CRON_SECRET` | Secures `GET /api/cron` — Vercel sends it as a Bearer token on scheduled invocations; the route 503s without it. Generate any long random string. |
| GitHub repo secrets | `SUPABASE_ACCESS_TOKEN` | Activates the drift check above. |
| Vercel env | `NEXT_PUBLIC_SENTRY_DSN` | Error monitoring — unset = fully disabled. See "Error tracking". |
| Uptime monitor | Point at `/api/health` | Turns downtime into an alert. |
| Pre-beta | `bun scripts/smoke.ts` | Read-only smoke test — see below. |

**Cron note:** `vercel.json` schedules `/api/cron` daily at `0 23 * * *` UTC
(7am Manila). Vercel Hobby accounts reject sub-daily cron expressions at
deploy time; on Pro, change the schedule to `*/15 * * * *` for the full
cadence. On the daily schedule the 24h/1h call reminders are best-effort —
a call only gets the reminder whose window the daily run lands in. Job
failures also surface as in-app notifications (`automation.failed`), so a
broken schedule is visible inside the app, not just in logs.
