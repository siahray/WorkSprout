import 'server-only'
import { paddleApiBase } from '@/lib/paddle-config'

// Server-side Paddle API calls. The browser never sees PADDLE_API_KEY —
// checkout is opened client-side with a transaction id created here.

async function paddleFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const apiKey = process.env.PADDLE_API_KEY?.trim()
  if (!apiKey) throw new Error('PADDLE_API_KEY is not configured.')

  const response = await fetch(`${paddleApiBase()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })

  const body = (await response.json().catch(() => null)) as
    | { error?: { detail?: string }; data?: T }
    | T
    | null

  if (!response.ok) {
    const detail =
      body && typeof body === 'object' && 'error' in body
        ? (body as { error?: { detail?: string } }).error?.detail
        : null
    throw new Error(`Paddle API ${response.status}: ${detail ?? response.statusText}`)
  }

  // Paddle wraps entities in { data: ... }.
  if (body && typeof body === 'object' && 'data' in (body as object)) {
    return (body as { data: T }).data
  }
  return body as T
}

// Creates a transaction for a single recurring price item. The returned
// transaction id is passed to Paddle.Checkout.open() client-side.
// custom_data.user_id propagates transaction → subscription → webhook, which
// is how the webhook links the subscription back to our user.
export async function createCheckoutTransaction(input: {
  priceId: string
  userId: string
}): Promise<{ id: string }> {
  return paddleFetch<{ id: string }>('/transactions', {
    method: 'POST',
    body: JSON.stringify({
      items: [{ price_id: input.priceId, quantity: 1 }],
      custom_data: { user_id: input.userId },
      collection_mode: 'automatic',
    }),
  })
}

type PortalSession = {
  urls: {
    general: { overview: string }
    subscriptions?: Array<{ id: string }>
  }
}

// Authenticated Paddle-hosted portal link so customers can update payment
// methods, download invoices, and change/cancel their plan without custom UI.
export async function createPortalSessionUrl(input: {
  customerId: string
  subscriptionIds?: string[]
}): Promise<string> {
  const session = await paddleFetch<PortalSession>(
    `/customers/${encodeURIComponent(input.customerId)}/portal-sessions`,
    {
      method: 'POST',
      body: JSON.stringify({
        subscription_ids: input.subscriptionIds?.slice(0, 25) ?? [],
      }),
    },
  )
  return session.urls.general.overview
}
