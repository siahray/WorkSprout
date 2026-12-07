-- Rate card: reusable service items a freelancer bills repeatedly — fixed
-- packages, hourly services, retainers. Invoice lines can be filled from these
-- instead of retyping the same fees. Amounts carry their own currency so a
-- rate card can price services billed to clients in different currencies.

create table if not exists public.service_rates (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  name text not null,
  -- What one unit of the rate buys, e.g. "project", "hour", "month". Printed
  -- as context on the invoice line, not billed math.
  unit text not null default 'unit',
  unit_rate numeric(12, 2) not null check (unit_rate > 0),
  currency text not null default 'PHP',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint service_rates_name_not_blank check (char_length(trim(name)) > 0),
  constraint service_rates_name_length check (char_length(name) <= 200)
);

create index if not exists service_rates_user_idx on public.service_rates (user_id);

alter table public.service_rates enable row level security;

drop policy if exists "Users can manage their own service rates" on public.service_rates;
create policy "Users can manage their own service rates"
  on public.service_rates for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists service_rates_set_updated_at on public.service_rates;
create trigger service_rates_set_updated_at
  before update on public.service_rates
  for each row execute procedure public.set_updated_at();
