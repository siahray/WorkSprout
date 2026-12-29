-- Shared rate limiting for anonymous surfaces (portal actions, join links,
-- invoice pay claims, CSP reports). The in-memory limiters in lib/ throttle
-- per serverless instance; this table + function give one counter across
-- every instance. Fixed window aligned to epoch multiples of the window.

create table if not exists public.rate_limit_buckets (
  key text primary key,
  window_start timestamptz not null,
  count integer not null
);

alter table public.rate_limit_buckets enable row level security;
-- No policies: the table is reachable only through rate_limit_allow below.

create or replace function public.rate_limit_allow(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws timestamptz := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds
  );
  v_count integer;
begin
  insert into public.rate_limit_buckets as b (key, window_start, count)
  values (p_key, v_ws, 1)
  on conflict (key) do update set
    window_start = excluded.window_start,
    count = case when b.window_start = excluded.window_start then b.count + 1 else 1 end
  returning count into v_count;

  -- Opportunistic sweep so one row per client key can't grow forever.
  if random() < 0.02 then
    delete from public.rate_limit_buckets
    where window_start < v_ws - interval '2 days';
  end if;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.rate_limit_allow(text, integer, integer) from public;
grant execute on function public.rate_limit_allow(text, integer, integer) to anon, authenticated;
