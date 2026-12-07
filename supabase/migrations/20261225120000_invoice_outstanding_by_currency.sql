-- invoice_outstanding() sums balances across every currency into one number,
-- which stops being meaningful once clients can be billed in different
-- currencies. This variant returns per-currency totals so callers can convert
-- or display each bucket honestly. The old function stays for compatibility.
create or replace function public.invoice_outstanding_by_currency()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    jsonb_object_agg(v.currency, v.total),
    '{}'::jsonb
  )
  from (
    select coalesce(v.currency, 'PHP') as currency, sum(v.balance)::numeric as total
    from public.invoice_balances v
    where v.status in ('sent', 'partial')
    group by coalesce(v.currency, 'PHP')
  ) v
$$;

revoke all on function public.invoice_outstanding_by_currency() from public, anon;
grant execute on function public.invoice_outstanding_by_currency() to authenticated;
