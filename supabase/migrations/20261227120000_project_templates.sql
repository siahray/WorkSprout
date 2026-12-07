-- Project templates: reusable project blueprints (name, description, rates).
-- A template is a snapshot of a project's setup — it carries no client,
-- phases, or tasks; applying one just prefills the new-project form.

create table if not exists public.project_templates (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  name text not null,
  description text,
  hourly_rate numeric(10, 2),
  fixed_rate numeric(10, 2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_templates_name_not_blank check (char_length(trim(name)) > 0),
  constraint project_templates_name_length check (char_length(name) <= 200)
);

create index if not exists project_templates_user_idx on public.project_templates (user_id);

alter table public.project_templates enable row level security;

drop policy if exists "Users can manage their own project templates" on public.project_templates;
create policy "Users can manage their own project templates"
  on public.project_templates for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists project_templates_set_updated_at on public.project_templates;
create trigger project_templates_set_updated_at
  before update on public.project_templates
  for each row execute procedure public.set_updated_at();
