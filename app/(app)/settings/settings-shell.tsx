import type { ReactNode } from 'react'
import { PageHeader } from '@/components/ui/page-header'
import { BackLink } from '@/components/ui/back-link'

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
      <PageHeader back={<BackLink href="/settings" label="Settings" />} eyebrow={`Settings · ${group}`} title={title} description={description}>
      </PageHeader>
      {children}
    </div>
  )
}
