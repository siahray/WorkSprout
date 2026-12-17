# Testing outbound webhooks & third-party automations

How to verify WorkSprout → n8n / Make / Zapier webhook delivery end-to-end,
including the `quotation.*` events added in `20270111120000_quotation_events.sql`.

Prereqs: PR merged, `bunx supabase db push` run, `webhook.deliver` job running
(daily cron on Hobby — see `docs/operations.md` for latency expectations).

Legend: ✅ pass · ❌ fail · ⏭ skip

---

## 1. Pick a receiver

| Receiver | Setup |
|----------|-------|
| webhook.site | Open webhook.site → copy the unique URL. Live request log included. Best for first pass. |
| n8n | Add **Webhook** node → `POST` → copy test URL |
| Make.com | Add **Webhooks → Custom webhook** → copy URL |
| Zapier | **Webhooks by Zapier → Catch Hook** → copy URL |

## 2. Register the endpoint in WorkSprout

1. Settings → **Webhooks** → **Add endpoint**.
2. Paste the receiver URL.
3. Event picker → check the **Quotations** group. Expected 7 options:
   `quotation.created`, `.sent`, `.accepted`, `.declined`, `.converted`,
   `.updated`, `.deleted`.
4. For a focused first test, subscribe to **only `quotation.accepted`**.
5. Save — copy the signing secret (shown once).

✅ Pass: endpoint listed; Quotations group renders with all 7 events.

## 3. Fire events and verify delivery

1. Create a quotation → mark **Sent** → mark **Accepted** (or use
   `setQuotationStatus` directly).
2. Wait for the `webhook.deliver` job, then check the receiver.

Expected POST per subscribed event:

- Body: `{ id, type, created_at, payload }` — `type` = e.g.
  `"quotation.accepted"`, `payload` includes `client_name`, **no
  `public_token`**.
- Headers:
  - `content-type: application/json`
  - `user-agent: WorkSprout-Webhook/1.0`
  - `x-worksprout-event: quotation.accepted`
  - `x-worksprout-delivery: <delivery uuid>`
  - `x-worksprout-signature: <HMAC-SHA256 of raw body, keyed by endpoint secret>`

DB verification (Supabase SQL editor):

```sql
-- events feed
select type, created_at from events order by created_at desc limit 5;
-- expect: quotation.created / .sent / .accepted rows

-- delivery ledger
select status, attempts, last_status_code from webhook_deliveries
order by created_at desc limit 5;
-- expect: status delivered, attempts 1, last_status_code 200
```

✅ Pass: receiver got POSTs with correct `type` values; `webhook_deliveries`
shows `delivered` / 200.

## 4. Event filtering

With an endpoint subscribed only to `quotation.accepted`:

- Create + send a quotation → `events` rows for `quotation.created` /
  `quotation.sent` appear, but **zero** `webhook_deliveries` rows for that
  endpoint (fan-out trigger filters on `endpoint.events`).
- Accept the quote → exactly one delivery row appears.

✅ Pass: subscribed events deliver; unsubscribed events do not.

## 5. Signature verification (receiver side)

HMAC-SHA256 over the **raw request body**, hex-encoded, keyed by the endpoint
secret. Node example for n8n Code node / local test:

```js
const crypto = require('crypto')
const expected = crypto
  .createHmac('sha256', process.env.WS_WEBHOOK_SECRET)
  .update(rawBody)
  .digest('hex')
// compare with the x-worksprout-signature header
```

✅ Pass: computed signature matches the header; tampered body fails.

## 6. Wire a real automation (n8n example)

1. Workflow: **Webhook** node → **IF** node on
   `{{ $json.headers['x-worksprout-event'] }}` == `quotation.accepted` →
   action (Slack message, Gmail, HTTP Request to another tool).
2. Optionally add signature verification before the IF.
3. Make.com equivalent: Custom webhook → Router/Filter on `type` → module.
4. Zapier: Catch Hook → Filter on `type` → action.

✅ Pass: accepting a quotation in WorkSprout triggers the downstream action
within one job cycle.

## 7. Inbound direction (REST API)

Webhooks are outbound only. For tools that pull/push data:

- `Authorization: Bearer ws_…` API key (Settings → API keys).
- `GET /api/v1/clients`, `POST /api/v1/invoices`, etc. — full spec at
  `openapi/work-sprout.v1.yaml` (importable into Make/n8n).
- `GET /api/v1/events` for polling-based tools.
- ⚠ Quotations have **no REST endpoint** — webhooks are currently the only
  quotation integration.

## 8. Failure paths

| Case | Steps | Expected |
|------|-------|----------|
| Dead endpoint | Point URL at a closed port / 500 responder | `webhook_deliveries.status` = failed/pending; retries with backoff; other events unaffected |
| Deactivated endpoint | Toggle endpoint off, fire event | No new `webhook_deliveries` rows (`e.active` filter) |
| Trigger exception | (Dev only) break function body, update quotation | User's UPDATE succeeds; `raise warning 'record_quotation_event failed'` in logs; no `events` row |

## 9. DB trigger test matrix (run in SQL editor after `db push`)

| # | Action on `quotations` | Expected `events.type` |
|---|------------------------|------------------------|
| 1 | INSERT (draft) | `quotation.created` |
| 2 | UPDATE non-status field | `quotation.updated` |
| 3 | status → `sent` | `quotation.sent` |
| 4 | status → `accepted` | `quotation.accepted` |
| 5 | status → `declined` | `quotation.declined` |
| 6 | status → `converted` | `quotation.converted` |
| 7 | status → unmapped value | `quotation.updated` (fallback) |
| 8 | UPDATE with unchanged status | `quotation.updated` |
| 9 | DELETE | `quotation.deleted` (payload = OLD row) |

Payload assertions on any row:

```sql
select payload ? 'public_token' as leaks_token,   -- expect false
       payload ->> 'client_name'                   -- expect client name
from events where type like 'quotation.%'
order by created_at desc limit 1;
```

Function lockdown:

```sql
select has_function_privilege('authenticated',
  'public.record_quotation_event()', 'execute');
-- expect: false (also check anon, public)
```

## 10. Quick smoke-test order

1. webhook.site URL → subscribe to all Quotations events.
2. Create → send → accept one quotation → expect 3 POSTs
   (`created`, `sent`, `accepted`) with correct headers.
3. Verify `client_name` present, `public_token` absent.
4. Re-run in n8n with a Slack ping on `quotation.accepted` — the
   demo-worthy flow.
