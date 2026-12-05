-- Per-user cadence for the automatic unbilled-time invoice draft job.
-- 'weekly' preserves the existing Friday behavior; 'off' disables drafting.

alter table public.profiles
  add column invoice_cadence text not null default 'weekly'
    check (invoice_cadence in ('off', 'daily', 'weekly', 'biweekly', 'monthly'));
