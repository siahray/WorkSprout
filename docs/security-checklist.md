# Security checklist

What must be true before WorkSprout can be described as "secure" to a client.
Two kinds of items:

- **Enforced in code** — already implemented and covered by the repo; the box
  is ticked and the row says where it lives.
- **To integrate** — a dashboard setting, account, policy, or code change that
  still has to be done. Each has a priority:
  - **P0** — block launch / do this week. A real account or data-loss risk.
  - **P1** — do this month. Defense in depth or abuse resistance.
  - **P2** — nice to have; revisit if the product grows.

Verification commands are at the bottom. Last reviewed: **2026-12-05**.

---

## 1. Framework, transport & browser

| Done | Item | Where / how |
|---|---|---|
| [x] | Next.js on a patched version | `next@16.5.0` (16.3.8 had 2 critical + 1 high CVEs, incl. unauthenticated RCE). `bun audit --production` clean. |
| [x] | HTTPS everywhere + HSTS | `next.config.ts` — `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` in production. |
| [x] | Security headers | `next.config.ts` — CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `X-DNS-Prefetch-Control`. |
| [x] | Framework version not leaked | `poweredByHeader: false`. |
| [ ] | **P2** — move CSP from `'unsafe-inline'` to a per-request nonce | Static `next.config` headers can't vary per request. Generate a nonce in `proxy.ts`, pass it to Next, and allow only nonced scripts. Removes the main XSS gap. |
| [x] | CSP violation reporting | `report-uri /api/csp-report` in `next.config.ts`; the route caps the body at 20 KB, throttles senders, and logs `csp violation` with only `document`/`directive`/`blocked`/`source`/`line`. Watch those log lines for a week before tightening further. |

## 2. Identity & sessions

| Done | Item | Where / how |
|---|---|---|
| [x] | Server-verified auth on every workspace page | `app/(app)/layout.tsx` and each page call `supabase.auth.getClaims()`. |
| [x] | Login / reset do not reveal whether an email exists | `app/forgot-password/actions.ts` answers success for unknown addresses. |
| [x] | Auth links can only return to in-app paths | `lib/safe-next.ts` (`safeNextPath`) rejects `//` and `/\`. |
| [x] | Client portal code stored in an `HttpOnly`, `SameSite=Lax`, prod-`Secure` cookie | `app/portal/actions.ts`. |
| [ ] | **P0** — add the production redirect URLs in Supabase | Dashboard → Authentication → URL Configuration: Site URL + `https://<site>/auth/confirm` and `https://<site>/auth/callback`. Without it, emailed links silently fall back to the site root. |
| [ ] | **P0** — turn on email confirmation and a password policy | Dashboard → Authentication → Providers/Passwords: minimum length 12, required email confirmation, leaked-password protection if available. |
| [ ] | **P1** — MFA (TOTP) required for admin accounts | Supabase Auth → MFA. Admin access currently gates on `app_metadata.role`, which is one stolen password away from full console access. |
| [ ] | **P1** — decide session lifetime + refresh-token rotation | Supabase Auth settings. Document the choice; shorter for admin. |
| [ ] | **P1** — rate-limit and lock out repeated failed logins | Confirm Supabase's built-in auth rate limits are enabled; add an alert on spikes. |
| [ ] | **P1** — CAPTCHA on public forms (login, signup/waitlist, feedback, portal lookup) | Cloudflare Turnstile or hCaptcha. Stops credential stuffing and form spam without a session. |

## 3. Authorization & data isolation

| Done | Item | Where / how |
|---|---|---|
| [x] | RLS enabled on every user table | 33 tables across `supabase/migrations/`; policies scope to `auth.uid()` or admin. |
| [x] | Storage is private with per-user folder policies | `20261012160000_attachments.sql` — select/insert/update/delete on `storage.objects` check the owner segment. Files are served via 60-second signed URLs (`/attachments/[id]`, QR, screenshots). |
| [x] | Admin console gated by server-controlled `app_metadata.role` | `app/admin/(console)/layout.tsx` plus every admin page and route. `app_metadata` cannot be set by the user (unlike `user_metadata`). |
| [x] | Admin actions are audit-logged | `admin_audit_log` + `app/admin/audit.ts`. |
| [x] | Service-role use is explicit and scoped | Only cron, webhooks, public invoice actions, admin auth-link minting, and account deletion use it; each scopes queries to a `user_id` or a verified token. |
| [ ] | **P1** — verify every server action checks the session, not just the layout | Layouts do not run for direct Server Action calls. RLS is the backstop, but read `app/**/actions.ts` and refuse early on missing claims (most already do). |
| [ ] | **P1** — review RLS policies for `using (true)` / admin-only gaps after each migration | Current intentional exceptions: anonymous insert into `beta_signups` and `feedback`. Everything else is owner- or admin-scoped. |
| [ ] | **P2** — trial admin accounts; no shared logins | Each admin should have their own account so `admin_audit_log.actor_id` is meaningful. |

## 4. Input, files & injection

| Done | Item | Where / how |
|---|---|---|
| [x] | All database access goes through the Supabase query builder / RPC | No string-concatenated SQL. |
| [x] | Free-text search sanitised before PostgREST `.or()` | `lib/search.ts` — strips `, ( ) \` and control characters. |
| [x] | IDs validated as UUIDs before queries | `isUuid` in `lib/validation.ts`. |
| [x] | Uploads capped and type-allowlisted | 10 MB cap, MIME allowlist, private bucket (`lib/attachments.ts`, `lib/payment-methods.ts`). |
| [x] | No `dangerouslySetInnerHTML` | Inbound HTML is converted to text, not rendered. |
| [ ] | **P0** — add length/format `CHECK` constraints to `beta_signups` | The anon key can insert directly, bypassing the action's JS validation. Add `char_length` limits on `full_name`, `profession`, `source` (and ideally `lower(email) = email`). |
| [x] | Per-instance throttle on anonymous writes | `lib/abuse-limit.ts`, applied to beta signup (10/10 min per IP), portal lookup (30/10 min), and payment claims (10/10 min). Burst protection only — see durable rate limiting below. |
| [ ] | **P2** — add structured validation (e.g. zod) to public action inputs | Defence in depth for length/format beyond what the DB enforces. |

## 5. Public endpoints & abuse resistance

| Done | Item | Where / how |
|---|---|---|
| [x] | Unguessable credentials for public pages | Invoice/call `public_token` (UUID), portal code (~1.1 trillion), calendar token (random UUID, revocable). |
| [x] | Ad-hoc rate limiting on the integration API | 120 req/min per key (`lib/api-rate-limit.ts`). |
| [x] | Cron protected by a bearer secret | `app/api/cron/route.ts` returns 503 without `CRON_SECRET`, 401 on mismatch. |
| [x] | Inbound email webhook verified | svix HMAC + timestamp tolerance (`lib/inbound-email.ts`); fails closed without `RESEND_WEBHOOK_SECRET`. |
| [ ] | **P1** — durable rate limiting | The current limiter is in-memory, so the real limit is `120 × instances`. Move to Upstash Redis or Vercel KV if the API is public. |
| [x] | Per-instance throttle on public lookups | Portal code lookup is capped in `app/portal/actions.ts`; invoice/call/calendar tokens are high-entropy UUIDs and are covered by platform rate limits rather than an in-app counter. |
| [x] | Cron secret compared in constant time | `lib/cron-auth.ts` uses `crypto.timingSafeEqual`; `app/api/cron/route.ts` rejects mismatches with 401. |

## 6. Integrations & webhooks

| Done | Item | Where / how |
|---|---|---|
| [x] | Outbound webhooks signed per delivery | HMAC-SHA256 over the exact raw body (`lib/webhooks.ts`). |
| [x] | SSRF guard on webhook URLs | HTTPS-only, no credentials, blocks literal private/loopback IPs; DNS re-checked at delivery. |
| [x] | Integration API keys stored only as SHA-256 hashes | `lib/api-keys.ts`; raw key shown once, `prefix` retained for recognition, revocable. |
| [x] | Idempotency on writes | `Idempotency-Key` for the API, `submission_key` for forms — retries replay, never double-write. |
| [ ] | **P1** — verify the sending domain in Resend | Add SPF, DKIM, and DMARC (start at `p=none`, then `quarantine`). Without it, reset/invoice mail is spoofable and lands in spam — a direct trust problem. |
| [ ] | **P1** — set `RESEND_WEBHOOK_SECRET` in Vercel production | Currently absent, so `/api/webhooks/resend/inbound` returns 503 and inbound mail is off. |
| [ ] | **P2** — rotate API keys and webhook secrets on a schedule | Document the cadence; the UI already supports revoke + regenerate. |

## 7. Secrets & configuration

| Done | Item | Where / how |
|---|---|---|
| [x] | No secrets in the repo | `.env` is local; Vercel holds production values. `.env.example` is empty by design. |
| [x] | Service-role key never reaches the browser | Only read in server-only modules (`lib/supabase/admin.ts`); names lack `NEXT_PUBLIC_`. |
| [x] | Production site URL is configured | `NEXT_PUBLIC_SITE_URL` is set in Vercel, so emailed links don't trust the `Host` header. |
| [ ] | **P0** — rotate any secret that has been pasted into chat, logs, or a PR | `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `CRON_SECRET`. Rotating is cheap; assume exposure. |
| [x] | `server-only` guards on service-role and key modules | `lib/supabase/admin.ts` and `lib/api-keys.ts` import `server-only`, so a client import is a build error. |
| [ ] | **P1** — document a secret-rotation runbook | Who rotates, where it is stored, what must redeploy. |

## 8. Supply chain & CI

| Done | Item | Where / how |
|---|---|---|
| [x] | Production-dependency audit in CI | `.github/workflows/ci.yml` — `bun audit --production` fails the build. |
| [x] | Dependabot for npm and GitHub Actions | `.github/dependabot.yml`, weekly. |
| [x] | CodeQL, ZAP baseline, migration drift checks | `.github/workflows/{codeql,zap,drift}.yml`. Drift currently skips (no `SUPABASE_ACCESS_TOKEN` repo secret — confirmed absent); add it to activate the check. |
| [x] | Lockfile committed | `bun.lock`. |
| [x] | Required CI checks before merge on `main` | Branch protection enabled 2026-12-05 (admins included): PR required, `build-and-test` + `Analyze` + `ZAP baseline scan` must pass on an up-to-date branch, no force-push/delete. |
| [ ] | **P1** — review Dependabot PRs weekly and merge security patches within 7 days | A critical CVE sat in `next` until this review; the audit step only helps if PRs are acted on. |
| [ ] | **P1** — pin GitHub Actions to commit SHAs | `uses: owner/action@<sha>` instead of tags, so a compromised tag cannot run in CI. |

## 9. Data protection & recovery

| Done | Item | Where / how |
|---|---|---|
| [x] | Account deletion removes auth user, rows, and storage objects | `deleteAccount` in `app/(app)/settings/actions.ts`, ordered storage → auth. |
| [x] | TLS in transit; Supabase encrypts at rest | Platform default. |
| [ ] | **P0** — take a database backup and store it off-site | Pre-migration schema + data dump taken 2026-12-05 in `~/Backups/worksprout/` (outside the repo). Still needs encryption and an off-site copy; free tier has **no** automatic backups or PITR. |
| [ ] | **P0** — run the restore drill once | `docs/operations.md` has the steps. An untested backup is a hypothesis. |
| [ ] | **P1** — upgrade to a plan with daily backups / PITR, or automate dumps | Decide based on how much data loss is acceptable. |
| [ ] | **P2** — data-retention policy | How long are archived clients, inbox mail, and logs kept? Implement a purge. |

## 10. Monitoring, incident response & trust

| Done | Item | Where / how |
|---|---|---|
| [x] | Structured server logs with stable `event` names | `lib/log.ts`; uncaught errors via `instrumentation.ts`. |
| [x] | Public liveness probe | `GET /api/health` (no config leakage). |
| [x] | Admin audit trail | `admin_audit_log`. |
| [x] | Uptime monitor | `.github/workflows/uptime.yml` pings `/api/health` every 15 minutes and emails on failure. Stopgap: GitHub delays runs and disables schedules after 60 days of inactivity; move to UptimeRobot/Better Stack when sub-minute alerts matter. |
| [ ] | **P1** — error alerting (Sentry) | Logs don't push; wire `instrumentation.ts` so a new error type alerts someone. |
| [ ] | **P1** — alert on auth anomalies, 5xx spikes, and webhook failures | Vercel/Supabase dashboards or Sentry rules. |
| [ ] | **P1** — write a one-page incident response plan | Who is called, how to revoke keys, how to roll back a deploy, where to post a status update. |
| [ ] | **P1** — add `SECURITY.md` with a private disclosure address | Tell researchers how to report; commit to a response window. |
| [ ] | **P1** — publish Privacy Policy and Terms | Users need to know what is stored, for how long, and how to delete it. This is the "ease of mind" item more than any header. |
| [ ] | **P1** — meet PH Data Privacy Act obligations | NPC registration if required, a breach-notification path (72-hour rule), and a data-processing agreement with Supabase/Resend as processors. |
| [ ] | **P2** — third-party penetration test before scaling | ZAP is a baseline, not a pentest. |
| [ ] | **P2** — redact PII in logs | Confirm no email bodies, tokens, or full card/account numbers reach `logError`. |

## 11. Money paths (standing rule)

| Done | Item | Where / how |
|---|---|---|
| [ ] | **P0** — every change to an invoice, payment, tax, or claim path ships with a test | The repo already has `lib/tax.ts` / claim-review tests; keep the rule. A silent money bug destroys trust faster than an outage. |
| [x] | `confirm_payment_claim` / `reject_payment_claim` re-check ownership | `20261203120000_claim_review.sql` — `security definer` with `auth.uid()` compared to `payment_claims.user_id`, row locked `for update`; `execute` revoked from `public, anon`. |

---

## Release gate

Do not call the product "secure" in public until every **P0** is done:

- [ ] Supabase redirect URLs + password policy + email confirmation
- [x] `beta_signups` length constraints (applied 2026-12-05)
- [ ] Secrets rotated
- [x] Branch protection requiring CI (enabled 2026-12-05)
- [ ] Database backup taken **and** restore drill passed
- [ ] Uptime monitor live
- [ ] Resend domain verified (SPF/DKIM/DMARC) and `RESEND_WEBHOOK_SECRET` set
- [ ] Privacy Policy + Terms published

P1 items can follow, but should be scheduled with an owner and a date.

---

## Verification commands

```bash
bun audit --production      # no known vulns in shipped packages
bun run lint                # eslint
bun run typecheck           # tsc
bun run test                # 195 tests
bun run build               # production build
curl -sSI https://<site>/   # headers: CSP, HSTS, X-Frame-Options, …
```

Manual checks worth repeating after a deploy:

- `/portal` — enter a code, reload: still unlocked; "Use another code" returns the form.
- `/i/<token>` — invoice renders, QR images load (CSP + storage redirects).
- `/login` — sign in, navigate the app, no CSP violations in the browser console.
- `/admin` — a non-admin account is redirected to `/admin/login`.
- `/api/cron` without the bearer secret returns 401; `/api/health` returns `200 {"status":"ok"}`.
