-- Critical-invariant tests for the money path: RLS isolation, payment/claim
-- constraints, confirm_payment_claim atomicity, and event triggers.
--
-- Run with:  supabase start && supabase test db
-- (requires Docker; CI does not run these — run before releases that touch
-- payments, claims, RLS policies, or event triggers.)
--
-- Fixture notes: auth.users inserts fire handle_new_user, which creates the
-- matching public.profiles row. RLS is exercised by switching to the
-- `authenticated` role with request.jwt.claims set — the same context
-- PostgREST produces for a logged-in user.

begin;

select plan(14);

-- ---------------------------------------------------------------------------
-- Fixtures: two tenants, one client + invoice each for tenant A.
-- ---------------------------------------------------------------------------

create temp table t_ids (k text primary key, v uuid);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password,
                        email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-000000000001',
   'authenticated', 'authenticated', 'tenant-a@test.dev', crypt('pw', gen_salt('bf')),
   now(), now(), now(), '{}', '{}'),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-000000000002',
   'authenticated', 'authenticated', 'tenant-b@test.dev', crypt('pw', gen_salt('bf')),
   now(), now(), now(), '{}', '{}');

insert into t_ids values
  ('user_a', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('user_b', 'aaaaaaaa-0000-4000-8000-000000000002');

insert into public.clients (user_id, name) values
  ((select v from t_ids where k = 'user_a'), 'Client A');

insert into t_ids
select 'client_a', id from public.clients where name = 'Client A';

insert into public.invoices (user_id, client_id, number, status, total, subtotal)
values ((select v from t_ids where k = 'user_a'),
        (select v from t_ids where k = 'client_a'),
        'INV-TEST-1', 'sent', 1000, 1000);

insert into t_ids
select 'invoice_a', id from public.invoices where number = 'INV-TEST-1';

-- Sanity: profiles were auto-created for both users.
select is(
  (select count(*)::int from public.profiles where id in (select v from t_ids where k like 'user_%')),
  2,
  'handle_new_user creates a profile per auth user'
);

-- ---------------------------------------------------------------------------
-- RLS isolation
-- ---------------------------------------------------------------------------

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000002","role":"authenticated","aud":"authenticated"}';

select is(
  (select count(*)::int from public.invoices where id = (select v from t_ids where k = 'invoice_a')),
  0,
  'tenant B cannot read tenant A invoices'
);

select throws_ok(
  format(
    'insert into public.invoices (user_id, client_id, number, status, total, subtotal) values (%L, %L, %L, %L, 1, 1)',
    (select v from t_ids where k = 'user_a'),
    (select v from t_ids where k = 'client_a'),
    'INV-HIJACK', 'draft'
  ),
  '42501',
  null,
  'tenant B cannot insert an invoice owned by tenant A'
);

select throws_ok(
  format(
    'insert into public.payments (user_id, invoice_id, amount) values (%L, %L, 10)',
    (select v from t_ids where k = 'user_b'),
    (select v from t_ids where k = 'invoice_a')
  ),
  '42501',
  null,
  'tenant B cannot record a payment on tenant A''s invoice'
);

reset role;

-- ---------------------------------------------------------------------------
-- Constraints (superuser context — constraints apply regardless of role)
-- ---------------------------------------------------------------------------

select throws_ok(
  format(
    'insert into public.payments (user_id, invoice_id, amount) values (%L, %L, 0)',
    (select v from t_ids where k = 'user_a'),
    (select v from t_ids where k = 'invoice_a')
  ),
  '23514',
  null,
  'payments.amount must be > 0'
);

-- One pending/rejected-excluded claim per (invoice, reference): two pending
-- claims with the same reference must violate the unique index.
insert into public.payment_claims
  (user_id, invoice_id, client_id, sender_account_name, sender_account_number,
   reference_number, amount, screenshot_path, status)
values
  ((select v from t_ids where k = 'user_a'), (select v from t_ids where k = 'invoice_a'),
   (select v from t_ids where k = 'client_a'), 'Sender', '123', 'REF-1', 100, 'x/y.png', 'pending');

select throws_ok(
  format(
    'insert into public.payment_claims (user_id, invoice_id, client_id, sender_account_name, sender_account_number, reference_number, amount, screenshot_path, status) values (%L, %L, %L, %L, %L, %L, 100, %L, %L)',
    (select v from t_ids where k = 'user_a'), (select v from t_ids where k = 'invoice_a'),
    (select v from t_ids where k = 'client_a'), 'Sender', '123', 'REF-1', 'x/y.png', 'pending'
  ),
  '23505',
  null,
  'duplicate pending claim for the same invoice+reference is rejected'
);

-- ---------------------------------------------------------------------------
-- confirm_payment_claim: atomic claim → payment
-- ---------------------------------------------------------------------------

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated","aud":"authenticated"}';

select lives_ok(
  format(
    'select public.confirm_payment_claim(%L)',
    (select id from public.payment_claims where reference_number = 'REF-1')
  ),
  'owner can confirm a pending claim'
);

reset role;

select is(
  (select pc.status from public.payment_claims pc where pc.reference_number = 'REF-1'),
  'confirmed',
  'claim is marked confirmed'
);

select is(
  (select count(*)::int from public.payments p
    join public.payment_claims pc on pc.payment_id = p.id
    where pc.reference_number = 'REF-1' and p.amount = 100),
  1,
  'exactly one payment of 100 exists, linked to the claim'
);

select is(
  (select balance from public.invoice_balances where id = (select v from t_ids where k = 'invoice_a')),
  900::numeric,
  'invoice balance drops by the settled amount'
);

-- Second confirm must fail — the claim is no longer pending.
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated","aud":"authenticated"}';

select throws_ok(
  format(
    'select public.confirm_payment_claim(%L)',
    (select id from public.payment_claims where reference_number = 'REF-1')
  ),
  'P0001',
  null,
  'confirming the same claim twice is rejected'
);

reset role;

-- ---------------------------------------------------------------------------
-- Event triggers: payment + claim lifecycle emit feed events
-- ---------------------------------------------------------------------------

select is(
  (select count(*)::int from public.events
    where type = 'payment.recorded'
      and user_id = (select v from t_ids where k = 'user_a')),
  1,
  'payment insert emits payment.recorded'
);

select is(
  (select count(*)::int from public.events
    where type = 'payment.claimed'
      and user_id = (select v from t_ids where k = 'user_a')),
  1,
  'claim insert emits payment.claimed'
);

select is(
  (select count(*)::int from public.events
    where type = 'payment.claim_reviewed'
      and user_id = (select v from t_ids where k = 'user_a')),
  1,
  'claim confirm emits payment.claim_reviewed'
);

select * from finish();
rollback;
