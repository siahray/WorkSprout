-- Rich-text notes: `body` stays the plain-text version used by previews and
-- search, while `body_html` holds the editor's sanitized formatting.
-- ---------------------------------------------------------------------------

alter table if exists public.notes
  add column if not exists body_html text;

alter table if exists public.notes
  drop constraint if exists notes_body_html_length;

alter table if exists public.notes
  add constraint notes_body_html_length
  check (body_html is null or char_length(body_html) <= 20000);
