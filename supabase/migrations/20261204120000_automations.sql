-- Phase 3: real automations.
--
-- Four pieces of schema support the jobs in lib/automations/:
--   * time_entries.needs_review — the auto-stop job flags the entry it capped
--   * calls.follow_up_todo_id — makes "call completed → follow-up to-do"
--     exactly-once, enforced inside the call_followup RPC
--   * recurring_invoices — templates the cron job turns into draft invoices
--   * invoices.automation_period — a unique key per logical invoice period,
--     so no automation can ever create a second invoice for the same period
--
-- Applied to the linked project with:
--   supabase db query -f supabase/migrations/20261204120000_automations.sql --linked

-- ---------------------------------------------------------------------------
-- 1. Review flag for auto-stopped timers
-- ---------------------------------------------------------------------------

alter table public.time_entries
  add column if not exists needs_review boolean not null default false;

-- Editing an entry is the review: a human looked at it and corrected or
-- confirmed it, so the flag clears.
create or replace function public.update_manual_entry(
  p_id uuid,
  p_start timestamp,
  p_end timestamp,
  p_note text,
  p_billable boolean
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_user uuid;
begin
  v_user := (select auth.uid());

  if v_user is null then
    raise exception 'not authenticated';
  end if;

  if p_start is null or p_end is null or p_end <= p_start then
    raise exception 'invalid time range';
  end if;

  update public.time_entries
  set start_time = p_start at time zone 'Asia/Manila',
      end_time = p_end at time zone 'Asia/Manila',
      paused_at = null,
      paused_seconds = 0,
      duration_minutes = greatest(0, round(extract(epoch from (p_end - p_start)) / 60)::int),
      note = p_note,
      billable = coalesce(p_billable, billable),
      needs_review = false
  where id = p_id
    and user_id = v_user
    and invoice_id is null
    and end_time is not null;

  if not found then
    raise exception 'time entry not found';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Call follow-up marker + atomic todo creation
-- ---------------------------------------------------------------------------

alter table public.calls
  add column if not exists follow_up_todo_id uuid references public.todos(id) on delete set null;

create index if not exists calls_follow_up_todo_idx on public.calls (follow_up_todo_id);

-- One transaction: insert the to-do and point the call at it. Idempotent —
-- a retried cron run finds follow_up_todo_id already set and returns it.
-- Service-role only: the cron runner is the sole caller.
create or replace function public.call_followup(p_call_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_call public.calls%rowtype;
  v_todo uuid;
begin
  select * into v_call
  from public.calls
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call not found' using errcode = 'P0002';
  end if;

  if v_call.follow_up_todo_id is not null then
    return v_call.follow_up_todo_id;
  end if;

  insert into public.todos (user_id, title, due_date)
  values (
    v_call.user_id,
    'Follow up: ' || v_call.title,
    (now() at time zone 'Asia/Manila')::date
  )
  returning id into v_todo;

  update public.calls
  set follow_up_todo_id = v_todo
  where id = p_call_id;

  return v_todo;
end;
$$;

revoke all on function public.call_followup(uuid) from public, anon, authenticated;
grant execute on function public.call_followup(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Recurring invoice templates
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_type where typname = 'recurring_cadence') then
    create type recurring_cadence as enum ('weekly', 'monthly');
  end if;
end $$;

create table if not exists public.recurring_invoices (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  client_id uuid references public.clients(id) on delete cascade not null,
  project_id uuid references public.projects(id) on delete set null,
  label text not null,
  cadence recurring_cadence not null,
  -- Manual billable lines: [{description, quantity, unit_rate}].
  lines jsonb not null,
  next_run_on date not null,
  auto_send boolean not null default false,
  status text not null default 'active' check (status in ('active', 'paused')),
  last_run_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists recurring_invoices_due_idx
  on public.recurring_invoices (status, next_run_on);
create index if not exists recurring_invoices_user_idx on public.recurring_invoices (user_id);

drop trigger if exists recurring_invoices_set_updated_at on public.recurring_invoices;
create trigger recurring_invoices_set_updated_at
  before update on public.recurring_invoices
  for each row execute procedure public.set_updated_at();

alter table public.recurring_invoices enable row level security;

drop policy if exists "Users can manage their own recurring invoices" on public.recurring_invoices;
create policy "Users can manage their own recurring invoices"
  on public.recurring_invoices for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 4. One invoice per automation period, enforced by the database
-- ---------------------------------------------------------------------------
-- `automation_period` is set only by automation-generated invoices (weekly
-- drafts, project-final drafts, recurring runs). The partial unique index
-- makes "a second invoice for the same period" physically impossible — the
-- acceptance criterion for Phase 3, not just a convention.

alter table public.invoices
  add column if not exists automation_period text;

create unique index if not exists invoices_automation_period_key
  on public.invoices (user_id, automation_period)
  where automation_period is not null;
