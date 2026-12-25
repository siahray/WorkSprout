-- Dashboard aggregates: per-project money totals so the dashboard stops
-- downloading every invoice and expense row to compute margins in JS.
-- Both run as the caller (security invoker), so RLS still scopes to own rows.

-- Sum of invoice totals per project per currency. Mirrors the dashboard's
-- margin math: drafts and voids excluded, project-less (overhead) excluded.
create or replace function public.project_invoice_totals()
returns table (project_id uuid, currency text, total numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    b.project_id,
    coalesce(b.currency, 'PHP') as currency,
    sum(b.total)::numeric as total
  from public.invoice_balances b
  where b.project_id is not null
    and b.status not in ('draft', 'void')
  group by b.project_id, coalesce(b.currency, 'PHP')
$$;

revoke all on function public.project_invoice_totals() from public, anon;
grant execute on function public.project_invoice_totals() to authenticated;

-- Sum of expense amounts per project per currency (all-time, matches the
-- dashboard's project margin). Overhead expenses have no project_id.
create or replace function public.project_expense_totals()
returns table (project_id uuid, currency text, total numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    e.project_id,
    coalesce(e.currency, 'PHP') as currency,
    sum(e.amount)::numeric as total
  from public.expenses e
  where e.project_id is not null
  group by e.project_id, coalesce(e.currency, 'PHP')
$$;

revoke all on function public.project_expense_totals() from public, anon;
grant execute on function public.project_expense_totals() to authenticated;
