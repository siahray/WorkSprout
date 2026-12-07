-- Link a project to a rate-card entry. The link does two things: the project
-- form can prefill its pricing from the rate, and the invoice builder can
-- offer the rate as a line item when billing that project. Clearing the rate
-- card entry keeps the project (set null) — projects never break on delete.

alter table public.projects
  add column if not exists service_rate_id uuid references public.service_rates(id) on delete set null;

create index if not exists projects_service_rate_idx on public.projects (service_rate_id);
