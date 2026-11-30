'use client'

import { useActionState } from 'react'
import { lookupPortalCode } from './actions'
import { PortalView } from './portal-view'
import { alertError, btnMango, focus, input, label } from '@/lib/ui'
import { display } from '@/lib/fonts'

export function PortalForm() {
  const [state, action, pending] = useActionState(lookupPortalCode, {})

  if (state.data) {
    return <PortalView snapshot={state.data} onReset={() => window.location.reload()} />
  }

  return (
    <div className="mx-auto max-w-sm">
      <div className="mb-6 text-center">
        <span className="h-2.5 w-2.5 rounded-full bg-sprout" aria-hidden="true" />
        <h1 className={`${display.className} mt-3 text-2xl font-extrabold tracking-tight`}>
          Client portal
        </h1>
        <p className="mt-1 text-sm text-ink-2">Enter the code your freelancer gave you.</p>
      </div>

      <form action={action} aria-busy={pending} className="space-y-4">
        <div>
          <label htmlFor="code" className={label}>
            Code
          </label>
          <input
            id="code"
            name="code"
            type="text"
            required
            autoFocus
            autoComplete="off"
            placeholder="XXXX-XXXX"
            disabled={pending}
            className={`mt-1.5 text-center font-mono uppercase tracking-widest ${input}`}
          />
        </div>

        {state.error && (
          <p role="alert" className={alertError}>
            {state.error}
          </p>
        )}

        <button type="submit" disabled={pending} className={`w-full ${btnMango} ${focus}`}>
          {pending ? 'Checking…' : 'View my details'}
        </button>
      </form>
    </div>
  )
}
