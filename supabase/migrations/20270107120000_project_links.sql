-- Project links: URLs a freelancer attaches to a project (live preview,
-- staging site, source repo, design file). Shown to the client in the portal
-- alongside the project — read-only, opened in a new tab.
--
-- The url check constraint keeps every stored link http(s)-only so the portal
-- can render it as a plain anchor without a javascript:/data: XSS vector.
-- Applied with: supabase db query -f supabase/migrations/20270107120000_project_links.sql --linked

create table if not exists public.project_links (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  project_id uuid references public.projects(id) on delete cascade not null,
  label text not null default '',
  url text not null,
  created_at timestamptz not null default now(),
  constraint project_links_url_check check (url ~* '^https?://')
);

create index if not exists project_links_project_id_idx on public.project_links (project_id);
create index if not exists project_links_user_id_idx on public.project_links (user_id);

alter table public.project_links enable row level security;

drop policy if exists "Users can manage their own project links" on public.project_links;
create policy "Users can manage their own project links"
  on public.project_links for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.user_id = (select auth.uid())
    )
  );

-- Portal payload gains a `links` array per project. Same shape as
-- 20261231120000_revision_cycles.sql plus the links subquery; keep the two in
-- sync if either changes.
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
  where c.portal_code = p_code and c.portal_enabled;
$$;

revoke all on function public.client_portal_lookup(text) from public;
grant execute on function public.client_portal_lookup(text) to anon, authenticated;
