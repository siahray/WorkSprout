-- ai_usage_daily shipped with a SELECT-only policy, so every metered AI call
-- (triage, stand-up summaries, note summaries) failed its usage upsert with
-- 42501 — the features worked but the daily token cap was never enforced.
-- Owners need to write their own rows; service-role jobs bypass RLS anyway.

drop policy if exists "Users can manage their own AI usage" on public.ai_usage_daily;
create policy "Users can manage their own AI usage"
  on public.ai_usage_daily for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
