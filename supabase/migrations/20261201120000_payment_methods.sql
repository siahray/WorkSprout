-- QR-code payments: a freelancer lists their e-wallet/bank QR codes, a client
-- scans one, pays externally (outside WorkSprout — there is no payment gateway
-- integration here), then submits a claim with the transfer's details and a
-- screenshot as proof. The freelancer checks the claim against what actually
-- landed and confirms or rejects it; confirming records a normal `payments` row,
-- so the invoice balance updates exactly as it would for a manually logged payment.
--
-- Applied to the linked project with:
--   supabase db query -f supabase/migrations/20261201120000_payment_methods.sql --linked

do $$
begin
  if not exists (select 1 from pg_type where typname = 'payment_method_category') then
    create type payment_method_category as enum ('ewallet', 'bank');
  end if;
end $$;

create table if not exists public.payment_methods (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  category payment_method_category not null,
  label text not null,
  account_name text not null,
  account_number text not null,
  qr_code_path text not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_methods_label_not_blank check (char_length(trim(label)) > 0)
);

create index if not exists payment_methods_user_id_idx on public.payment_methods (user_id);

alter table public.payment_methods enable row level security;

drop policy if exists "Users can manage their own payment methods" on public.payment_methods;
create policy "Users can manage their own payment methods"
  on public.payment_methods for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop trigger if exists payment_methods_set_updated_at on public.payment_methods;
create trigger payment_methods_set_updated_at
  before update on public.payment_methods
  for each row execute procedure public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Payment claims: submitted anonymously (service role, from the public invoice
-- page) against an invoice's public_token, so there is no RLS policy granting
-- anon insert here — the app validates the token server-side and writes with
-- the service role instead, same trust boundary as the Storage upload below.
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_type where typname = 'payment_claim_status') then
    create type payment_claim_status as enum ('pending', 'confirmed', 'rejected');
  end if;
end $$;

create table if not exists public.payment_claims (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  invoice_id uuid references public.invoices(id) on delete cascade not null,
  client_id uuid references public.clients(id) on delete cascade not null,
  payment_method_id uuid references public.payment_methods(id) on delete set null,
  sender_account_name text not null,
  sender_account_number text not null,
  reference_number text not null,
  amount numeric(12, 2) not null check (amount > 0),
  screenshot_path text not null,
  status payment_claim_status not null default 'pending',
  reviewed_at timestamptz,
  payment_id uuid references public.payments(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists payment_claims_invoice_id_idx on public.payment_claims (invoice_id);
create index if not exists payment_claims_user_id_idx on public.payment_claims (user_id, status);

alter table public.payment_claims enable row level security;

drop policy if exists "Users can manage claims on their invoices" on public.payment_claims;
create policy "Users can manage claims on their invoices"
  on public.payment_claims for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Public read: the payment methods available to pay a given invoice
-- ---------------------------------------------------------------------------

create or replace function public.invoice_payment_methods(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', pm.id,
        'category', pm.category::text,
        'label', pm.label,
        'account_name', pm.account_name,
        'account_number', pm.account_number
      )
      order by pm.category, pm.label
    ),
    '[]'::jsonb
  )
  from public.invoices i
  join public.payment_methods pm on pm.user_id = i.user_id
  where i.public_token = p_token and pm.archived_at is null;
$$;

revoke all on function public.invoice_payment_methods(uuid) from public;
grant execute on function public.invoice_payment_methods(uuid) to anon, authenticated;
