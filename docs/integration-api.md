# Integration API

Let an external automation tool — n8n, Make, Zapier, a cron script — react to
what happens in WorkSprout: send an email when a payment lands, add an
appointment to a CRM, nudge an overdue invoice.

The machine-readable contract is [`openapi/work-sprout.v1.yaml`](../openapi/work-sprout.v1.yaml).
Import that file into your tool to generate its actions; this page covers setup
and the parts that need a decision.

## Why an API and not the database connector

Zapier and Make both offer a generic Supabase/Postgres connector that reads and
writes tables directly. Do not use it here. Writing tables straight bypasses
every rule the application enforces:

- invoice numbering (`INV-0001` is allocated, not chosen),
- `invoice_items.amount`, which is a **generated** column,
- the tax snapshot taken when an invoice is issued,
- invoice status, which is *derived* from payments rather than stored,
- row-level security scoping.

Records written that way look fine in the database and render wrong — or not at
all — in the app. This API is the supported surface.

## Setup

1. **Add the service-role key.** The API has no user session, so it resolves the
   key's owner with the service role. In `.env`:

   ```
   SUPABASE_SERVICE_ROLE_KEY=<Project Settings -> API -> service_role secret>
   ```

   This key **bypasses row-level security**. It is read only on the server and
   must never be exposed to the browser or committed. Until it is set, every
   `/api/v1` request returns `503 not_configured`.

2. **Create a key.** Settings → Automation → API keys. Name it after where it
   will be used. The key is shown **once**; only a SHA-256 hash is stored, so a
   lost key must be revoked and replaced.

3. **Test the connection.** Call `GET /api/v1/me` with the key — a `200` means
   it is valid and unrevoked.

   ```bash
   curl http://localhost:3000/api/v1/me \
     -H "Authorization: Bearer wsp_live_…"
   ```

## Reacting to events: webhooks and polling

Events reach you two ways. **Webhooks (push)** are the default recommendation;
**polling** remains for tools without an inbound endpoint.

### Webhooks

1. In the app: **Settings → Automation → Webhooks → Add endpoint**. Give an
   HTTPS URL and, optionally, a comma-separated event filter
   (`payment.claimed, invoice.sent`) — blank means every event.
2. Copy the **signing secret** shown once at creation. It is stored so deliveries
   can be signed, but never shown again; if you lose it, remove the endpoint and
   add a new one.
3. Every matching event is POSTed as JSON:

   ```json
   {
     "id": 1041,
     "type": "payment.claimed",
     "created_at": "2026-10-17T04:12:33.481Z",
     "payload": { "invoice_id": "5e7d1c94-…", "amount": 12500 }
   }
   ```

   Headers: `X-WorkSprout-Event` (the type), `X-WorkSprout-Delivery` (the
   delivery id — use it for deduplication), and `X-WorkSprout-Signature`.

4. **Verify the signature** before acting: it is
   `sha256=<hex HMAC-SHA256 of the raw request body, keyed by your secret>`.
   Hash the bytes exactly as received — re-serializing the JSON will not match.

   ```js
   const expected = 'sha256=' + crypto.createHmac('sha256', SECRET).update(rawBody).digest('hex')
   ```

Delivery is **at-least-once**: a receiver that times out may see the same
delivery twice, so deduplicate on `X-WorkSprout-Delivery`. Failed deliveries
retry with exponential backoff (1m, 2m, 4m … capped at 1h) and stop after 8
attempts — they then show as `failed` under the endpoint's recent deliveries,
which is also where you debug a misconfigured URL. Endpoints must be HTTPS and
publicly reachable; private or loopback addresses are refused both at
registration and again at delivery time after DNS resolution.

### Polling

```bash
curl "http://localhost:3000/api/v1/events?after=0&limit=100" \
  -H "Authorization: Bearer wsp_live_…"
```

```json
{
  "events": [
    {
      "id": 1041,
      "type": "payment.recorded",
      "created_at": "2026-10-17T04:12:33.481Z",
      "payload": {
        "id": "8c2f5b1a-…",
        "invoice_id": "5e7d1c94-…",
        "invoice_number": "INV-0007",
        "client_id": "1b4c7d2e-…",
        "client_name": "Northwind Trading",
        "amount": 12500,
        "paid_at": "2026-10-17",
        "method": "Bank transfer"
      }
    }
  ],
  "has_more": false,
  "next": 1041
}
```

**Keep `next` as your cursor.** Event ids come from one monotonic sequence, so
`after=<cursor>` is exact: re-running it returns the same events rather than
skipping them. That makes polling safe to retry, and means **delivery is
at-least-once** — deduplicate on the event `id` before acting, so a retry does
not send a second email.

Loop while `has_more` is true, then stop. Filter with `type=payment.recorded` if
a workflow only cares about one thing.

## Event types

| Event | Fires when |
| --- | --- |
| `invoice.created` | an invoice is issued a number |
| `invoice.updated` | a draft's details or lines change |
| `invoice.sent` | an invoice is sent to the client |
| `invoice.voided` | an invoice is voided |
| `invoice.deleted` | an invoice is deleted |
| `payment.recorded` | a payment is added against an invoice |
| `payment.updated` / `payment.deleted` | a payment is corrected or removed |
| `payment.claimed` | a client submits QR payment proof for review |
| `payment.claim_reviewed` | that claim is confirmed or rejected |
| `payment.claim_updated` | anything else changes on a claim |
| `call.created` | an appointment is booked |
| `call.updated` | an appointment's details change |
| `call.status_changed` | an appointment changes status |
| `call.invite_sent` | a calendar invite is emailed |
| `call.deleted` | an appointment is removed |
| `client.created` / `client.updated` / `client.deleted` | a client changes |
| `project.created` / `project.updated` / `project.deleted` | a project changes |
| `task.created` / `task.updated` / `task.deleted` | a task changes (payload includes `project_name`) |
| `todo.created` / `todo.updated` / `todo.deleted` | a to-do changes |
| `payment_method.created` / `payment_method.updated` / `payment_method.deleted` | a payment method changes (`account_number` and `qr_code_path` are stripped from the payload) |
| `expense.created` / `expense.updated` / `expense.deleted` | an expense changes |

Payloads carry identifiers plus the names a workflow would otherwise look up
(`client_name`, `invoice_number`, `project_name`). New fields may be added over
time — ignore unknown keys rather than rejecting them. `public_token` is
stripped on purpose: it grants anonymous access to an invoice and has no
business in a feed that may be relayed onward. Time entries deliberately emit
no events — they are too high-volume for the feed.

## Writing

Nine endpoints write records — seven create, two update/delete pairs:

| Endpoint | Does |
| --- | --- |
| `POST /api/v1/clients` | create a client |
| `PATCH /api/v1/clients/{id}` | partial update (`null` clears a field) |
| `DELETE /api/v1/clients/{id}` | hard delete; `409` while invoices exist |
| `POST /api/v1/calls` | book an appointment |
| `PATCH /api/v1/calls/{id}` | reschedule, edit, or set `status` |
| `DELETE /api/v1/calls/{id}` | delete an appointment |
| `POST /api/v1/projects` | create a project (`client_id` required) |
| `POST /api/v1/tasks` | create a task (`project_id` required) |
| `POST /api/v1/time-entries` | log time (`task_id`, ISO start/end) |
| `POST /api/v1/expenses` | record an expense |
| `POST /api/v1/invoices` | raise a **draft** invoice from manual lines |

Invoices are create-only by design: once sent, an invoice is a document the
client holds, so editing, sending and voiding stay in the app.

**Always send `Idempotency-Key`** — any unique string, a UUID per logical
operation:

```bash
curl -X POST http://localhost:3000/api/v1/calls \
  -H "Authorization: Bearer wsp_live_…" \
  -H "Idempotency-Key: 8f2b0f9c-6d1e-4b3a-9c77-2f5a1d0e7c34" \
  -H "Content-Type: application/json" \
  -d '{
        "title": "Discovery call",
        "scheduled_at": "2026-10-20T06:00:00.000Z",
        "duration_minutes": 45
      }'
```

Retrying is unavoidable — a tool that times out will try again — and without the
header a retry books a second appointment. With it:

- a new key runs the request and records the response;
- the same key with the **same** body returns the recorded response, without
  acting again;
- the same key with a **different** body returns `409 idempotency_conflict`;
- a key still running returns `409 request_in_progress`.

After a `409`, retry with a **new** key. Keys are scoped per account, so two
tools cannot collide.

`scheduled_at` is an ISO 8601 instant, stored in UTC; the app renders it in
Asia/Manila. `duration_minutes` defaults to 30. A `client_id` must belong to the
same account or the request is rejected. Time entries take the same ISO
instants for `start_time`/`end_time` — note the app's own manual-entry form
uses Manila wall-clock times, but the API speaks UTC instants throughout.

Created records still emit events (`client.created`, `call.created`), so a write
is visible on the feed — which is how you would trigger a confirmation email.
Time entries are the exception: they emit no events, deliberately, because of
their volume.

Validation lives in `lib/api-mutations.ts` and is shared with the app's own forms,
so a rule cannot apply to one path and not the other.

## Rate limits

Each API key may make **120 requests per minute**. Over that, requests return
`429 rate_limited` with a `Retry-After` header — exponential backoff is the
expected response. The counter is in-memory per instance, so on serverless it is
a ceiling rather than an exact quota; it exists to stop a runaway loop, not to
meter usage.

## Currency conversion

`GET /api/v1/fx?from=USD&to=PHP&amount=100` converts money at the same rates
the app uses for home-currency totals — ECB reference fixings (Frankfurter),
cached per Manila day, with a fallback provider for currencies the ECB does
not publish. `amount` is optional: omit it for the pair rate alone.

```json
{ "from": "USD", "to": "PHP", "rate": 58.23, "amount": 100, "converted": 5823.0, "as_of": "2026-12-18" }
```

`rate` is units of `to` per 1 `from`; `as_of` is the Manila date the rate is
cached under. An unknown pair returns `404 rate_unavailable`; currencies must
come from the app's supported list. Rates are daily fixings, not tick data —
poll once per day per pair, not per record.

This is the same conversion the app applies when a client pays an invoice in
a different currency: the payment settles in the invoice's currency and the
home-currency equivalent is stored on the payment row.

## What is not built yet

Writes cover creates for clients, appointments, projects, tasks, time entries,
expenses and draft invoices, plus update/delete for clients and appointments.
There is still no update or delete for projects, tasks, time, expenses or
invoices — and no API to send an invoice, which stays a human decision in the
app.

Also absent: webhook endpoint management via the API itself (it lives in
Settings → Automation), and pagination on anything but the events feed.

Events are recorded by database triggers on `invoices`, `payments`, `calls`,
`clients`, `expenses`, `payment_claims`, `payment_methods`, `projects`, `tasks`
and `todos` — every write path, including this API. The trigger runs in the
same transaction as the change it records, and is wrapped so a fault in event
recording can never fail your actual work. Time entries are the one table with
no trigger, again for volume.

## Retention

Neither table is pruned by the app.

`events` grows forever. At this scale that is negligible, but if it ever matters,
set a scheduled `delete from public.events where created_at < now() - interval
'90 days'` — after checking that every consumer's cursor has moved past the point
being deleted.

`idempotency_keys` grows one row per write. A request that dies mid-flight leaves
its key marked `in_progress` forever, so that specific key can never be reused —
a new key works fine, so this is a leak rather than a failure. Prune the same
way, and more aggressively than events:

```sql
delete from public.idempotency_keys where created_at < now() - interval '30 days';
```

Prune only keys older than your longest plausible retry window, since deleting a
row forgets that a request already ran.
