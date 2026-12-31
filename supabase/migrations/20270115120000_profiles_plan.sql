-- Plan tier for entitlement checks (lib/plans.ts). Default 'tree' keeps every
-- existing and new beta account on full access; when billing ships the default
-- flips to 'sprout' and existing users are backfilled per the grandfathering
-- decision in docs/plans.md. Paddle subscription state will live in its own
-- table later — this column is the resolved entitlement, not the billing record.
alter table public.profiles
  add column if not exists plan text not null default 'tree'
  check (plan in ('sprout', 'seedling', 'sapling', 'tree'));
