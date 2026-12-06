-- Target completion dates for project phases and tasks. Nullable — undated
-- rows simply show no date. RLS is inherited from the parent tables' existing
-- policies (phases/tasks are already user-scoped).

alter table public.phases
  add column if not exists due_date date;

alter table public.tasks
  add column if not exists due_date date;
