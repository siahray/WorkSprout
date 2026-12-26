-- invoice_balances: replace the per-row name subselects with plain joins and
-- pre-aggregate payments once per query instead of inside the row group.
-- Column names, types, and derived-status semantics are unchanged; the pgTAP
-- suite (critical_invariants.test.sql) covers balance correctness.

drop view if exists public.invoice_balances;
create view public.invoice_balances
with (security_invoker = true) as
select
  i.id,
  i.user_id,
  i.client_id,
  i.project_id,
  i.number,
  i.issue_date,
  i.due_date,
  i.currency,
  i.tax_rate,
  i.tax_label,
  i.taxes,
  i.subtotal,
  i.tax_amount,
  i.total,
  i.notes,
  i.public_token,
  i.sent_at,
  i.sent_to,
  i.created_at,
  i.updated_at,
  i.status as base_status,
  c.name as client_name,
  pr.name as project_name,
  coalesce(pay.total, 0)::numeric(12, 2) as amount_paid,
  (i.total - coalesce(pay.total, 0))::numeric(12, 2) as balance,
  case
    when i.status = 'void' then 'void'
    when i.status = 'draft' then 'draft'
    when coalesce(pay.total, 0) >= i.total then 'paid'
    when coalesce(pay.total, 0) > 0 then 'partial'
    else 'sent'
  end as status
from public.invoices i
left join public.clients c on c.id = i.client_id
left join public.projects pr on pr.id = i.project_id
left join (
  select p.invoice_id, sum(p.amount)::numeric(12, 2) as total
  from public.payments p
  group by p.invoice_id
) pay on pay.invoice_id = i.id;
