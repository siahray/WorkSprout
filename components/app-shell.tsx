import Link from 'next/link'
import type { ReactNode } from 'react'
import { Logo } from '@/components/logo'
import { MobileNav } from '@/components/mobile-nav'
import { NavFooter } from '@/components/nav-footer'
import { NavLinks } from '@/components/nav-links'
import { PageTransition } from '@/components/page-transition'
import { ActiveTimer, type ActiveTimerInfo } from '@/components/active-timer'
import { TimerSync } from '@/components/timer-sync'
import { logout } from '@/app/(app)/actions'
import { focus, railSurface } from '@/lib/ui'

export function AppShell({
  email,
  name,
  active,
  unreadNotifications,
  children,
}: {
  email: string
  name: string
  active: ActiveTimerInfo | null
  unreadNotifications: number
  children: ReactNode
}) {
  return (
    <div className="min-h-screen bg-canvas text-ink lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible">
      <TimerSync running={active != null} />
      <div className="lg:grid lg:h-full lg:grid-cols-[260px_1fr] print:block print:h-auto">
        {/* The rail carries no section label: there is one group of links, so a
            label above it would be decoration. */}
        <aside
          className="hidden flex-col overflow-hidden bg-ink lg:flex lg:h-full print:hidden"
          style={railSurface}
        >
          <div className="px-5 pb-5 pt-6">
            <Link
              href="/dashboard"
              className={`inline-flex rounded-control text-white ${focus}`}
              aria-label="WorkSprout dashboard"
            >
              <Logo size={32} />
            </Link>
          </div>
          <nav className="flex-1 overflow-hidden px-3">
            <NavLinks />
          </nav>
          <div className="border-t border-white/10 p-4">
            <NavFooter email={email} name={name} />
          </div>
        </aside>

        <div
          data-app-scroll
          className="flex min-h-screen flex-col lg:h-full lg:min-h-0 lg:overflow-y-auto print:h-auto print:min-h-0 print:overflow-visible"
        >
          <header className="sticky top-0 z-20 border-b border-line bg-canvas/80 backdrop-blur-md print:hidden">
            <div className="flex items-center gap-3 px-5 py-3 sm:px-8 lg:px-12">
              <Link href="/dashboard" className={`lg:hidden ${focus}`} aria-label="WorkSprout dashboard">
                <Logo size={28} />
              </Link>
              <div className="ml-auto flex items-center gap-3">
                <Link
                  href="/notifications"
                  aria-label={
                    unreadNotifications > 0
                      ? `Notifications — ${unreadNotifications} unread`
                      : 'Notifications'
                  }
                  className={`relative inline-flex items-center justify-center rounded-control p-2 text-ink-2 transition-colors hover:bg-ink/5 hover:text-ink ${focus}`}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" />
                    <path d="M13.7 20a2 2 0 0 1-3.4 0" />
                  </svg>
                  {unreadNotifications > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-mango px-1 text-[10px] font-bold leading-none text-ink"
                    >
                      {unreadNotifications > 9 ? '9+' : unreadNotifications}
                    </span>
                  )}
                </Link>
                <ActiveTimer active={active} />
                <form action={logout} className="hidden sm:block">
                  <button
                    className={`rounded-control px-3 py-2 text-small font-medium text-ink-2 transition-colors hover:bg-ink/5 hover:text-ink ${focus}`}
                  >
                    Sign out
                  </button>
                </form>
                <MobileNav email={email} name={name} />
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1400px] flex-1 px-5 py-9 sm:px-8 lg:px-12 lg:py-10 print:max-w-none print:p-0">
            <PageTransition>{children}</PageTransition>
          </main>
        </div>
      </div>
    </div>
  )
}
