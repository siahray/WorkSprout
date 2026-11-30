'use client'

import { useActionState } from 'react'
import { lookupPortalCode } from './actions'
import { PortalView } from './portal-view'
import { LogoMark } from '@/components/logo-mark'
import { alertError, btnMango, focus, input, label } from '@/lib/ui'
import { display } from '@/lib/fonts'

export function PortalForm() {
  const [state, action, pending] = useActionState(lookupPortalCode, {})

  if (state.data) {
    return <PortalView snapshot={state.data} onReset={() => window.location.reload()} />
  }

  return (
    <div className="flex min-h-[80vh] items-center justify-center">
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-6 text-center">
          <LogoMark size={40} className="mx-auto" />
          <h1 className={`${display.className} mt-3 text-2xl font-extrabold tracking-tight`}>
            Client Portal
          </h1>
          <p className="mt-1 text-sm text-ink-2">Enter the code your business gave you.</p>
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
            {pending ? 'Checking…' : 'View Project Details'}
          </button>
        </form>
      </div>
    </div>
  )
}
