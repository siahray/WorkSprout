-- Rate-card packages gain revision terms: how many revision rounds the price
-- covers and what an extra round costs (in the rate's own currency). Projects
-- gain a freetext inclusion list — what the engagement covers — which the
-- project form pre-fills from a linked rate's inclusions.

alter table public.service_rates
  add column if not exists revisions_included integer,
  add column if not exists extra_revision_rate numeric(12, 2);

alter table public.service_rates
  drop constraint if exists service_rates_revisions_included_check,
  drop constraint if exists service_rates_extra_revision_rate_check;

alter table public.service_rates
  add constraint service_rates_revisions_included_check
    check (revisions_included is null or (revisions_included >= 0 and revisions_included <= 100)),
  add constraint service_rates_extra_revision_rate_check
    check (extra_revision_rate is null or extra_revision_rate > 0);

alter table public.projects
  add column if not exists inclusions jsonb not null default '[]'::jsonb;
