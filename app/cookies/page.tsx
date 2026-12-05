import type { Metadata } from 'next'
import Link from 'next/link'
import { Logo } from '@/components/logo'
import { display } from '@/lib/fonts'
import { focus } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Cookie Policy · WorkSprout',
  description: 'The cookies WorkSprout uses and why.',
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className={`${display.className} text-xl font-bold tracking-tight`}>{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-ink-2">{children}</div>
    </section>
  )
}

export default function CookiesPage() {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
          <Link href="/" className={`rounded-control ${focus}`}>
            <Logo />
          </Link>
          <nav className="flex gap-5 text-sm text-ink-2">
            <Link href="/privacy" className={`hover:text-ink ${focus}`}>Privacy</Link>
            <Link href="/terms" className={`hover:text-ink ${focus}`}>Terms</Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-12">
        <h1 className={`${display.className} text-3xl font-extrabold tracking-tight`}>Cookie Policy</h1>
        <p className="mt-2 text-sm text-ink-3">Last updated: December 2026</p>

        <Section title="The short version">
          <p>
            WorkSprout uses only strictly necessary cookies — the ones required to keep you signed in and to
            remember your client-portal access. We do not use analytics, advertising, or tracking cookies, and
            we do not load third-party tracking scripts.
          </p>
        </Section>

        <Section title="Cookies we set">
          <div className="overflow-hidden rounded-panel border border-line">
            <table className="w-full text-sm">
              <thead className="bg-panel text-left text-xs font-semibold uppercase tracking-wide text-ink-3">
                <tr>
                  <th className="px-4 py-3">Cookie</th>
                  <th className="px-4 py-3">Purpose</th>
                  <th className="px-4 py-3">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                <tr>
                  <td className="px-4 py-3 font-mono text-xs">sb-*-auth-token</td>
                  <td className="px-4 py-3">Keeps you signed in to your WorkSprout account.</td>
                  <td className="px-4 py-3">Session, strictly necessary</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-mono text-xs">portal access cookie</td>
                  <td className="px-4 py-3">Remembers the client-portal code you entered so the portal stays
                  open while you browse.</td>
                  <td className="px-4 py-3">Session, strictly necessary</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="Browser storage">
          <p>
            We store your cookie-banner acknowledgement in your browser&apos;s local storage
            (<code className="rounded bg-panel px-1.5 py-0.5 font-mono text-xs ring-1 ring-line">localStorage</code>),
            not in a cookie. It contains no personal data and is only used to remember that you dismissed the
            notice.
          </p>
        </Section>

        <Section title="Managing cookies">
          <p>
            Because every cookie we set is strictly necessary, the service will not work correctly without
            them — clearing them signs you out or returns you to the portal code screen. You can block or
            delete cookies in your browser settings; third-party cookies are not used at all.
          </p>
        </Section>

        <Section title="Changes">
          <p>
            If we ever introduce non-essential cookies (for example, analytics), we will update this policy
            and ask for your consent before enabling them.
          </p>
        </Section>
      </main>

      <footer className="border-t border-line bg-panel px-6 py-8">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 text-sm text-ink-3">
          <p>© 2026 WorkSprout</p>
          <nav className="flex gap-5">
            <Link href="/privacy" className={`hover:text-ink ${focus}`}>Privacy Policy</Link>
            <Link href="/terms" className={`hover:text-ink ${focus}`}>Terms of Service</Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
