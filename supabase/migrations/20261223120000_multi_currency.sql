-- Multi-currency groundwork: a home currency per workspace, a billing
-- currency per client (invoices inherit it but can override), a currency on
-- expenses, and a shared daily cache of FX rates fetched from a public
-- provider. Rates are written only by the service role — users may poison
-- each other's conversions otherwise.

alter table public.profiles
  add column if not exists currency text not null default 'PHP';

alter table public.clients
  add column if not exists currency text not null default 'PHP';

alter table public.expenses
  add column if not exists currency text not null default 'PHP';

create table if not exists public.fx_rates (
  -- Manila calendar day the rate was fetched, matching ai_usage_daily.
  day date not null,
  base text not null,
  quote text not null,
  -- Units of `quote` per 1 unit of `base` (1 USD = 64.08 PHP → base USD,
  -- quote PHP, rate 64.08).
  rate numeric(18, 8) not null check (rate > 0),
  primary key (day, base, quote)
);

alter table public.fx_rates enable row level security;

-- Reference data, identical for everyone — safe for any signed-in user to read.
create policy "Authenticated users can read fx rates"
  on public.fx_rates for select
  to authenticated
  using (true);
