-- Phase 4: integration surface.
--
-- Three pieces:
--   * record_event coverage for payment_methods, projects, tasks and todos
--     (payment_claims already emits payment.claimed via its own trigger)
--   * webhook_endpoints + webhook_deliveries: push delivery of events to
--     user-registered HTTPS endpoints, enqueued by trigger in the same
--     transaction as the event itself
--   * an enqueue trigger on events that fans each event out to matching
--     endpoints, so no poller can miss one
--
-- Applied to the linked project with:
--   supabase db push

-- ---------------------------------------------------------------------------
-- 1. record_event: four more tables
-- ---------------------------------------------------------------------------
-- tasks has no user_id column — ownership lives on the parent project, so the
-- function resolves it there. payment_methods carries account_number and
-- qr_code_path, which are redacted from the payload: the feed may be relayed
-- to third parties and neither belongs in it.

create or replace function public.record_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_table text := tg_table_name;
  v_entity text;
  v_row jsonb;
  v_user uuid;
  v_type text;
  v_payload jsonb;
begin
  -- Wrapped so a bug in here can never fail the user's actual write. An event
  -- is a notification about a change, not part of it.
  begin
    -- NEW is unassigned on DELETE and OLD on INSERT, so read from whichever
    -- exists rather than referencing both.
    if tg_op = 'DELETE' then
      v_row := to_jsonb(old);
    else
      v_row := to_jsonb(new);
    end if;

    v_entity := case v_table
      when 'invoices' then 'invoice'
      when 'payments' then 'payment'
      when 'calls' then 'call'
      when 'clients' then 'client'
      when 'expenses' then 'expense'
      when 'payment_methods' then 'payment_method'
      when 'projects' then 'project'
      when 'tasks' then 'task'
      when 'todos' then 'todo'
      else v_table
    end;

    v_user := nullif(v_row ->> 'user_id', '')::uuid;

    -- tasks.user_id does not exist; the project owns the task.
    if v_user is null and v_table = 'tasks' then
      v_user := (
        select p.user_id from public.projects p
        where p.id = nullif(v_row ->> 'project_id', '')::uuid
      );
    end if;

    v_payload := v_row - 'public_token';

    -- Never let payout details or storage paths reach the feed.
    if v_table = 'payment_methods' then
      v_payload := v_payload - 'account_number' - 'qr_code_path';
    end if;

    if tg_op = 'INSERT' then
      v_type := case v_table when 'payments' then 'payment.recorded' else v_entity || '.created' end;
    elsif tg_op = 'DELETE' then
      v_type := v_entity || '.deleted';
    elsif v_table = 'invoices' then
      -- Only the transitions worth reacting to are distinguished from a plain edit.
      if new.status = 'void' and old.status is distinct from 'void' then
        v_type := 'invoice.voided';
      elsif new.sent_at is distinct from old.sent_at and new.sent_at is not null then
        v_type := 'invoice.sent';
      elsif new.status = 'sent' and old.status = 'draft' then
        v_type := 'invoice.sent';
      else
        v_type := 'invoice.updated';
      end if;
    elsif v_table = 'calls' then
      if new.invited_at is distinct from old.invited_at and new.invited_at is not null then
        v_type := 'call.invite_sent';
      elsif new.status is distinct from old.status then
        v_type := 'call.status_changed';
      else
        v_type := 'call.updated';
      end if;
    else
      v_type := v_entity || '.updated';
    end if;

    -- Enrich with the names a tool would otherwise have to look up.
    if v_table in ('invoices', 'payments', 'calls') then
      v_payload := v_payload || jsonb_build_object(
        'client_name',
        (
          select c.name from public.clients c
          where c.id = nullif(v_row ->> 'client_id', '')::uuid
        )
      );
    end if;

    if v_table = 'tasks' then
      v_payload := v_payload || jsonb_build_object(
        'project_name',
        (
          select p.name from public.projects p
          where p.id = nullif(v_row ->> 'project_id', '')::uuid
        )
      );
    end if;

    if v_table = 'payments' then
      v_payload := v_payload || jsonb_build_object(
        'invoice_number',
        (
          select i.number from public.invoices i
          where i.id = nullif(v_row ->> 'invoice_id', '')::uuid
        )
      );
    end if;

    if v_user is not null and v_type is not null then
      insert into public.events (user_id, type, payload) values (v_user, v_type, v_payload);
    end if;
  exception when others then
    raise warning 'record_event failed for % (op %): %', v_table, tg_op, sqlerrm;
  end;

  -- AFTER triggers ignore the return value.
  return null;
end;
$fn$;

drop trigger if exists record_event_payment_methods on public.payment_methods;
create trigger record_event_payment_methods
  after insert or update or delete on public.payment_methods
  for each row execute function public.record_event();

drop trigger if exists record_event_projects on public.projects;
create trigger record_event_projects
  after insert or update or delete on public.projects
  for each row execute function public.record_event();

drop trigger if exists record_event_tasks on public.tasks;
create trigger record_event_tasks
  after insert or update or delete on public.tasks
  for each row execute function public.record_event();

drop trigger if exists record_event_todos on public.todos;
create trigger record_event_todos
  after insert or update or delete on public.todos
  for each row execute function public.record_event();

-- ---------------------------------------------------------------------------
-- 2. Webhook endpoints and deliveries
-- ---------------------------------------------------------------------------

create table if not exists public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  url text not null,
  -- The HMAC signing secret. Stored because delivery needs it; shown to the
  -- owner exactly once at creation, like an API key.
  secret text not null,
  -- Subscribed event types. An empty array means "every event".
  events text[] not null default '{}'::text[],
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists webhook_endpoints_user_id_idx on public.webhook_endpoints (user_id);

drop trigger if exists webhook_endpoints_set_updated_at on public.webhook_endpoints;
create trigger webhook_endpoints_set_updated_at
  before update on public.webhook_endpoints
  for each row execute procedure public.set_updated_at();

alter table public.webhook_endpoints enable row level security;

drop policy if exists "Users can manage their own webhook endpoints" on public.webhook_endpoints;
create policy "Users can manage their own webhook endpoints"
  on public.webhook_endpoints for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- One row per (endpoint, event). The delivery worker claims due rows, POSTs
-- the event signed with the endpoint's secret, and retries with backoff until
-- MAX attempts, then leaves the row 'failed' as the dead-letter.
create table if not exists public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  endpoint_id uuid not null references public.webhook_endpoints(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_id bigint not null references public.events(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'delivered', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_status integer,
  last_error text,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  constraint webhook_deliveries_unique unique (endpoint_id, event_id)
);

create index if not exists webhook_deliveries_due_idx
  on public.webhook_deliveries (status, next_attempt_at);
create index if not exists webhook_deliveries_user_idx on public.webhook_deliveries (user_id, created_at desc);

alter table public.webhook_deliveries enable row level security;

-- Deliveries are written by the enqueue trigger and read by the worker with
-- the service role; the owner can inspect their own history.
drop policy if exists "Users can read their own webhook deliveries" on public.webhook_deliveries;
create policy "Users can read their own webhook deliveries"
  on public.webhook_deliveries for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 3. Fan-out: every new event becomes a pending delivery per matching endpoint
-- ---------------------------------------------------------------------------

create or replace function public.enqueue_webhook_deliveries()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  begin
    insert into public.webhook_deliveries (endpoint_id, user_id, event_id)
    select e.id, new.user_id, new.id
    from public.webhook_endpoints e
    where e.user_id = new.user_id
      and e.active
      and (cardinality(e.events) = 0 or new.type = any(e.events))
    on conflict (endpoint_id, event_id) do nothing;
  exception when others then
    raise warning 'enqueue_webhook_deliveries failed for event %: %', new.id, sqlerrm;
  end;

  return null;
end;
$fn$;

drop trigger if exists enqueue_webhook_deliveries on public.events;
create trigger enqueue_webhook_deliveries
  after insert on public.events
  for each row execute function public.enqueue_webhook_deliveries();
