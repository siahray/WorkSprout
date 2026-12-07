-- Revision rounds: a project can declare how many revision rounds are
-- included in its price, and each round the freelancer runs is logged as a
-- row. The log is the source of truth for "used" — there is no counter column
-- to drift out of sync. Revisions past the included count are extras the
-- invoice builder can bill through a rate-card entry priced per revision.

alter table public.projects
  add column if not exists revisions_included integer
  constraint projects_revisions_included_nonneg check (revisions_included is null or revisions_included >= 0);

create table if not exists public.project_revisions (
  id uuid default gen_random_uuid() primary key,
  project_id uuid references public.projects(id) on delete cascade not null,
  -- What the round covered, e.g. "Homepage hero copy". Optional but useful
  -- when billing extras or settling disputes about what was revised.
  note text,
  created_at timestamptz not null default now(),
  constraint project_revisions_note_length check (note is null or char_length(note) <= 500)
);

create index if not exists project_revisions_project_idx
  on public.project_revisions (project_id, created_at);

alter table public.project_revisions enable row level security;

drop policy if exists "Users can manage revisions of their projects" on public.project_revisions;
create policy "Users can manage revisions of their projects"
  on public.project_revisions for all
  to authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = project_revisions.project_id
        and p.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = project_revisions.project_id
        and p.user_id = (select auth.uid())
    )
  );
