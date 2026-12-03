// One code path for every model call: an OpenAI-compatible
// /chat/completions endpoint. Vercel AI Gateway is the default base URL;
// point AI_BASE_URL at a local vLLM or Ollama (/v1) to self-host instead —
// same request shape, no code change. No SDK, same convention as lib/email.ts.

import { logError } from '@/lib/log'

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

export type ChatJsonResult =
  | { ok: true; data: unknown; inputTokens: number; outputTokens: number }
  | { ok: false; error: string }

const DEFAULT_BASE_URL = 'https://ai-gateway.vercel.sh/v1'
const DEFAULT_MODEL = 'openai/gpt-4o-mini'
const REQUEST_TIMEOUT_MS = 45_000

export type AiConfig = { baseUrl: string; model: string; apiKey: string | null }

export function aiConfig(): AiConfig | null {
  const model = process.env.AI_MODEL?.trim() || DEFAULT_MODEL
  const baseUrl = (process.env.AI_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '')
  // AI Gateway accepts AI_GATEWAY_API_KEY or the Vercel OIDC token; local
  // servers (Ollama, vLLM) usually need nothing.
  const apiKey =
    process.env.AI_API_KEY?.trim() ||
    process.env.AI_GATEWAY_API_KEY?.trim() ||
    process.env.VERCEL_OIDC_TOKEN?.trim() ||
    null
  return { baseUrl, model, apiKey }
}

export function aiConfigured(): boolean {
  return aiConfig() !== null
}

// Asks the model for a single JSON object. `jsonHint` is appended to the
// system prompt so providers without strict JSON mode still comply.
export async function chatJson(
  messages: ChatMessage[],
  options: { maxTokens?: number; temperature?: number } = {},
): Promise<ChatJsonResult> {
  const config = aiConfig()
  if (!config) return { ok: false, error: 'AI is not configured.' }

  try {
    const res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens ?? 2000,
        response_format: { type: 'json_object' },
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })

    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      logError('ai chat completion failed', { status: res.status, detail: detail.slice(0, 500) })
      return { ok: false, error: `The model request failed (${res.status}).` }
    }

    const payload = (await res.json()) as {
      choices?: { message?: { content?: string } }[]
      usage?: { prompt_tokens?: number; completion_tokens?: number; input_tokens?: number; output_tokens?: number }
    }
    const content = payload.choices?.[0]?.message?.content
    if (!content) return { ok: false, error: 'The model returned an empty response.' }

    const usage = payload.usage
    return {
      ok: true,
      data: parseJsonContent(content),
      inputTokens: usage?.prompt_tokens ?? usage?.input_tokens ?? 0,
      outputTokens: usage?.completion_tokens ?? usage?.output_tokens ?? 0,
    }
  } catch (error) {
    logError('ai chat completion error', { error })
    return { ok: false, error: 'Could not reach the model — please try again.' }
  }
}

// Models sometimes wrap JSON in prose or fences despite instructions.
function parseJsonContent(content: string): unknown {
  const trimmed = content.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/)
  const candidate = fenced ? fenced[1].trim() : trimmed
  try {
    return JSON.parse(candidate)
  } catch {
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}
