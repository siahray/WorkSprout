import type { Metadata } from 'next'
import Link from 'next/link'
import { Logo } from '@/components/logo'
import { display } from '@/lib/fonts'
import { focus } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Privacy Policy · WorkSprout',
  description: 'How WorkSprout collects, uses, and protects your data.',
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

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
          <Link href="/" className={`rounded-control ${focus}`}>
            <Logo />
          </Link>
          <nav className="flex gap-5 text-sm text-ink-2">
            <Link href="/terms" className={`hover:text-ink ${focus}`}>Terms</Link>
            <Link href="/cookies" className={`hover:text-ink ${focus}`}>Cookies</Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-12">
        <h1 className={`${display.className} text-3xl font-extrabold tracking-tight`}>Privacy Policy</h1>
        <p className="mt-2 text-sm text-ink-3">Last updated: December 2026</p>

        <Section title="Who we are">
          <p>
            WorkSprout (&quot;we&quot;, &quot;us&quot;) provides a workspace for freelancers to manage clients,
            projects, time tracking, invoicing, and payments. This policy explains what data we collect, why,
            and the choices you have. Questions? Email{' '}
            <a href={`mailto:${CONTACT}`} className="font-medium text-sprout-deep underline-offset-2 hover:underline">
              {CONTACT}
            </a>
            .
          </p>
        </Section>

        <Section title="What we collect">
          <p><strong className="text-ink">Account data.</strong> Your name, email address, and password (stored
          only as a bcrypt hash by our authentication provider — we never see it). Business profile details you
          enter, such as your tax settings and payment preferences.</p>
          <p><strong className="text-ink">Workspace data you enter.</strong> Clients, projects, tasks, time
          entries, invoices, expenses, payment methods (bank details, encrypted at the application layer),
          payment claims, and files you upload.</p>
          <p><strong className="text-ink">Inbound email.</strong> If you set up your WorkSprout inbox address,
          emails sent to it — including their content and attachments — are stored so we can file and display
          them for you. Replies you send from the app go through our email provider.</p>
          <p><strong className="text-ink">Beta signup data.</strong> If you join the beta waitlist, we collect
          your name, email, profession, and how you found us.</p>
          <p><strong className="text-ink">Technical data.</strong> Standard server logs (IP address, timestamps,
          request paths) used for security and rate limiting. We do not use analytics or advertising trackers.</p>
        </Section>

        <Section title="How we use it">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>To provide and operate the service — your workspace, invoicing, reminders, and reports.</li>
            <li>To send transactional email you trigger (invoice sends, call invites, password resets) and
            service notifications.</li>
            <li>To secure the service: abuse prevention, rate limiting, and breach detection on passwords.</li>
            <li>To improve the product during the beta, using aggregated or anonymized signals only.</li>
          </ul>
          <p>We do not sell your data, show ads, or share it for marketing.</p>
        </Section>

        <Section title="AI processing">
          <p>
            If you configure an AI provider, incoming inbox emails may be sent to that provider to generate triage
            suggestions (summaries, proposed actions). Suggestions are drafts — nothing is sent or changed without
            your approval. AI processing is off unless you configure it, and daily token caps limit spend. Email
            content is treated as untrusted input.
          </p>
        </Section>

        <Section title="Who processes data for us">
          <p>We use a small set of infrastructure providers, each bound by their own terms:</p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li><strong className="text-ink">Supabase</strong> — database, authentication, file storage.</li>
            <li><strong className="text-ink">Vercel</strong> — application hosting.</li>
            <li><strong className="text-ink">Resend</strong> — transactional and inbound email.</li>
            <li><strong className="text-ink">Your configured AI provider</strong> — inbox triage, only if enabled.</li>
            <li><strong className="text-ink">Webhook endpoints you configure</strong> — event data is sent only to
            URLs you add, signed with your endpoint secret.</li>
          </ul>
        </Section>

        <Section title="Your clients&apos; data">
          <p>
            When you add clients to WorkSprout, you are the controller of their personal data and we act as your
            processor. You are responsible for having a lawful basis to store and share your clients&apos; details,
            including sending them portal codes and invoice links. Client-facing pages (portal, invoice payment,
            call links) show only what is needed for that purpose.
          </p>
        </Section>

        <Section title="Cookies">
          <p>
            We use only strictly necessary cookies: your sign-in session and your client-portal access code.
            There are no analytics, advertising, or tracking cookies. See our{' '}
            <Link href="/cookies" className="font-medium text-sprout-deep underline-offset-2 hover:underline">
              Cookie Policy
            </Link>
            .
          </p>
        </Section>

        <Section title="Retention and deletion">
          <p>
            We keep your data while your account is active. You can delete your account at any time in
            Settings → Account; this removes your workspace data and files. Residual copies may persist in
            encrypted backups for a limited period. Payment-claim records needed for dispute handling are kept
            as part of your invoice history until you delete them or your account.
          </p>
        </Section>

        <Section title="Security">
          <p>
            Data is encrypted in transit (TLS) and at rest. Database access is isolated per account
            (row-level security), bank account details and webhook secrets are additionally encrypted at the
            application layer, public links use unguessable tokens you can rotate, and passwords are checked
            against known data breaches. No system is perfectly secure — report concerns to{' '}
            <a href={`mailto:${CONTACT}`} className="font-medium text-sprout-deep underline-offset-2 hover:underline">
              {CONTACT}
            </a>
            .
          </p>
        </Section>

        <Section title="Your rights">
          <p>
            Under the Philippine Data Privacy Act (RA 10173) and, where applicable, the GDPR, you may request
            access to, correction of, or deletion of your personal data, and object to certain processing.
            Most of this is self-serve in Settings; for anything else email us and we will respond within 30
            days.
          </p>
        </Section>

        <Section title="Changes">
          <p>
            If we change this policy we will update the date above and, for material changes, notify you by
            email or in-app before they take effect.
          </p>
        </Section>
      </main>

      <footer className="border-t border-line bg-panel px-6 py-8">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 text-sm text-ink-3">
          <p>© 2026 WorkSprout</p>
          <nav className="flex gap-5">
            <Link href="/terms" className={`hover:text-ink ${focus}`}>Terms of Service</Link>
            <Link href="/cookies" className={`hover:text-ink ${focus}`}>Cookie Policy</Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
