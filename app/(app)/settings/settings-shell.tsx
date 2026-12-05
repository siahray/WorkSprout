import Link from 'next/link'
import type { ReactNode } from 'react'
import { PageHeader } from '@/components/ui/page-header'
import { btnSecondary, focus } from '@/lib/ui'

/** Shared frame for every /settings/* sub-page so each keeps the same width and back link. */
export function SettingsSubpage({
  group,
  title,
  description,
  children,
}: {
  group: string
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow={`Settings · ${group}`} title={title} description={description}>
        <Link
          href="/settings"
          className={`group shrink-0 ${btnSecondary} px-3.5! py-2! text-sm ${focus}`}
        >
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
          Settings
        </Link>
      </PageHeader>
      {children}
    </div>
  )
}
