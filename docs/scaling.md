# Scaling readiness

What "load balancing" means on this stack, what state lives where, and the
tripwires that say when to revisit each layer. Audited against the 100–1000
user target; update when the architecture changes.

## Load balancing itself: nothing to build

Vercel distributes requests across function instances automatically — there
is no load balancer to configure, no sticky-session concern (auth is a JWT in
a cookie, verified per request), and no single point in the app tier. The
real work is keeping every instance **stateless and interchangeable**, which
is what this document audits.

## State inventory

| State | Where it lives | Multi-instance safe? |
|---|---|---|
| Sessions / auth | Supabase JWT in cookies | Yes — verified per request, no server session store |
| Rate limits (anonymous) | Redis → `rate_limit_buckets` RPC → in-memory | Yes — tiers degrade; memory is per-instance ceiling by design |
| Rate limits (API keys) | In-memory per instance | Partial — multiplies by instance count; acceptable, revisit if `/api/v1` sees abuse |
| Job claims / schedules | `automation_runs` (Postgres) | Yes — the claim is the mutex; cron and QStash overlap is safe |
| Job execution | Inline in cron, or QStash → `/api/jobs/receive` when configured | Yes — one message = one invocation |
| Webhook deliveries | `webhook_deliveries` table (the queue) | Yes — status + `next_attempt_at` is the source of truth |
| Read-through cache | Upstash Redis (optional) | Yes — cache misses reconstruct from Postgres |
| FX rates | `fx_rates` table (Postgres) | Yes — DB-cached per Manila day |
| Uploaded files | Supabase Storage | Yes — object store, not instance state |
| In-memory `Map`s | `abuse-limit`, `api-rate-limit` buckets; per-call FX aggregates | Intentional — per-instance fallback ceilings only |

## Database

- **Indexes:** query-plan audit migration (`20270114120000`) covers the
  platform-wide cron scans; per-user paths were already indexed. Re-run the
  audit if `pg_stat_statements` shows new hot queries.
- **Connection pooling:** serverless functions should connect through the
  Supabase **pooler** (transaction mode, port 6543) for the service role if
  connection counts ever matter — each warm instance holds a small pool.
  Supabase's own pooler is already in front of Postgres; the app's
  `createAdminClient` uses the pooled URL when configured.
- **Read replica:** not needed until reads dominate writes by an order of
  magnitude. The dashboard/report aggregate RPCs are the first candidates if
  that day comes.

## Known ceilings and tripwires

| Ceiling | Tripwire | Fix when hit |
|---|---|---|
| Vercel cron granularity (daily on Hobby, ~1/min on Pro) | Webhook/notifications feel laggy | QStash schedules can replace `vercel.json` crons at any interval — the receiver already exists |
| Cron `maxDuration` (300s) | Cron response approaches the cap | Already mitigated: QStash mode makes the invocation a publish-only sweep |
| Single-region functions (`syd1`) | Users far from Sydney see latency | Vercel multi-region is a dashboard toggle; the app has no region-pinned state |
| Postgres write throughput | `automation_runs`/`events` insert contention | Retention job already bounds table size; partitioning only if telemetry demands it |
| Per-instance API-key rate limit | Sustained `/api/v1` abuse across instances | Move `api-rate-limit` buckets onto the Redis/PG tiers already built |

## Rules for new code

1. **No module-level mutable state** that must be shared — anything two
   instances must agree on goes to Postgres, Redis, or Supabase Storage.
2. **Cron-suitable work stays idempotent** — claim before side effects, keyed
   so replays are no-ops. The QStash receiver relies on this.
3. **Heavy reads get aggregates, not row downloads** — follow the
   `expense_totals_by_currency` / `project_*_totals` RPC pattern; never pull a
   whole table to sum it in JS.
4. **Cache with a TTL and an invalidation path** — `cachedJson` keys must be
   deletable from the write path that changes the data.
