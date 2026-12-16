'use client'

import { useActionState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { forgetPortalCode, lookupPortalCode, rememberPortalCode } from './actions'
import { PortalView } from './portal-view'
import { AuthShell } from '@/components/auth-shell'
import { Logo } from '@/components/logo'
import { display } from '@/lib/fonts'
import { alertError, btnMango, focus, input, label } from '@/lib/ui'
import type { PortalSnapshot } from '@/lib/client-portal'

// Staggered entrance: each block rises in slightly after the previous one —
// same choreography as the other AuthShell forms (login, signup, reset).
const delay = (n: number) => ({ animationDelay: `${150 + n * 90}ms` })

const FEATURES = [
  { title: 'Project Progress', body: 'See each phase move from started to done.' },
  { title: 'Invoices & Balance', body: 'What is owed, what is paid, and what is next.' },
  { title: 'Upcoming Calls', body: 'The next time you are talking, right up front.' },
]

export function PortalForm({
  initialSnapshot,
  rememberCode,
  initialError,
  initialCode,
}: {
  initialSnapshot?: PortalSnapshot | null
  rememberCode?: string
  initialError?: string
  initialCode?: string
}) {
  const [state, action, pending] = useActionState(
    lookupPortalCode,
    initialSnapshot ? { data: initialSnapshot } : initialError ? { error: initialError } : {},
  )
  const remembered = useRef(false)

  // ?code= deep link already produced initialSnapshot server-side — just
  // persist the verified code so a reload reopens the same portal.
  useEffect(() => {
    if (!rememberCode || remembered.current) return
    remembered.current = true
    void rememberPortalCode(rememberCode)
  }, [rememberCode])

  async function resetPortal() {
    await forgetPortalCode()
    // Full reload, not a router push: it clears the cached action result so the
    // code form mounts again.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign('/portal')
  }

  if (state.data) {
    return (
      <main className="mx-auto w-full min-h-screen max-w-6xl px-4 py-10 sm:py-16">
        <PortalView snapshot={state.data} onReset={resetPortal} />
      </main>
    )
  }

  return (
    <AuthShell heading="See your project progress." text="No account to make — just the code you were given.">
      <div className="mx-auto w-full max-w-md px-6">
        <div className="ws-rise mb-8" style={delay(0)}>
          <Link href="/" className={`inline-block rounded-control ${focus}`}>
            <Logo />
          </Link>
        </div>

        <form
          action={action}
          aria-busy={pending}
          className="rounded-panel border border-line bg-panel p-8 shadow-overlay"
        >
          <div className="ws-rise" style={delay(1)}>
            <h1 className={`${display.className} text-3xl font-extrabold tracking-tight`}>Client Portal</h1>
            <p className="mt-1.5 text-ink-2">Enter the code your business gave you.</p>
          </div>

          <div className="ws-rise mt-7" style={delay(2)}>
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
              defaultValue={initialCode}
              disabled={pending}
              className={`mt-1.5 text-center font-mono uppercase tracking-widest ${input}`}
            />
          </div>

          {state.error && (
            <p role="alert" className={`ws-shake mt-4 ${alertError}`}>
              {state.error}
            </p>
          )}

          <div className="ws-rise" style={delay(3)}>
            <button type="submit" disabled={pending} className={`mt-6 w-full ${btnMango}`}>
              {pending ? 'Checking…' : 'View Project Details'}
            </button>
          </div>
        </form>

        <dl className="ws-rise mt-8 space-y-5" style={delay(4)}>
          {FEATURES.map((f) => (
            <div key={f.title} className="flex gap-3">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sprout" aria-hidden="true" />
              <div>
                <dt className="text-sm font-semibold text-ink">{f.title}</dt>
                <dd className="text-sm text-ink-2">{f.body}</dd>
              </div>
            </div>
          ))}
        </dl>
      </div>
    </AuthShell>
  )
}
