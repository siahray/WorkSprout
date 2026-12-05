-- Per-user automation preferences. One JSONB column holds every toggle so a
-- new automation never needs another migration. invoice_cadence (added in
-- 20261212120000) folds into automation_prefs.invoiceCadence.

alter table public.profiles
  add column automation_prefs jsonb not null default '{}';

update public.profiles
set automation_prefs = jsonb_build_object('invoiceCadence', invoice_cadence)
where invoice_cadence <> 'weekly';

alter table public.profiles drop column invoice_cadence;
