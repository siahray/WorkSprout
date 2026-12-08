# WorkSprout — manual test cases

End-to-end checklist for exercising the app by hand. Run top to bottom, or
jump to an area. Each case lists preconditions, steps, and the expected
result. Items marked **[env]** need the noted env vars / external setup;
**[cron]** items depend on `/api/cron` running (daily on Hobby — see
`docs/operations.md`).

Legend: ✅ pass · ❌ fail · ⏭ skip (env missing)

---

## 1. Auth & account

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 1.1 | Login | `/login` → valid credentials | Lands on `/dashboard` |
| 1.2 | Bad login | Wrong password | Error shown, no session |
| 1.3 | Invite-only signup | `/signup` without invite | Rejected / waitlisted per gate |
| 1.4 | Password reset | `/forgot-password` → email link → `/auth/confirm` → `/reset-password` | New password signs in; bad link shows expired state |
| 1.5 | Email change **[env: mail]** | Settings → Account → new email | "Confirmation sent"; link in new inbox applies change; `profiles.email` mirrors |
| 1.6 | Password change | Settings → Account → current + new | "Password updated"; old password fails, new works |
| 1.7 | Account deletion **[⚠ destructive — use throwaway account]** | Danger zone → type DELETE | Signed out; login fails; attachments/payment QRs gone from Storage; rows cascade |

## 2. Clients

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 2.1 | Create client | `/clients` → new (name, email, company) | Appears in list |
| 2.2 | Edit client | Open client → edit fields | Saves, list reflects |
| 2.3 | Archive / restore | Archive a client | Disappears from pickers; invoices/projects intact; restore brings back |
| 2.4 | Hard delete | Delete client with no invoices | Row + cascaded projects/tasks gone; **with invoices → refused** |
| 2.5 | Client portal **[env]** | Client page → enable portal | Portal link/code works at `/portal`; disable revokes |

## 3. Projects, tasks, time

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 3.1 | Create project | `/projects/new` → client, rate type | Project detail shows phases/tasks |
| 3.2 | Tasks & subtasks | Add task, subtasks, mark done | Progress reflects; project completes when all done |
| 3.3 | Timer | `/time` → start timer on project/task | Runs; pause/resume works; stop writes entry |
| 3.4 | Manual entry | Add manual time entry | Appears in timesheet; totals update |
| 3.5 | Edit entry | Edit a manual entry | `needs_review` flag (if set) clears on save |
| 3.6 | Auto-stop **[cron]** | Leave timer running >8h | Entry capped at start+8h (paused excluded), `needs_review` chip on `/time` |
| 3.7 | Billable flag | Mark entry non-billable | Excluded from invoice time-lines |

## 4. Invoices & money

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 4.1 | Create invoice | `/invoices/new` → client, lines, taxes | Draft created, number `INV-####`, totals = subtotal+tax |
| 4.2 | Numbering | Create several invoices | Sequential, no gaps/duplicates |
| 4.3 | Multi-tax | Profile with 2 taxes → invoice | Each tax applied correctly on PDF/email |
| 4.4 | Send invoice **[env: RESEND]** | Send a draft | Status → sent; client gets branded email with `/i/<token>` link |
| 4.5 | Public pay page | Open `/i/<token>` (incognito) | Invoice viewable; pay instructions + QR if configured |
| 4.6 | Payment claim | Client submits payment + reference (+QR proof) | Claim appears; `payment.claimed` event + bell notification |
| 4.7 | Confirm payment | `/invoices/<id>` → confirm claim | Balance updates; status → paid when settled; event emitted |
| 4.8 | Partial payment | Confirm less than total | Balance reduced, invoice stays open |
| 4.9 | Void invoice | Void a sent invoice | Status void; excluded from reports/balances |
| 4.10 | Recurring invoice **[cron]** | `/invoices/recurring` → weekly template | On schedule a **draft** appears (`automation_period` dedupe — rerun can't double-draft); `next_run_on` advances |
| 4.11 | Scheduled auto-draft **[cron]** | Billable time accrues; set cadence in Settings → Automation | On the user's schedule (daily/weekly/biweekly/monthly/off — default Friday weekly) drafts per-client invoice from unbilled time; `automation_period` dedupes retries |
| 4.11b | Automation toggles **[cron]** | Settings → Automation → turn off e.g. daily brief or call reminders | Next cron run skips that automation for this user only; other users unaffected; re-enabling resumes normally |
| 4.11c | Idle auto-draft **[cron]** | Billable time accrues, then no new entries for the configured hours (default 24; Settings → Automation → Idle-Time Drafts, options 6–72h) | Draft invoice per client from that client's unbilled time; logging new time resets the clock; fixed-price projects excluded; `automation_period` (`idle:{client}:{entry}:{date}`) dedupes retries, deleting the draft frees it to regenerate next day |
| 4.12 | Project-final draft **[cron]** | All tasks done + unbilled time | One draft per project ever; fixed-rate projects bill `fixed_rate` once |
| 4.13 | Overdue reminders **[cron]** | Sent invoice unpaid 3/7/14 days | Client reminder email at each step (highest reached only); bell notification |

## 5. Expenses

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 5.1 | Create expense | `/expenses` → amount, category, date, project link | Appears in month groups; totals update |
| 5.2 | Receipt upload | Attach receipt file | Stored privately; downloadable via `/attachments/<id>` |
| 5.3 | Rejected file type/size | Upload .exe or >10MB | Rejected with clear error |
| 5.4 | CSV export | Export expenses | CSV matches filtered list |

## 6. Calls & focus

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 6.1 | Schedule call | `/focus` → title, client, datetime, duration | Call listed; Manila timezone rendered correctly |
| 6.2 | Call reminders **[cron]** | Call >24h ahead | 24h notification (only with ≥24h lead); 1h notification |
| 6.3 | Follow-up todo **[cron]** | Mark call completed | "Follow up: …" todo + notification created once |
| 6.4 | Email invite **[env: RESEND]** | Invite client to call | Email with ICS attachment; `/c/<token>` page works publicly |
| 6.5 | Public call page | Open `/c/<token>` incognito | Call details + business info; no auth needed |
| 6.6 | Calendar feed | Settings → Automation → enable → subscribe URL in calendar app | Calls appear as events; cancel a call → disappears on refresh |
| 6.7 | Feed reset/disable | Reset link, then disable | Old URL 404s; new URL works until disabled |

## 7. Inbox & AI **[env: RESEND inbound + AI_*]**

Preconditions: `in.worksprout.app` receiving domain live, webhook → `/api/webhooks/resend/inbound`, `RESEND_WEBHOOK_SECRET` set, `RESEND_API_KEY`+`EMAIL_FROM` set, `AI_BASE_URL`/`AI_MODEL` (+key) set.

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 7.1 | Address assigned | Check `profiles.inbox_address` (or Settings) | `<local>@in.worksprout.app`, unique |
| 7.2 | Inbound mail | Email your inbox address from a known client | Files into `/inbox`; thread matched to client; unread dot; bell notification |
| 7.3 | Unknown sender | Email from a stranger | Thread created, "create client" proposal card shown |
| 7.4 | Create client from proposal | Click Create client | Client created + linked; card clears; appears in `/clients` |
| 7.5 | Threaded reply | Reply from client email (Re:) | Lands in same thread (Message-ID/References match) |
| 7.6 | Reply from app | Type reply in thread → Send | Email arrives from `you@in.worksprout.app` (or `EMAIL_FROM` fallback), threaded; outbound copy in thread |
| 7.7 | Attachments | Email with PDF/image ≤10MB | File listed on message, downloadable; >10MB or bad type skipped |
| 7.8 | Dedupe | Resend retries webhook (or replay) | No duplicate message/thread |
| 7.9 | AI triage | Inbound mail from prospective client | Panel: intent/urgency/lead badges, summary, draft reply (copy only), chips |
| 7.10 | Approve chip — add todo | Approve "Add to-do" | Todo appears in `/focus`; chip shows done |
| 7.11 | Approve chip — book call | Approve "Book call" (client linked) | Call appears in `/focus` at proposed time |
| 7.12 | Approve chip — draft invoice | Approve "Draft invoice" | **Draft** invoice created (never sent); chip shows invoice number |
| 7.13 | Approve chip — create client | Unknown sender + chip | Client created, thread linked |
| 7.14 | Guardrails | Try to get model to send mail / write payments | Impossible — only typed chips exist; invoice is draft-only |
| 7.15 | Spam filter | Email from `no-reply@…` or newsletter | Filed but **no** AI panel, no model spend |
| 7.16 | Spend cap | `AI_DAILY_TOKEN_CAP=1` then inbound mail | Triage skipped; message still files |

## 8. Notifications & automation **[cron]**

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 8.1 | Bell badge | Trigger any notification | Unread count in shell; `/notifications` lists it |
| 8.2 | Mark read / all | Mark one, mark all | Badge clears |
| 8.3 | Daily brief | After 7am Manila with todos/calls/overdue | One summary notification; empty day → none |
| 8.4 | Claim notification | 4.6 above | `payment.claimed` bell item |
| 8.5 | Job idempotency | Manually hit `/api/cron` twice same period | No duplicate notifications/emails/invoices (`automation_runs` claim) |
| 8.6 | Cron auth | `curl /api/cron` without Bearer | 401/503; with `CRON_SECRET` → runs |

## 9. Integration API & webhooks **[env: SUPABASE_SERVICE_ROLE_KEY, API key]**

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 9.1 | Create API key | Settings → Automation → new key | Raw key shown once; prefix listed |
| 9.2 | Read feed | `GET /api/v1/events` with `Authorization: Bearer ws_…` | Event list; bad key → 401 |
| 9.3 | Rate limit | >120 req/min on one key | `429 rate_limited` + `Retry-After` |
| 9.4 | Create client via API | `POST /api/v1/clients` | Client created; `client.created` event emitted |
| 9.5 | Idempotency | Same `Idempotency-Key` twice | Second call replays first response, no duplicate |
| 9.6 | Webhook endpoint | Settings → add `https://…` endpoint + secret | Listed; secret shown once |
| 9.7 | Push delivery **[cron]** | Trigger an event (e.g. create client) | Signed POST to endpoint: `X-WorkSprout-Signature` = HMAC-SHA256 of body; receiver can verify with secret |
| 9.8 | Dedupe on receiver | Deliver same `X-WorkSprout-Delivery` twice | Receiver-side dedupe possible; retries backoff 1m→1h, dead-letter after 8 |
| 9.9 | SSRF guard | Register `http://`, `localhost`, private IP URL | Rejected at save; DNS-rebinding re-checked per attempt |
| 9.10 | OpenAPI drift | Compare `openapi/work-sprout.v1.yaml` to live routes | Paths/schemas match |

## 10. Reports & exports

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 10.1 | Dashboard KPIs | `/dashboard` | Numbers match underlying data |
| 10.2 | P&L report | `/reports` → per-client + overhead | Revenue/expenses/tax plausible; client filter works |
| 10.3 | Cash flow | Monthly buckets | In/out bars match invoice/expense dates |
| 10.4 | CSV exports | Export each report + invoices/expenses/time | CSVs open, figures match screen |

## 11. Cross-cutting

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 11.1 | RLS isolation | Two accounts, swap ids in URLs/API | Never see each other's data |
| 11.2 | Session expiry | Delete session cookie / wait expiry | Redirect to `/login`, no data leak |
| 11.3 | Mobile nav | Narrow viewport | Drawer opens/closes on navigate |
| 11.4 | Empty states | Fresh account, visit each page | Friendly empty states, no errors |
| 11.5 | Attachments cleanup | Delete project/invoice/expense with files | Storage objects removed, no orphans |

---

## Known gaps to verify as "expected fails"

- Webhook + cron latency on Vercel **Hobby**: deliveries and reminders can lag ~24h (daily cron). Expected, not a bug.
- Inbox replies fall back to `EMAIL_FROM` (not `you@in.worksprout.app`) until the inbound domain is verified for **sending**.
- AI triage silently skips when `AI_*` env is unset — inbox still works, just no panel.
- `time_entries` deliberately emit no events (volume) — don't expect them in `/api/v1/events`.
