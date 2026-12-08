-- Per-user notification preferences. jsonb map of group id → boolean; an
-- absent key means enabled, so existing rows need no backfill. Read-side
-- filtering keeps muted notifications stored — re-enabling a group shows
-- its history again.

alter table public.profiles
  add column if not exists notification_prefs jsonb not null default '{}'::jsonb;
