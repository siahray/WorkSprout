-- Query-plan audit: partial indexes for the platform-wide cron scans and the
-- retention purges. Every index here matches an existing predicate exactly, so
-- each stays small — drafts, done tasks, and cancelled calls never enter them.

-- overdue-invoices / payment-bump / daily-brief scan invoice_balances for
-- base_status = 'sent' (raw invoices.status) with a due_date bound. The view
-- joins payments per row, so this is the hottest recurring query in the app.
create index if not exists invoices_sent_due_date_idx
  on public.invoices (due_date)
  where status = 'sent';

-- task-deadlines scans all tasks where due_date <= tomorrow and status != 'done'.
create index if not exists tasks_open_due_date_idx
  on public.tasks (due_date)
  where status <> 'done';

-- call-reminders scans scheduled calls inside a time horizon, platform-wide.
-- The existing (user_id, scheduled_at) index can't serve a cross-user scan.
create index if not exists calls_scheduled_at_idx
  on public.calls (scheduled_at)
  where status = 'scheduled';

-- quotation-followup scans all quotations with status = 'sent'.
create index if not exists quotations_sent_idx
  on public.quotations (sent_at)
  where status = 'sent';

-- retention purges automation_runs per user by ran_at; the unique key is
-- (user_id, kind, period_key) and doesn't cover the purge predicate.
create index if not exists automation_runs_user_ran_at_idx
  on public.automation_runs (user_id, ran_at);

-- unread badge count filters user_id + unread = true; keep it off the full
-- thread-order index.
create index if not exists inbox_threads_user_unread_idx
  on public.inbox_threads (user_id)
  where unread;
