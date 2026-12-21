-- Soft-delete for clients and projects so users can undo deletes.
-- Rows with deleted_at set are hidden from normal queries and purged by the
-- purge-deleted job after 30 days (which also removes project storage).

alter table public.clients
  add column if not exists deleted_at timestamp with time zone;

alter table public.projects
  add column if not exists deleted_at timestamp with time zone;

create index if not exists clients_user_deleted_at_idx
  on public.clients (user_id, deleted_at);

create index if not exists projects_user_deleted_at_idx
  on public.projects (user_id, deleted_at);

-- Portal must never surface deleted clients/projects (shape matches 20270107120000).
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
            'id', pr.id,
            'name', pr.name,
            'status', pr.status::text,
            'description', pr.description,
            'links', (
              select coalesce(
                jsonb_agg(
                  jsonb_build_object(
                    'label', l.label,
                    'url', l.url,
                    'created_at', l.created_at
                  )
                  order by l.created_at
                ),
                '[]'::jsonb
              )
              from public.project_links l
              where l.project_id = pr.id and l.url ~* '^https?://'
            ),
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
            ),
            'revisions_included', pr.revisions_included,
            'revisions', (
              select coalesce(
                jsonb_agg(
                  jsonb_build_object(
                    'id', r.id,
                    'status', r.status,
                    'note', r.note,
                    'created_at', r.created_at,
                    'closed_at', r.closed_at,
                    'comments', (
                      select coalesce(
                        jsonb_agg(
                          jsonb_build_object(
                            'id', cm.id,
                            'author_type', cm.author_type,
                            'author_name', cm.author_name,
                            'body', cm.body,
                            'created_at', cm.created_at
                          )
                          order by cm.created_at
                        ),
                        '[]'::jsonb
                      )
                      from public.project_revision_comments cm
                      where cm.revision_id = r.id
                    )
                  )
                  order by r.created_at desc
                ),
                '[]'::jsonb
              )
              from public.project_revisions r
              where r.project_id = pr.id
            )
          )
          order by pr.created_at desc
        ),
        '[]'::jsonb
      )
      from public.projects pr
      where pr.client_id = c.id and pr.status != 'archived' and pr.deleted_at is null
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
            'currency', ib.currency,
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
  where c.portal_code = p_code and c.portal_enabled and c.deleted_at is null;
$$;

revoke all on function public.client_portal_lookup(text) from public;
grant execute on function public.client_portal_lookup(text) to anon, authenticated;
