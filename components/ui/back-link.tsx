import Link from 'next/link'
import { btnSecondary, focus } from '@/lib/ui'

export const backLinkClass = `group shrink-0 ${btnSecondary} px-3.5! py-2! text-sm ${focus} print:hidden`

// The chevron + label, shared with confirm-guarded back controls.
export function BackLinkContent({ label }: { label: string }) {
  return (
    <>
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="text-ink-3 transition-transform group-hover:-translate-x-0.5 group-hover:text-ink"
      >
        <path d="m15 18-6-6 6-6" />
      </svg>
      {label}
    </>
  )
}

// The standard "back to parent section" control: secondary button, chevron,
// destination name. Used in PageHeader children and standalone spots like the
// portal and auth pages.
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className={backLinkClass}>
      <BackLinkContent label={label} />
    </Link>
  )
}
