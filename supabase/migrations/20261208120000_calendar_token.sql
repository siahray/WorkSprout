-- Phase 6: per-user calendar subscribe token.
--
-- /api/calendar/<token>.ics is an unauthenticated feed — the token is the
-- credential, so it is a random uuid, unique, nullable (disabled = null),
-- and regenerable from Settings. Calls remain the source of truth; the feed
-- is a read-only projection.
--
-- Applied to the linked project with:
--   supabase db push

alter table public.profiles
  add column if not exists calendar_token uuid;

create unique index if not exists profiles_calendar_token_key
  on public.profiles (calendar_token)
  where calendar_token is not null;
