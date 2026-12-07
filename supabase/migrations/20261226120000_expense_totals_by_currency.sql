-- expense_totals() sums amounts across currencies into single numbers, which
-- breaks once expenses can be recorded in different currencies. This variant
-- returns per-currency buckets for the all-time and this-month totals; the
-- entry count is currency-agnostic and stays a plain number.
create or replace function public.expense_totals_by_currency(p_month_start date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total', coalesce((
      select jsonb_object_agg(currency, total)
      from (
        select coalesce(e.currency, 'PHP') as currency, sum(e.amount)::numeric as total
        from public.expenses e
        group by coalesce(e.currency, 'PHP')
      ) t
    ), '{}'::jsonb),
    'entries', (select count(*) from public.expenses),
    'month_total', coalesce((
      select jsonb_object_agg(currency, total)
      from (
        select coalesce(e.currency, 'PHP') as currency, sum(e.amount)::numeric as total
        from public.expenses e
        where e.spent_on >= p_month_start
          and e.spent_on < (p_month_start + interval '1 month')::date
        group by coalesce(e.currency, 'PHP')
      ) t
    ), '{}'::jsonb)
  )
$$;

revoke all on function public.expense_totals_by_currency(date) from public, anon;
grant execute on function public.expense_totals_by_currency(date) to authenticated;
