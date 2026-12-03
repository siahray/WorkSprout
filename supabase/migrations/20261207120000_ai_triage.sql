-- Phase 5.2: AI triage spend tracking.
--
-- Every model call an inbound email triggers is metered here so the per-user
-- daily token cap in lib/ai/triage.ts can refuse work before it happens.
-- Written by the service role (webhook), readable by the owner.
--
-- Applied to the linked project with:
--   supabase db push

create table if not exists public.ai_usage_daily (
  user_id uuid not null references public.profiles(id) on delete cascade,
  -- Manila calendar day, matching how the rest of the app buckets "today".
  day date not null,
  calls integer not null default 0 check (calls >= 0),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  primary key (user_id, day)
);

alter table public.ai_usage_daily enable row level security;

drop policy if exists "Users can read their own AI usage" on public.ai_usage_daily;
create policy "Users can read their own AI usage"
  on public.ai_usage_daily for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- One triage proposal per message, ever — a webhook retry cannot re-run the
-- model for the same email.
create unique index if not exists inbox_actions_triage_message_key
  on public.inbox_actions (message_id)
  where kind = 'triage' and message_id is not null;
