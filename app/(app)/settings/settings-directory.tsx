'use client'

import Link from 'next/link'
import { useState } from 'react'
import { EmptyState } from '@/components/ui/empty-state'
import { btnSecondary, card, eyebrow, focus, input } from '@/lib/ui'

export type SettingLinkItem = {
  href: string
  title: string
  description: string
  meta?: string
  keywords: string[]
  icon: string
}

export type SettingGroup = {
  heading: string
  items: SettingLinkItem[]
}

export function SettingsDirectory({ groups }: { groups: SettingGroup[] }) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()

  const visibleGroups = needle
    ? groups
        .map((group) => {
          const groupMatches = group.heading.toLowerCase().includes(needle)
          const items = groupMatches
            ? group.items
            : group.items.filter((item) => {
                const haystack = `${item.title} ${item.description} ${item.keywords.join(' ')}`.toLowerCase()
                return haystack.includes(needle)
              })
          return { ...group, items }
        })
        .filter((group) => group.items.length > 0)
    : groups

  return (
    <div>
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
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
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) setQuery('')
            }}
            placeholder="Search settings (e.g. charges, late fee, password)…"
            aria-label="Search settings"
            className={`${input} pl-9`}
          />
        </div>
        {query && (
          <button type="button" onClick={() => setQuery('')} className={`${btnSecondary} ${focus}`}>
            Clear
          </button>
        )}
      </div>

      <div className="mt-6 space-y-8">
        {visibleGroups.length === 0 ? (
          <EmptyState
            title="No settings match"
            description={`Nothing here matches “${query.trim()}”. Try searching for taxes, password, API keys, webhooks, or calendar.`}
          >
            <button type="button" onClick={() => setQuery('')} className={`mt-6 ${btnSecondary} ${focus}`}>
              Clear search
            </button>
          </EmptyState>
        ) : (
          visibleGroups.map((group) => (
            <section key={group.heading} className="space-y-3">
              <h2 className={eyebrow}>{group.heading}</h2>
              <div className={`${card} divide-y divide-line overflow-hidden`}>
                {group.items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`group flex items-center gap-4 px-5 py-4 transition-colors hover:bg-canvas/80 ${focus}`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-line bg-canvas text-ink-2 transition-colors group-hover:border-line-strong group-hover:text-ink">
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d={item.icon} />
                      </svg>
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="block text-body font-semibold text-ink">{item.title}</span>
                      <span className="mt-0.5 block text-small text-ink-3">{item.description}</span>
                    </span>

                    {item.meta && (
                      <span className="hidden max-w-44 truncate rounded-chip bg-canvas px-2.5 py-1 text-meta font-medium text-ink-2 sm:inline-block">
                        {item.meta}
                      </span>
                    )}

                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                      aria-hidden="true"
                    >
                      <path d="m9 18 6-6-6-6" />
                    </svg>
                  </Link>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  )
}
