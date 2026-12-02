-- Phase 1: close the payment-claim loop.
--
-- The client side (submit proof) and the review buttons already shipped, but
-- confirmation was three independent statements with no lock: a double submit
-- could record the same claim twice, and a half-failure could leave a payment
-- with a still-pending claim. These functions make "review a claim" one atomic
-- transaction, and the indexes make a duplicate physically impossible.
--
-- Also: the client can now see the outcome, and a claim emits an event so
-- automation (and the invoices list) can find it without opening the invoice.

-- ---------------------------------------------------------------------------
-- 1. One payment per claim; one claim per reference per invoice.
--    Rejected claims are excluded: a client who made a typo must be able to
--    resubmit the corrected proof with the same reference number.
-- ---------------------------------------------------------------------------

create unique index if not exists payment_claims_payment_id_key
  on public.payment_claims (payment_id)
  where payment_id is not null;

create unique index if not exists payment_claims_invoice_reference_key
  on public.payment_claims (invoice_id, reference_number)
  where status <> 'rejected';

-- ---------------------------------------------------------------------------
-- 2. Atomic review
--
-- SECURITY DEFINER with an explicit `auth.uid()` check: RLS is bypassed inside,
-- so the owner check is what keeps one tenant out of another's claim. The row
-- lock (`for update`) serialises two review attempts; the second sees
-- status <> 'pending' and fails before it can insert a second payment.
-- ---------------------------------------------------------------------------

create or replace function public.confirm_payment_claim(p_claim_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_claim public.payment_claims%rowtype;
  v_invoice_status text;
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

  select i.status::text into v_invoice_status
  from public.invoices i
  where i.id = v_claim.invoice_id;

  if v_invoice_status is null then
    raise exception 'That invoice could not be found.' using errcode = 'P0002';
  end if;

  if v_invoice_status = 'void' then
    raise exception 'You cannot record a payment against a void invoice.' using errcode = 'P0003';
  end if;

  select pm.label into v_method
  from public.payment_methods pm
  where pm.id = v_claim.payment_method_id;

  insert into public.payments (user_id, invoice_id, amount, paid_at, method, note)
  values (
    v_user,
    v_claim.invoice_id,
    v_claim.amount,
    current_date,
    v_method,
    'Ref: ' || v_claim.reference_number
  )
  returning id into v_payment_id;

  update public.payment_claims
  set status = 'confirmed', reviewed_at = now(), payment_id = v_payment_id
  where id = p_claim_id;

  return jsonb_build_object('payment_id', v_payment_id, 'invoice_id', v_claim.invoice_id);
end;
$$;

create or replace function public.reject_payment_claim(p_claim_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_claim public.payment_claims%rowtype;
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

  update public.payment_claims
  set status = 'rejected', reviewed_at = now()
  where id = p_claim_id;

  return v_claim.invoice_id;
end;
$$;

revoke all on function public.confirm_payment_claim(uuid) from public, anon;
revoke all on function public.reject_payment_claim(uuid) from public, anon;
grant execute on function public.confirm_payment_claim(uuid) to authenticated;
grant execute on function public.reject_payment_claim(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Events: payment.claimed on submit, payment.claim_reviewed on review.
--    A dedicated trigger function keeps the big `record_event` untouched.
-- ---------------------------------------------------------------------------

create or replace function public.record_payment_claim_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    insert into public.events (user_id, type, payload)
    values (
      new.user_id,
      case
        when tg_op = 'INSERT' then 'payment.claimed'
        when tg_op = 'UPDATE' and new.status is distinct from old.status then 'payment.claim_reviewed'
        else 'payment.claim_updated'
      end,
      (to_jsonb(new) - 'screenshot_path') || jsonb_build_object(
        'invoice_number', (select i.number from public.invoices i where i.id = new.invoice_id)
      )
    );
  exception when others then
    raise warning 'record_payment_claim_event failed: %', sqlerrm;
  end;

  return null;
end;
$$;

drop trigger if exists record_event_payment_claims on public.payment_claims;
create trigger record_event_payment_claims
  after insert or update on public.payment_claims
  for each row execute function public.record_payment_claim_event();

-- ---------------------------------------------------------------------------
-- 4. Client-visible outcome: the public invoice now returns its latest claim.
--    Replaces the function verbatim, adding only the `claim` key.
-- ---------------------------------------------------------------------------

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
