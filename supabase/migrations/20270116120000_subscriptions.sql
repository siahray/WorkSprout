-- Paddle subscription state. Written exclusively by the Paddle webhook
-- (service role); users get read-only access to their own rows so the app can
-- show billing status. `profiles.plan` stays the base entitlement — an active
-- subscription overrides it in lib/plans.ts resolvePlan().

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  paddle_subscription_id text not null unique,
  paddle_customer_id text not null,
  plan text not null check (plan in ('sprout', 'seedling', 'sapling', 'tree')),
  status text not null,
  billing_interval text,
  currency_code text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  scheduled_change jsonb,
  custom_data jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- resolvePlan looks up the newest live subscription per user.
create index if not exists subscriptions_user_status_idx
  on public.subscriptions (user_id, status);
-- Portal sessions and customer lookups key off the Paddle customer id.
create index if not exists subscriptions_customer_idx
  on public.subscriptions (paddle_customer_id);

create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

alter table public.subscriptions enable row level security;

-- Read-only for owners. No insert/update/delete policies: all writes go
-- through the service-role client in the webhook route.
drop policy if exists "Users can read their own subscriptions" on public.subscriptions;
create policy "Users can read their own subscriptions"
  on public.subscriptions for select
  to authenticated
  using ((select auth.uid()) = user_id);
