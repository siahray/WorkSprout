import type { Metadata } from 'next'
import Link from 'next/link'
import { Logo } from '@/components/logo'
import { display } from '@/lib/fonts'
import { focus } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Terms of Service · WorkSprout',
  description: 'The terms that govern your use of WorkSprout.',
}

const CONTACT = 'hello@worksprout.app'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className={`${display.className} text-xl font-bold tracking-tight`}>{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-ink-2">{children}</div>
    </section>
  )
}

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
          <Link href="/" className={`rounded-control ${focus}`}>
            <Logo />
          </Link>
          <nav className="flex gap-5 text-sm text-ink-2">
            <Link href="/privacy" className={`hover:text-ink ${focus}`}>Privacy</Link>
            <Link href="/cookies" className={`hover:text-ink ${focus}`}>Cookies</Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-12">
        <h1 className={`${display.className} text-3xl font-extrabold tracking-tight`}>Terms of Service</h1>
        <p className="mt-2 text-sm text-ink-3">Last updated: December 2026</p>

        <Section title="The service">
          <p>
            WorkSprout is a workspace for freelancers and small teams to manage clients, projects, tasks,
            time tracking, invoicing, expenses, and payment reminders. WorkSprout helps you get paid — it does
            not process payments. Invoices direct your clients to pay you by the methods you configure.
          </p>
        </Section>

        <Section title="Beta status">
          <p>
            WorkSprout is currently in beta. Features may change, break, or be removed. The service is provided
            &quot;as is&quot; during the beta. We will give notice before introducing any paid plans, and you
            will not be charged unless you actively choose a plan.
          </p>
        </Section>

        <Section title="Your account">
          <p>
            You are responsible for your account credentials and for activity under your account. Provide
            accurate information and keep it current. You must be old enough to form a binding contract in
            your jurisdiction.
          </p>
        </Section>

        <Section title="Your data and your clients">
          <p>
            You retain ownership of the data you enter. You grant us the limited rights needed to host, process,
            and display it to operate the service. You are responsible for ensuring you have the right to store
            and share your clients&apos; personal and business data, including portal codes and invoice links
            you send them.
          </p>
        </Section>

        <Section title="Acceptable use">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Do not use the service for unlawful purposes or to harass others.</li>
            <li>Do not attempt to access other users&apos; data, probe or overload the service, or circumvent
            rate limits or security measures.</li>
            <li>Do not send spam or unlawful content through invoicing, email, or the inbox features.</li>
            <li>Do not resell or sublicense access without our written agreement.</li>
          </ul>
          <p>We may suspend accounts that violate these terms.</p>
        </Section>

        <Section title="Invoicing and taxes">
          <p>
            WorkSprout calculates tax amounts from the settings in your profile as a convenience. Tax figures
            are estimates only — not tax advice — and you are responsible for verifying them and for your own
            tax obligations. Always confirm with the BIR or a qualified accountant.
          </p>
          <p>
            Payment claims submitted through invoice links are notifications to you, not confirmed payments.
            You decide whether to mark an invoice paid.
          </p>
        </Section>

        <Section title="Fees">
          <p>
            The beta is free — there are no subscription fees, no per-invoice charges, and no payment-processing
            fees from WorkSprout, because WorkSprout does not handle your money. If paid plans are introduced
            later, pricing and any fees will be presented clearly before you subscribe.
          </p>
        </Section>

        <Section title="Third-party services">
          <p>
            The service relies on third-party providers (hosting, database, email delivery, and any AI provider
            you configure). Your use of those integrations is subject to their terms. Webhook endpoints and
            AI providers you configure are your responsibility.
          </p>
        </Section>

        <Section title="Intellectual property">
          <p>
            WorkSprout and its branding are owned by us. These terms grant you a limited, revocable right to
            use the service; they do not transfer any ownership.
          </p>
        </Section>

        <Section title="Disclaimers and liability">
          <p>
            To the maximum extent permitted by law, the service is provided without warranties of any kind, and
            we are not liable for indirect, incidental, or consequential damages, or for lost profits, data, or
            goodwill. Our total liability for any claim is limited to the amount you paid us in the twelve
            months before the claim (which, during the free beta, is zero).
          </p>
        </Section>

        <Section title="Termination">
          <p>
            You can delete your account at any time in Settings → Account. We may suspend or terminate access
            for violations of these terms. On termination, your right to use the service ends; sections on
            disclaimers, liability, and governing law survive.
          </p>
        </Section>

        <Section title="Governing law">
          <p>
            These terms are governed by the laws of the Republic of the Philippines, without regard to
            conflict-of-law rules.
          </p>
        </Section>

        <Section title="Changes and contact">
          <p>
            We may update these terms; material changes will be notified before they take effect. Questions or
            concerns:{' '}
            <a href={`mailto:${CONTACT}`} className="font-medium text-sprout-deep underline-offset-2 hover:underline">
              {CONTACT}
            </a>
            .
          </p>
        </Section>
      </main>

      <footer className="border-t border-line bg-panel px-6 py-8">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 text-sm text-ink-3">
          <p>© 2026 WorkSprout</p>
          <nav className="flex gap-5">
            <Link href="/privacy" className={`hover:text-ink ${focus}`}>Privacy Policy</Link>
            <Link href="/cookies" className={`hover:text-ink ${focus}`}>Cookie Policy</Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
