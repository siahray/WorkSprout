-- User-defined note folders. The project/client groupings in the Notes sidebar
-- are derived from each note's links; these are free-form folders the user
-- names themselves. Deleting a folder keeps its notes and clears the link.
-- ---------------------------------------------------------------------------

create table if not exists public.note_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint note_folders_name_length check (char_length(trim(name)) between 1 and 60)
);

create index if not exists note_folders_user_idx on public.note_folders (user_id, name);

alter table public.note_folders enable row level security;

drop policy if exists "Users manage own note folders" on public.note_folders;
create policy "Users manage own note folders"
  on public.note_folders for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop trigger if exists note_folders_set_updated_at on public.note_folders;
create trigger note_folders_set_updated_at
  before update on public.note_folders
  for each row execute procedure public.set_updated_at();

alter table if exists public.notes
  add column if not exists folder_id uuid references public.note_folders(id) on delete set null;

create index if not exists notes_user_folder_idx on public.notes (user_id, folder_id);
