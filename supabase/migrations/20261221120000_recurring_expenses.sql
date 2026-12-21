-- Recurring expenses: an expense flagged `recurring` is its own template —
-- the row is the first occurrence and recurring_next_on schedules the clones
-- the expense.recurring job writes. Generated rows are plain expenses
-- (recurring = false) carrying automation_period, so a retried run cannot
-- double-post a period — the same guard recurring invoices use.

alter table public.expenses
  add column if not exists recurring boolean not null default false,
  add column if not exists recurring_cadence text
    check (recurring_cadence in ('weekly', 'monthly', 'yearly')),
  add column if not exists recurring_next_on date,
  add column if not exists automation_period text;

alter table public.expenses
  drop constraint if exists expenses_recurring_fields_check;
alter table public.expenses
  add constraint expenses_recurring_fields_check
  check (not recurring or (recurring_cadence is not null and recurring_next_on is not null));

create unique index if not exists expenses_automation_period_key
  on public.expenses (user_id, automation_period)
  where automation_period is not null;

create index if not exists expenses_recurring_due_idx
  on public.expenses (recurring_next_on)
  where recurring;
