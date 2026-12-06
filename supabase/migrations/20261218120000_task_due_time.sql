-- Optional Manila wall-clock deadline for project tasks. `due_date` stays the
-- calendar date the Focus calendar groups by; rows without a time keep the
-- existing date-only behavior. RLS is inherited from tasks.

alter table public.tasks
  add column if not exists due_time time;
