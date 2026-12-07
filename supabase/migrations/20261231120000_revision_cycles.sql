-- Revision cycles: a revision is a round that can be opened, discussed with the
-- client in the portal, then closed. Existing logged rows become closed rounds.
-- ---------------------------------------------------------------------------

alter table public.project_revisions
  add column if not exists status text not null default 'closed',
  add column if not exists closed_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'project_revisions_status_check'
  ) then
    alter table public.project_revisions
      add constraint project_revisions_status_check check (status in ('open', 'closed'));
  end if;
end $$;

create index if not exists project_revisions_project_status_idx
  on public.project_revisions (project_id, status, created_at desc);

-- At most one open round per project.
create unique index if not exists project_revisions_one_open_idx
  on public.project_revisions (project_id)
  where status = 'open';

create table if not exists public.project_revision_comments (
  id uuid default gen_random_uuid() primary key,
  revision_id uuid references public.project_revisions(id) on delete cascade not null,
  project_id uuid references public.projects(id) on delete cascade not null,
  author_type text not null check (author_type in ('client', 'freelancer')),
  author_name text,
  body text not null,
  created_at timestamptz not null default now(),
  constraint project_revision_comments_body_length check (char_length(body) between 1 and 2000),
  constraint project_revision_comments_author_name_length check (author_name is null or char_length(author_name) <= 120)
);

create index if not exists project_revision_comments_revision_idx
  on public.project_revision_comments (revision_id, created_at);

alter table public.project_revision_comments enable row level security;

drop policy if exists "Users can manage revision comments of their projects" on public.project_revision_comments;
create policy "Users can manage revision comments of their projects"
  on public.project_revision_comments for all
  to authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = project_revision_comments.project_id
        and p.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = project_revision_comments.project_id
        and p.user_id = (select auth.uid())
    )
  );

-- Portal adds a comment to an OPEN revision round it owns (by portal code).
create or replace function public.client_portal_add_revision_comment(
  p_code text,
  p_project_id uuid,
  p_revision_id uuid,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client public.clients%rowtype;
  v_body text;
begin
  v_body := btrim(coalesce(p_body, ''));
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'Comment must be between 1 and 2000 characters.');
  end if;

  select * into v_client
  from public.clients c
  where c.portal_code = p_code and c.portal_enabled
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Portal code was not recognized.');
  end if;

  if not exists (
    select 1 from public.projects pr
    where pr.id = p_project_id and pr.client_id = v_client.id and pr.status != 'archived'
  ) then
    return jsonb_build_object('ok', false, 'error', 'Project not found.');
  end if;

  if not exists (
    select 1 from public.project_revisions r
    where r.id = p_revision_id and r.project_id = p_project_id and r.status = 'open'
  ) then
    return jsonb_build_object('ok', false, 'error', 'This revision round is not open.');
  end if;

  insert into public.project_revision_comments (revision_id, project_id, author_type, author_name, body)
  values (p_revision_id, p_project_id, 'client', v_client.name, v_body);

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.client_portal_add_revision_comment(text, uuid, uuid, text) from public;
grant execute on function public.client_portal_add_revision_comment(text, uuid, uuid, text) to anon, authenticated;

-- Extend portal payload with per-project revision rounds (and their comments).
-- Based on 20261224120000_portal_invoice_currency.sql.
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
