# Compliance notes — pre-beta audit

Snapshot of what the system actually does, audited for the beta launch.
Policy pages live at `/privacy`, `/terms`, `/cookies`.

## Data inventory (what we actually collect)

| Data | Where | Notes |
|---|---|---|
| Account: name, email, password | `profiles`, Supabase Auth | Password is bcrypt-hashed by GoTrue; app never sees it |
| Business profile, tax settings | `profiles`, `business_settings` | User-entered |
| Clients, projects, tasks | `clients`, `projects`, `project_phases`, `tasks` | User-entered; user is controller, we are processor |
| Time entries, invoices, expenses | `time_entries`, `invoices`, `expenses` | User-entered |
| Bank/payment details | `payment_methods` | `account_number` field-encrypted (AES-256-GCM) |
| Payment claims | `payment_claims` | Sender account number field-encrypted; sender PII excluded from webhook payloads |
| Inbound email | `inbox_threads`, `inbox_messages`, `attachments` | Full body + attachments stored; private bucket, signed URLs |
| Webhook endpoints | `webhook_endpoints` | URL + events; `secret` field-encrypted |
| API keys | `api_keys` | SHA-256 hash only; raw shown once |
| Beta waitlist | `beta_signups` | Name, email, profession, source |
| AI usage | `ai_usage_daily` | Token counts per user per day — metering only, no content |
| Server logs | Vercel/Supabase | IP, timestamps, paths — security/rate-limiting only |

**Not collected:** no analytics events, no advertising IDs, no tracking pixels,
no third-party marketing SDKs, no precise location, no contacts upload.

## Cookies / browser storage

| Name | Purpose | Duration | Category |
|---|---|---|---|
| `sb-*-auth-token*` | Supabase Auth session | Session/persistent per auth config | Strictly necessary |
| portal access cookie | Remembers portal code on `/portal` | Session | Strictly necessary |
| `ws_cookie_notice_v1` (localStorage) | Cookie-banner acknowledgement | Until cleared | Functional, no personal data |

No non-essential cookies exist → consent banner is informational (see
`components/cookie-consent.tsx`). If analytics are ever added, the banner must
become a real opt-in first.

## Third-party services (subprocessors)

| Provider | Role | Data sent |
|---|---|---|
| Supabase | Postgres, Auth, Storage | Everything above (primary datastore) |
| Vercel | App hosting | Request data in transit |
| Resend | Transactional + inbound email | Recipient addresses, message content |
| AI provider (user-configured) | Inbox triage | Email content — only if user enables `AI_*` |
| Webhook endpoints (user-configured) | Event pushes | Event payloads to URLs the user adds |

npm dependencies are minimal: `next`, `react`, `@supabase/ssr`,
`@supabase/supabase-js`, `pdf-lib`, `server-only`. No analytics, ads, or
telemetry SDKs in `package.json` — verified. `bun audit` clean.

## Marketing claims audit (`app/page.tsx`)

| Claim | Verdict |
|---|---|
| "Free during beta", "No card needed" | Accurate — no billing code exists |
| "Get paid" / PAID stamp | Aspirational but honest: app does not process money; invoice directs client to user's own payment methods (stated in Terms) |
| "Tax is applied from your profile" | Accurate; FAQ + footer disclaim "estimates, not tax advice" |
| "WorkSprout marks it paid" | Accurate via payment-claim confirm flow — claim is a notification, user confirms (stated in Terms) |
| "Ready in minutes", niche descriptions | Puffery, acceptable |
| Security claims | None made on the landing page — good; don't add "bank-level"/"military-grade" style claims |

No unsupported claims found. Keep it that way: no uptime %, no "compliant",
no "enterprise-grade security" language.

## Fees audit

- Beta is free; there is no billing/subscription code in the repo.
- WorkSprout never touches client payments — no processing fees possible.
- Terms state future pricing will be shown before subscribing.
- `BETA_SPOTS_LEFT` is `null` (hidden) — no false scarcity.

## Form consents

- `/join` (beta signup): required checkbox linking Terms + Privacy; enforced
  client-side (`required`) and server-side (`consent !== 'on'` → error).
- Landing email forms: "By continuing you agree to…" microcopy with links.
- Client-facing forms (portal code, invoice pay, call join) collect no
  account data — portal/invoice pages show only what the capability token
  needs.

## Data minimization notes

- `ai_usage_daily` stores token counts only, not prompts or content.
- Webhook `payment.claimed` payloads exclude sender bank details
  (migration `20261211120000`).
- Triage proposals store the model output for the action chip — that *is*
  derived from email content, retained with the thread until deletion.
- Breach check (`lib/password-check.ts`) sends only a 5-char SHA-1 prefix to
  HIBP — k-anonymity, password never leaves the server.

## Open items for the operator

- `hello@worksprout.app` is the policy contact — must be a real monitored
  mailbox (forward or alias) before launch.
- Policies say "Last updated: December 2026" — bump the date on material edits.
- If a paid plan or analytics ships later: update policies + banner first.
