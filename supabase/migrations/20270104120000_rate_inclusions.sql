-- What a rate-card package includes ("5 pages", "CMS", "database"). Stored as
-- a jsonb array of strings; when a rate is inserted into an invoice or
-- quotation line, the inclusions are appended to the line description so the
-- client sees the scope, not just the price.

alter table public.service_rates
  add column if not exists inclusions jsonb not null default '[]'::jsonb;
