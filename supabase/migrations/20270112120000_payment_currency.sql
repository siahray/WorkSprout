-- Currency-aware payments. A client can pay in a different currency than the
-- invoice is denominated in. `payments.amount` always stays in the invoice's
-- currency so invoice_balances keeps working untouched; what the client
-- actually sent is recorded alongside it, with the rate used and the
-- home-currency equivalent frozen at record time.

alter table public.payments
  add column if not exists currency text,
  add column if not exists paid_amount numeric(12,2),
  add column if not exists fx_rate numeric(18,8),
  add column if not exists amount_home numeric(12,2),
  add column if not exists home_currency text;

alter table public.payment_claims
  add column if not exists currency text;

-- confirm_payment_claim gains optional conversion params. The caller (the
-- Next.js action) owns FX lookups — Postgres has no access to the rate table's
-- providers — so it passes the already-converted settled amount plus the
-- paid-side details. Every new param defaults to null, which reproduces the
-- old behaviour exactly (settle claim.amount in the invoice currency).
drop function if exists public.confirm_payment_claim(uuid);

create or replace function public.confirm_payment_claim(
  p_claim_id uuid,
  p_amount numeric default null,
  p_currency text default null,
  p_paid_amount numeric default null,
  p_fx_rate numeric default null,
  p_amount_home numeric default null,
  p_home_currency text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_claim public.payment_claims%rowtype;
  v_invoice_status text;
  v_invoice_currency text;
  v_paid_currency text;
  v_settled numeric;
  v_paid numeric;
  v_rate numeric;
  v_method text;
  v_payment_id uuid;
begin
  if v_user is null then
    raise exception 'Your session expired — sign in again.' using errcode = '28000';
  end if;

  select * into v_claim
  from public.payment_claims
  where id = p_claim_id
  for update;

  if not found or v_claim.user_id <> v_user then
    raise exception 'That payment could not be found.' using errcode = 'P0002';
  end if;

  if v_claim.status <> 'pending' then
    raise exception 'That payment was already reviewed.' using errcode = 'P0001';
  end if;

  select i.status::text, i.currency into v_invoice_status, v_invoice_currency
  from public.invoices i
  where i.id = v_claim.invoice_id;

  if v_invoice_status is null then
    raise exception 'That invoice could not be found.' using errcode = 'P0002';
  end if;

  if v_invoice_status = 'void' then
    raise exception 'You cannot record a payment against a void invoice.' using errcode = 'P0003';
  end if;

  -- Paid currency only matters when it differs from the invoice's; storing
  -- null keeps old rows and same-currency payments indistinguishable.
  v_paid_currency := upper(coalesce(nullif(p_currency, ''), nullif(v_claim.currency, ''), ''));
  if v_paid_currency = '' or v_paid_currency = upper(coalesce(v_invoice_currency, '')) then
    v_paid_currency := null;
  end if;

  v_settled := coalesce(p_amount, v_claim.amount);
  v_paid := case when v_paid_currency is null then null else coalesce(p_paid_amount, v_claim.amount) end;
  v_rate := case when v_paid_currency is null then null else p_fx_rate end;

  select pm.label into v_method
  from public.payment_methods pm
  where pm.id = v_claim.payment_method_id;

  insert into public.payments (
    user_id, invoice_id, amount, paid_at, method, note,
    currency, paid_amount, fx_rate, amount_home, home_currency
  )
  values (
    v_user,
    v_claim.invoice_id,
    v_settled,
    current_date,
    v_method,
    'Ref: ' || v_claim.reference_number,
    v_paid_currency,
    v_paid,
    v_rate,
    p_amount_home,
    p_home_currency
  )
  returning id into v_payment_id;

  update public.payment_claims
  set status = 'confirmed', reviewed_at = now(), payment_id = v_payment_id
  where id = p_claim_id;

  return jsonb_build_object('payment_id', v_payment_id, 'invoice_id', v_claim.invoice_id);
end;
$$;

revoke all on function public.confirm_payment_claim(uuid, numeric, text, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.confirm_payment_claim(uuid, numeric, text, numeric, numeric, numeric, text) to authenticated;

-- The public invoice snapshot's latest-claim payload gains the currency the
-- client paid in, so the /i/ page can label the amount correctly.
create or replace function public.invoice_public(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'invoice', jsonb_build_object(
      'id', i.id,
      'number', i.number,
      'base_status', i.status::text,
      'issue_date', i.issue_date,
      'due_date', i.due_date,
      'currency', i.currency,
      'taxes', i.taxes,
      'subtotal', i.subtotal,
      'tax_amount', i.tax_amount,
      'total', i.total,
      'notes', i.notes,
      'project_name', (select pr.name from public.projects pr where pr.id = i.project_id),
      'sent_at', i.sent_at
    ),
    'items', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'description', x.description,
            'quantity', x.quantity,
            'unit_rate', x.unit_rate,
            'amount', x.amount
          )
          order by x.created_at
        ),
        '[]'::jsonb
      )
      from public.invoice_items x
      where x.invoice_id = i.id
    ),
    'payments', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'amount', p.amount,
            'paid_at', p.paid_at,
            'method', p.method
          )
          order by p.paid_at
        ),
        '[]'::jsonb
      )
      from public.payments p
      where p.invoice_id = i.id
    ),
    'claim', (
      select jsonb_build_object(
        'status', pc.status::text,
        'amount', pc.amount,
        'currency', pc.currency,
        'created_at', pc.created_at,
        'reviewed_at', pc.reviewed_at
      )
      from public.payment_claims pc
      where pc.invoice_id = i.id
      order by pc.created_at desc
      limit 1
    ),
    'client', jsonb_build_object(
      'name', c.name,
      'company', c.company,
      'address', c.address,
      'email', c.email,
      'tax_id', c.tax_id
    ),
    'business', jsonb_build_object(
      'business_name', p.business_name,
      'full_name', p.full_name,
      'business_address', p.business_address,
      'business_phone', p.business_phone,
      'email', p.email
    )
  )
  from public.invoices i
  join public.clients c on c.id = i.client_id
  join public.profiles p on p.id = i.user_id
  where i.public_token = p_token;
$$;

revoke all on function public.invoice_public(uuid) from public;
grant execute on function public.invoice_public(uuid) to anon, authenticated;
