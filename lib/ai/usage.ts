// Per-user daily AI spend accounting, shared by every model call site
// (inbox triage, stand-up summaries, ...). Tokens are metered into
// ai_usage_daily so a runaway feature hits a cap instead of a surprise bill.

import type { SupabaseClient } from '@supabase/supabase-js'
import { manilaToday } from '@/lib/format'
import { logError } from '@/lib/log'

const DEFAULT_DAILY_TOKEN_CAP = 100_000

export function dailyTokenCap(): number {
  const raw = Number(process.env.AI_DAILY_TOKEN_CAP)
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_DAILY_TOKEN_CAP
}

export async function usageToday(supabase: SupabaseClient, userId: string) {
  const { data } = await supabase
    .from('ai_usage_daily')
    .select('input_tokens, output_tokens')
    .eq('user_id', userId)
    .eq('day', manilaToday())
    .maybeSingle()
  return {
    input: (data?.input_tokens as number | undefined) ?? 0,
    output: (data?.output_tokens as number | undefined) ?? 0,
  }
}

// Read-modify-write: upsert cannot express "add to existing".
export async function addUsage(
  supabase: SupabaseClient,
  userId: string,
  inputTokens: number,
  outputTokens: number,
) {
  const today = manilaToday()
  const current = await usageToday(supabase, userId)
  const { data: dayRow } = await supabase
    .from('ai_usage_daily')
    .select('calls')
    .eq('user_id', userId)
    .eq('day', today)
    .maybeSingle()
  const { error } = await supabase.from('ai_usage_daily').upsert(
    {
      user_id: userId,
      day: today,
      calls: ((dayRow?.calls as number | undefined) ?? 0) + 1,
      input_tokens: current.input + inputTokens,
      output_tokens: current.output + outputTokens,
    },
    { onConflict: 'user_id,day' },
  )
  if (error) logError('ai usage upsert failed', { error })
}
