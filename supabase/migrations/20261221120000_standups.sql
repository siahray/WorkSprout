-- Daily stand-up: one check-in per user per day in the classic format —
-- what happened yesterday, what's planned today, what's blocking. `day` is
-- the Manila date the stand-up belongs to; unique per user so saves upsert.
-- ---------------------------------------------------------------------------

create table if not exists public.standups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  day date not null,
  yesterday text,
  today_plan text,
  blockers text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists standups_user_day_idx on public.standups (user_id, day);
create index if not exists standups_user_day_desc_idx on public.standups (user_id, day desc);

alter table public.standups enable row level security;

drop policy if exists "Users manage own standups" on public.standups;
create policy "Users manage own standups"
  on public.standups for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop trigger if exists standups_set_updated_at on public.standups;
create trigger standups_set_updated_at
  before update on public.standups
  for each row execute procedure public.set_updated_at();
