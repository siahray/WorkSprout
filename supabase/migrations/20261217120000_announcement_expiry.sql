-- Announcement expiry + manual archive. An announcement is live while
-- archived_at is null and ends_at is unset or in the future; anything else
-- moves to the archive on the announcements page and disappears from portals.
-- ---------------------------------------------------------------------------

alter table public.announcements
  add column if not exists ends_at timestamptz,
  add column if not exists archived_at timestamptz;

-- Replaces client_portal_lookup from 20261216120000_announcements.sql:
-- identical payload; announcements are now filtered to live ones only.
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
                          jsonb_build_object('title', t.title, 'status', t.status::text, 'due_date', t.due_date)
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
                  jsonb_build_object('title', t.title, 'status', t.status::text, 'due_date', t.due_date)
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
    'calls', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'title', cl.title,
            'scheduled_at', cl.scheduled_at,
            'duration_minutes', cl.duration_minutes,
            'location', cl.location
          )
          order by cl.scheduled_at
        ),
        '[]'::jsonb
      )
      from public.calls cl
      where cl.client_id = c.id and cl.status = 'scheduled' and cl.scheduled_at > now()
    ),
    'announcements', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'title', a.title,
            'body', a.body,
            'created_at', a.created_at,
            'ends_at', a.ends_at
          )
          order by a.created_at desc
        ),
        '[]'::jsonb
      )
      from (
        select a.title, a.body, a.created_at, a.ends_at
        from public.announcements a
        where c.id = any(a.client_ids)
          and a.archived_at is null
          and (a.ends_at is null or a.ends_at > now())
        order by a.created_at desc
        limit 20
      ) a
    )
  )
  from public.clients c
  join public.profiles p on p.id = c.user_id
  where c.portal_code = p_code and c.portal_enabled;
$$;

revoke all on function public.client_portal_lookup(text) from public;
grant execute on function public.client_portal_lookup(text) to anon, authenticated;
