-- Phase 5.1: inbound email inbox.
--
-- Resend receives mail for <user>@in.worksprout.app and POSTs metadata to
-- /api/webhooks/resend/inbound; the route fetches the body and attachments,
-- matches the sender to a client, and files everything into threads scoped by
-- user_id. `inbox_actions` is the audit/proposal table the AI slice (5.2)
-- fills in — 5.1 already uses it for the manual "create client" action.
--
-- Applied to the linked project with:
--   supabase db push

-- ---------------------------------------------------------------------------
-- 1. Per-user inbound address
-- ---------------------------------------------------------------------------
-- Derived from the signup email's local part, made unique with a numeric
-- suffix. Assigned once — an email change must not silently reroute a user's
-- inbound mail, so the trigger only fills a null value.

alter table public.profiles
  add column if not exists inbox_address text;

create unique index if not exists profiles_inbox_address_key
  on public.profiles (inbox_address)
  where inbox_address is not null;

create or replace function public.assign_inbox_address()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_base text;
  v_candidate text;
  v_suffix int := 1;
begin
  if new.inbox_address is not null then
    return new;
  end if;

  v_base := lower(regexp_replace(split_part(coalesce(new.email, ''), '@', 1), '[^a-z0-9._-]', '', 'g'));
  if v_base = '' then
    v_base := 'you-' || left(replace(new.id::text, '-', ''), 8);
  end if;
  v_base := left(v_base, 40);

  v_candidate := v_base || '@in.worksprout.app';
  while exists (
    select 1 from public.profiles p
    where p.inbox_address = v_candidate and p.id <> new.id
  ) loop
    v_suffix := v_suffix + 1;
    v_candidate := v_base || '-' || v_suffix || '@in.worksprout.app';
  end loop;

  new.inbox_address := v_candidate;
  return new;
end;
$fn$;

drop trigger if exists profiles_assign_inbox_address on public.profiles;
create trigger profiles_assign_inbox_address
  before insert or update of email on public.profiles
  for each row execute function public.assign_inbox_address();

-- Backfill existing profiles: touching email re-fires the trigger.
update public.profiles set email = email where inbox_address is null;

-- ---------------------------------------------------------------------------
-- 2. Threads, messages, actions
-- ---------------------------------------------------------------------------

create table if not exists public.inbox_threads (
  id uuid default gen_random_uuid() primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null default '',
  -- Set when the sender matches a client; null means "unknown sender" and the
  -- UI offers to create one.
  client_id uuid references public.clients(id) on delete set null,
  unread boolean not null default false,
  last_message_at timestamptz not null default now(),
  last_snippet text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inbox_threads_user_idx
  on public.inbox_threads (user_id, last_message_at desc);

drop trigger if exists inbox_threads_set_updated_at on public.inbox_threads;
create trigger inbox_threads_set_updated_at
  before update on public.inbox_threads
  for each row execute procedure public.set_updated_at();

create table if not exists public.inbox_messages (
  id uuid default gen_random_uuid() primary key,
  thread_id uuid not null references public.inbox_threads(id) on delete cascade,
  -- Denormalized for RLS and tenant scoping — always equals the thread's owner.
  user_id uuid not null references public.profiles(id) on delete cascade,
  direction text not null check (direction in ('inbound', 'outbound')),
  from_address text,
  to_address text,
  subject text,
  body_text text,
  body_html text,
  -- RFC Message-ID (angle brackets kept) — the key replies thread on.
  message_id text,
  in_reply_to text,
  -- Raw References header value (space-separated <id> chain). Named
  -- reference_ids because REFERENCES is a reserved word.
  reference_ids text,
  -- The provider's email id; the webhook dedupe key.
  resend_id text,
  created_at timestamptz not null default now()
);

create index if not exists inbox_messages_thread_idx
  on public.inbox_messages (thread_id, created_at);
create index if not exists inbox_messages_user_idx on public.inbox_messages (user_id);
create index if not exists inbox_messages_message_id_idx on public.inbox_messages (message_id);
-- One row per provider email per user — a Resend retry cannot double-file,
-- and a message CC'd to two WorkSprout users lands once for each.
create unique index if not exists inbox_messages_resend_id_key
  on public.inbox_messages (user_id, resend_id)
  where resend_id is not null;

create table if not exists public.inbox_actions (
  id uuid default gen_random_uuid() primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  thread_id uuid references public.inbox_threads(id) on delete cascade,
  message_id uuid references public.inbox_messages(id) on delete set null,
  -- 'create_client' today; the AI slice adds triage proposals.
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'proposed' check (status in ('proposed', 'executed', 'dismissed', 'failed')),
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inbox_actions_thread_idx on public.inbox_actions (thread_id);

drop trigger if exists inbox_actions_set_updated_at on public.inbox_actions;
create trigger inbox_actions_set_updated_at
  before update on public.inbox_actions
  for each row execute procedure public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. RLS — everything scoped to the owning user
-- ---------------------------------------------------------------------------

alter table public.inbox_threads enable row level security;
alter table public.inbox_messages enable row level security;
alter table public.inbox_actions enable row level security;

drop policy if exists "Users can manage their own inbox threads" on public.inbox_threads;
create policy "Users can manage their own inbox threads"
  on public.inbox_threads for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can manage their own inbox messages" on public.inbox_messages;
create policy "Users can manage their own inbox messages"
  on public.inbox_messages for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can manage their own inbox actions" on public.inbox_actions;
create policy "Users can manage their own inbox actions"
  on public.inbox_actions for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 4. Attachments gain a fourth parent: inbox messages
-- ---------------------------------------------------------------------------

alter table public.attachments
  add column if not exists message_id uuid references public.inbox_messages(id) on delete cascade;

create index if not exists attachments_message_id_idx on public.attachments (message_id);

alter table public.attachments drop constraint if exists attachments_parent_check;
alter table public.attachments add constraint attachments_parent_check check (
  (project_id is not null and invoice_id is null and expense_id is null and message_id is null)
  or (project_id is null and invoice_id is not null and expense_id is null and message_id is null)
  or (project_id is null and invoice_id is null and expense_id is not null and message_id is null)
  or (project_id is null and invoice_id is null and expense_id is null and message_id is not null)
);

-- Extend the ownership check with the message parent.
drop policy if exists "Users can manage their own attachments" on public.attachments;
create policy "Users can manage their own attachments"
  on public.attachments for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (
      (
        project_id is not null
        and exists (
          select 1 from public.projects p
          where p.id = project_id and p.user_id = (select auth.uid())
        )
      )
      or (
        invoice_id is not null
        and exists (
          select 1 from public.invoices i
          where i.id = invoice_id and i.user_id = (select auth.uid())
        )
      )
      or (
        expense_id is not null
        and exists (
          select 1 from public.expenses e
          where e.id = expense_id and e.user_id = (select auth.uid())
        )
      )
      or (
        attachments.message_id is not null
        and exists (
          select 1 from public.inbox_messages m
          where m.id = attachments.message_id and m.user_id = (select auth.uid())
        )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Bell notification on inbound mail
-- ---------------------------------------------------------------------------

create or replace function public.notify_inbound_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_thread public.inbox_threads%rowtype;
begin
  if tg_op <> 'INSERT' or new.direction <> 'inbound' then
    return null;
  end if;

  select * into v_thread from public.inbox_threads where id = new.thread_id;

  begin
    insert into public.notifications (user_id, kind, title, body, href, dedupe_key)
    values (
      new.user_id,
      'email.received',
      'New email: ' || coalesce(nullif(v_thread.subject, ''), new.subject, '(no subject)'),
      coalesce(new.from_address, 'Unknown sender'),
      '/inbox/' || new.thread_id::text,
      new.id::text
    )
    on conflict (user_id, kind, dedupe_key) where dedupe_key is not null do nothing;
  exception when others then
    raise warning 'notify_inbound_email failed: %', sqlerrm;
  end;

  return null;
end;
$$;

drop trigger if exists notify_inbound_email on public.inbox_messages;
create trigger notify_inbound_email
  after insert on public.inbox_messages
  for each row execute function public.notify_inbound_email();
