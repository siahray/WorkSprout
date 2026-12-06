-- Focus notes: quick dated jots plus standalone notes, optionally linked to a
-- project or client. `day` is the calendar date the note belongs to; null
-- means a general note not tied to a day.
-- ---------------------------------------------------------------------------

create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  title text,
  body text not null,
  day date,
  project_id uuid references public.projects(id) on delete set null,
  client_id uuid references public.clients(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notes_title_length check (title is null or char_length(title) <= 200),
  constraint notes_body_not_blank check (char_length(trim(body)) > 0),
  constraint notes_body_length check (char_length(body) <= 10000)
);

create index if not exists notes_user_day_idx on public.notes (user_id, day);
create index if not exists notes_user_updated_idx on public.notes (user_id, updated_at desc);

alter table public.notes enable row level security;

drop policy if exists "Users manage own notes" on public.notes;
create policy "Users manage own notes"
  on public.notes for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop trigger if exists notes_set_updated_at on public.notes;
create trigger notes_set_updated_at
  before update on public.notes
  for each row execute procedure public.set_updated_at();
