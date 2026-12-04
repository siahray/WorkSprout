import Link from 'next/link'
import type { ReactNode } from 'react'
import { PageHeader } from '@/components/ui/page-header'
import { btnGhost, focus } from '@/lib/ui'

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
        <Link href="/settings" className={`${btnGhost} px-3 py-1.5! text-sm ${focus}`}>
          ← Settings
        </Link>
      </PageHeader>
      {children}
    </div>
  )
}
