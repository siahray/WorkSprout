'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import {
  createBillingPortalLinkAction,
  createCheckoutTransactionAction,
} from './actions'
import { btnGhost, btnPrimary } from '@/lib/ui'
import type { FormState } from '@/lib/validation'

// Paddle.js overlay checkout. The server action mints a transaction id; this
// component loads Paddle.js once, initializes it with the client token, and
// opens the overlay. Plan activation itself arrives via the Paddle webhook —
// checkout.completed only means payment succeeded.

declare global {
  interface Window {
    Paddle?: {
      Initialize: (options: Record<string, unknown>) => void
      Checkout: {
        open: (options: Record<string, unknown>) => void
      }
    }
  }
}

const PADDLE_JS_SRC = 'https://cdn.paddle.com/paddle/v2/paddle.js'

let paddleScriptPromise: Promise<void> | null = null
let paddleInitializedKey: string | null = null

function loadPaddleScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'))
  if (window.Paddle) return Promise.resolve()
  paddleScriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = PADDLE_JS_SRC
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Failed to load Paddle.js'))
    document.head.appendChild(script)
  })
  return paddleScriptPromise
}

// Paddle.Initialize may only run once per page — subsequent checkouts reuse
// it. completion redirects via settings.successUrl on Checkout.open.
function ensurePaddleInitialized(clientToken: string, environment: string) {
  const key = `${clientToken}:${environment}`
  if (paddleInitializedKey === key) return
  window.Paddle?.Initialize({ token: clientToken, environment })
  paddleInitializedKey = key
}

type Props = {
  plan: string
  clientToken: string
  paddleEnvironment: 'sandbox' | 'production'
  disabled?: boolean
}

export function CheckoutButton({ plan, clientToken, paddleEnvironment, disabled }: Props) {
  const [pending, startTransition] = useTransition()
  const [state, setState] = useState<FormState & { transactionId?: string }>({})
  const openedFor = useRef<string | null>(null)

  // Opens the overlay once the server action returns a transaction id.
  useEffect(() => {
    if (!state.transactionId || openedFor.current === state.transactionId) return
    openedFor.current = state.transactionId

    const successUrl = `${window.location.origin}/settings/billing?checkout=success`
    void (async () => {
      try {
        await loadPaddleScript()
        ensurePaddleInitialized(clientToken, paddleEnvironment)
        window.Paddle?.Checkout.open({
          transactionId: state.transactionId,
          settings: { successUrl },
        })
      } catch {
        setState({ error: 'Could not open checkout — please try again.' })
      }
    })()
  }, [state.transactionId, clientToken, paddleEnvironment])

  function onSubmit(formData: FormData) {
    startTransition(async () => {
      const result = await createCheckoutTransactionAction({}, formData)
      setState(result)
    })
  }

  return (
    <div>
      <form action={onSubmit}>
        <input type="hidden" name="plan" value={plan} />
        <button type="submit" disabled={pending || disabled} className={btnPrimary}>
          {pending ? 'Preparing checkout…' : 'Choose plan'}
        </button>
      </form>
      {state.error && <p className="mt-2 text-meta text-red-600">{state.error}</p>}
    </div>
  )
}

export function ManageBillingButton() {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  return (
    <div>
      <button
        type="button"
        disabled={pending}
        className={btnGhost}
        onClick={() =>
          startTransition(async () => {
            const result = await createBillingPortalLinkAction()
            if (result?.error) setError(result.error)
          })
        }
      >
        {pending ? 'Opening…' : 'Manage billing'}
      </button>
      {error && <p className="mt-2 text-meta text-red-600">{error}</p>}
    </div>
  )
}
