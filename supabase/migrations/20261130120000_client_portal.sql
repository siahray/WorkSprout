-- Client portal: a short, typed code (not a clicked link) that shows one
-- client a read-only summary of their own projects, invoices and next call.
--
-- Unlike `invoices.public_token` / `calls.public_token`, this code is meant to
-- be read aloud or typed, so it is short and plaintext rather than a uuid —
-- the lookup function below is the only thing it grants, and it is rate-limited
-- by its own entropy (32^8 combinations), matching the security bar of the
-- existing public_token endpoints rather than adding new infrastructure.
--
-- Applied to the linked project with:
--   supabase db query -f supabase/migrations/20261130120000_client_portal.sql --linked

alter table public.clients
  add column if not exists portal_code text,
  add column if not exists portal_enabled boolean not null default false;

create unique index if not exists clients_portal_code_idx
  on public.clients (portal_code)
  where portal_code is not null;

-- ---------------------------------------------------------------------------
-- Public read by code (the client portal's single page)
-- ---------------------------------------------------------------------------

create or replace function public.client_portal_lookup(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'client', jsonb_build_object(
      'name', c.name,
      'company', c.company
    ),
    'business', jsonb_build_object(
      'business_name', p.business_name,
      'full_name', p.full_name,
      'email', p.email
    ),
    'projects', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'name', pr.name,
            'status', pr.status::text,
            'description', pr.description,
            'phases', (
              select coalesce(
                jsonb_agg(
                  jsonb_build_object(
                    'title', ph.title,
                    'tasks', (
                      select coalesce(
                        jsonb_agg(
                          jsonb_build_object('title', t.title, 'status', t.status::text)
                          order by t.position
                        ),
                        '[]'::jsonb
                      )
                      from public.tasks t
                      where t.project_id = pr.id and t.phase_id = ph.id
                    )
                  )
                  order by ph.position
                ),
                '[]'::jsonb
              )
              from public.phases ph
              where ph.project_id = pr.id
            ),
            'unphased_tasks', (
              select coalesce(
                jsonb_agg(
                  jsonb_build_object('title', t.title, 'status', t.status::text)
                  order by t.position
                ),
                '[]'::jsonb
              )
              from public.tasks t
              where t.project_id = pr.id and t.phase_id is null
            )
          )
          order by pr.created_at desc
        ),
        '[]'::jsonb
      )
      from public.projects pr
      where pr.client_id = c.id and pr.status != 'archived'
    ),
    'invoices', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'number', ib.number,
            'status', ib.status,
            'issue_date', ib.issue_date,
            'due_date', ib.due_date,
            'total', ib.total,
            'balance', ib.balance,
            'public_token', ib.public_token
          )
          order by ib.issue_date desc
        ),
        '[]'::jsonb
      )
      from public.invoice_balances ib
      where ib.client_id = c.id and ib.base_status != 'draft'
    ),
    'next_call', (
      select jsonb_build_object(
        'title', cl.title,
        'scheduled_at', cl.scheduled_at,
        'duration_minutes', cl.duration_minutes,
        'location', cl.location
      )
      from public.calls cl
      where cl.client_id = c.id and cl.status = 'scheduled' and cl.scheduled_at > now()
      order by cl.scheduled_at
      limit 1
    )
  )
  from public.clients c
  join public.profiles p on p.id = c.user_id
  where c.portal_code = p_code and c.portal_enabled;
$$;

revoke all on function public.client_portal_lookup(text) from public;
grant execute on function public.client_portal_lookup(text) to anon, authenticated;
