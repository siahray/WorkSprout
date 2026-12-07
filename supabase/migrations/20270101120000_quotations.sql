-- Quotations: pre-invoice proposals a freelancer sends to a client. A
-- quotation is a document, not a transaction — items live in a jsonb array
-- (same shape as invoice_items rows) so the whole quote travels as one row.
-- Clients reach it through an unguessable public_token, exactly like the
-- invoice share page; accept/decline/inquire go through security-definer
-- RPCs because anon has no table access.

create table if not exists public.quotations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  number text not null,
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'accepted', 'declined', 'converted')),
  issue_date date not null default current_date,
  valid_until date,
  currency text not null default 'PHP',
  items jsonb not null default '[]'::jsonb,
  taxes jsonb not null default '[]'::jsonb,
  subtotal numeric(12, 2) not null default 0,
  tax_amount numeric(12, 2) not null default 0,
  total numeric(12, 2) not null default 0,
  notes text,
  terms text,
  public_token uuid not null default gen_random_uuid() unique,
  sent_at timestamptz,
  responded_at timestamptz,
  -- The client's "inquire more" message; the owner sees it on the detail page
  -- and gets a notification. Latest message wins — it's a conversation opener,
  -- not a thread.
  inquiry text,
  inquiry_at timestamptz,
  -- Set when the quote is turned into an invoice draft.
  invoice_id uuid references public.invoices(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, number)
);

create index if not exists quotations_user_id_idx on public.quotations (user_id);
create index if not exists quotations_client_id_idx on public.quotations (client_id);
create index if not exists quotations_project_id_idx on public.quotations (project_id);
create index if not exists quotations_status_idx on public.quotations (user_id, status);

drop trigger if exists quotations_set_updated_at on public.quotations;
create trigger quotations_set_updated_at
  before update on public.quotations
  for each row execute procedure public.set_updated_at();

alter table public.quotations enable row level security;

drop policy if exists quotations_owner on public.quotations;
create policy quotations_owner on public.quotations
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Public read: the share page fetches everything it needs in one call.
-- security definer because anon has no table grants; the token is the auth.
-- ---------------------------------------------------------------------------

create or replace function public.quotation_public(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'quotation', jsonb_build_object(
      'id', q.id,
      'number', q.number,
      'status', q.status,
      'issue_date', q.issue_date,
      'valid_until', q.valid_until,
      'currency', q.currency,
      'items', q.items,
      'taxes', q.taxes,
      'subtotal', q.subtotal,
      'tax_amount', q.tax_amount,
      'total', q.total,
      'notes', q.notes,
      'terms', q.terms,
      'sent_at', q.sent_at,
      'responded_at', q.responded_at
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
    ),
    'project_name', (select pr.name from public.projects pr where pr.id = q.project_id)
  )
  from public.quotations q
  join public.clients c on c.id = q.client_id
  join public.profiles p on p.id = q.user_id
  where q.public_token = p_token;
$$;

revoke all on function public.quotation_public(uuid) from public;
grant execute on function public.quotation_public(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Client response: accept, decline, or inquire. One call keeps the write
-- atomic — the status change, timestamp, and (for inquiries) the owner
-- notification either all happen or none do.
-- ---------------------------------------------------------------------------

create or replace function public.quotation_respond(
  p_token uuid,
  p_action text,
  p_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  q record;
  clean_message text;
begin
  if p_action not in ('accept', 'decline', 'inquire') then
    return jsonb_build_object('ok', false, 'error', 'Unknown action.');
  end if;

  select id, user_id, status, number into q
  from public.quotations
  where public_token = p_token;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Quotation not found.');
  end if;

  -- Once a quote is accepted, declined, or converted the client can't keep
  -- answering it; inquiries stay open on sent quotes only.
  if q.status in ('accepted', 'declined', 'converted') then
    return jsonb_build_object('ok', false, 'error', 'This quotation has already been answered.');
  end if;

  clean_message := nullif(btrim(left(coalesce(p_message, ''), 2000)), '');

  if p_action = 'inquire' then
    if clean_message is null then
      return jsonb_build_object('ok', false, 'error', 'Write your question first.');
    end if;
    if q.status <> 'sent' then
      return jsonb_build_object('ok', false, 'error', 'This quotation is not open for questions yet.');
    end if;
    update public.quotations
    set inquiry = clean_message, inquiry_at = now()
    where id = q.id;
    insert into public.notifications (user_id, kind, title, body, href)
    values (
      q.user_id,
      'quotation_inquiry',
      'Quotation inquiry',
      'A client asked about quotation ' || q.number || '.',
      '/quotations/' || q.id::text
    );
    return jsonb_build_object('ok', true);
  end if;

  if q.status <> 'sent' then
    return jsonb_build_object('ok', false, 'error', 'This quotation is not open for a response yet.');
  end if;

  update public.quotations
  set status = case p_action when 'accept' then 'accepted' else 'declined' end,
      responded_at = now()
  where id = q.id;

  insert into public.notifications (user_id, kind, title, body, href)
  values (
    q.user_id,
    'quotation_response',
    case p_action when 'accept' then 'Quotation accepted' else 'Quotation declined' end,
    'Quotation ' || q.number || ' was ' || case p_action when 'accept' then 'accepted' else 'declined' end || ' by the client.',
    '/quotations/' || q.id::text
  );

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.quotation_respond(uuid, text, text) from public;
grant execute on function public.quotation_respond(uuid, text, text) to anon, authenticated;
