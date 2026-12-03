-- Phase 2: in-app notifications and the automation run ledger.
--
-- `notifications` is the bell feed: rows are written by triggers (payment
-- claims) and by the cron runner (reminders, briefs). `dedupe_key` makes a
-- retried job safe — the same logical notification can only ever exist once
-- per (user, kind, key).
--
-- `automation_runs` is the idempotency ledger for scheduled jobs: one row per
-- (user, kind, period), claimed before any side effect runs. A crash leaves a
-- stale 'running' row that a later run may reclaim; 'failed' rows retry after
-- a backoff. Only the service role writes here — users get read-only audit.
--
-- Applied to the linked project with:
--   supabase db query -f supabase/migrations/20261203140000_notifications_automation.sql --linked

-- ---------------------------------------------------------------------------
-- 1. Notifications
-- ---------------------------------------------------------------------------

create table if not exists public.notifications (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  kind text not null,
  title text not null,
  body text,
  href text,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- The bell only ever asks "unread for this user, newest first".
create index if not exists notifications_user_feed_idx
  on public.notifications (user_id, read_at, created_at desc);

-- Cron jobs dedupe on this: insert … on conflict do nothing is the whole
-- retry-safety story for notification writes.
create unique index if not exists notifications_dedupe_key
  on public.notifications (user_id, kind, dedupe_key)
  where dedupe_key is not null;

alter table public.notifications enable row level security;

drop policy if exists "Users can manage their own notifications" on public.notifications;
create policy "Users can manage their own notifications"
  on public.notifications for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 2. Automation run ledger
-- ---------------------------------------------------------------------------

create table if not exists public.automation_runs (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  kind text not null,
  period_key text not null,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  ran_at timestamptz not null default now(),
  error text,
  unique (user_id, kind, period_key)
);

create index if not exists automation_runs_user_idx on public.automation_runs (user_id, kind);

alter table public.automation_runs enable row level security;

-- Read-only for the owner: the cron runner writes with the service role,
-- which bypasses RLS, so no insert/update policy exists for authenticated.
drop policy if exists "Users can view their own automation runs" on public.automation_runs;
create policy "Users can view their own automation runs"
  on public.automation_runs for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 3. Claim submissions raise a notification
--
-- A dedicated trigger keeps `record_payment_claim_event` (the event log)
-- untouched. Wrapped so a notification fault can never fail the client's
-- claim insert — same contract as the event trigger.
-- ---------------------------------------------------------------------------

create or replace function public.notify_payment_claim()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number text;
begin
  if tg_op <> 'INSERT' then
    return null;
  end if;

  select i.number into v_number
  from public.invoices i
  where i.id = new.invoice_id;

  begin
    insert into public.notifications (user_id, kind, title, body, href, dedupe_key)
    values (
      new.user_id,
      'payment.claimed',
      'Payment submitted for review',
      'A client reports a payment of ₱' || trim(to_char(new.amount, 'FM999,999,990.00'))
        || ' (ref ' || new.reference_number || ')'
        || case when v_number is not null then ' on invoice ' || v_number else '' end
        || ' — confirm it against your records.',
      '/invoices/' || new.invoice_id::text,
      new.id::text
    )
    on conflict (user_id, kind, dedupe_key) where dedupe_key is not null do nothing;
  exception when others then
    raise warning 'notify_payment_claim failed: %', sqlerrm;
  end;

  return null;
end;
$$;

drop trigger if exists notify_payment_claim on public.payment_claims;
create trigger notify_payment_claim
  after insert on public.payment_claims
  for each row execute function public.notify_payment_claim();
