-- Invoice kind: distinguishes special invoice roles (currently 'downpayment'
-- for project deposit requests) from regular invoices. The partial unique
-- index makes "one live down payment per project" physically impossible —
-- voiding or deleting the invoice frees the slot so it can be re-requested.
--
-- Applied with: supabase db query -f supabase/migrations/20270109120000_invoice_kind.sql --linked

alter table public.invoices
  add column if not exists kind text not null default 'standard';

alter table public.invoices
  drop constraint if exists invoices_kind_check;
alter table public.invoices
  add constraint invoices_kind_check check (kind in ('standard', 'downpayment'));

create unique index if not exists invoices_one_downpayment_per_project
  on public.invoices (project_id)
  where kind = 'downpayment' and status <> 'void';
