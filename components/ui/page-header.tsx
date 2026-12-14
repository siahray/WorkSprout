import type { ReactNode } from 'react'
import { display } from '@/lib/fonts'
import { meta } from '@/lib/ui'
import { HeaderMenu } from './header-menu'
import { HeaderBackPortal } from './header-back'

/**
 * The top of every page. No rule under the title: the panels below already
 * structure the page, and an extra hairline just draws a second edge beside
 * them. Spacing does the separating instead.
 *
 * `more` is for secondary actions on headers with three or more buttons:
 * they collapse behind a "More" menu so the primary action stays the one
 * obvious thing to click.
 */
export function PageHeader({
  title,
  description,
  eyebrow,
  back,
  more,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  eyebrow?: string
  back?: ReactNode
  more?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="mb-8">
      {back && (
        <>
          {/* Mobile keeps the back link above the title; desktop teleports it
              into the app topbar, next to the notifications. */}
          <div className="mb-3 lg:hidden">{back}</div>
          <HeaderBackPortal>{back}</HeaderBackPortal>
        </>
      )}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {eyebrow && <p className={`mb-1.5 ${meta}`}>{eyebrow}</p>}
          <h1 className={`${display.className} text-page font-extrabold tracking-[-0.02em] text-ink`}>{title}</h1>
          {description && <p className="mt-2 max-w-2xl text-body text-ink-2">{description}</p>}
        </div>
        {(children || more) && (
          <div className="flex flex-wrap items-center gap-2">
            {more && <HeaderMenu>{more}</HeaderMenu>}
            {children}
          </div>
        )}
      </div>
    </div>
  )
}
