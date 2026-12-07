'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { focus } from '@/lib/ui'

type NavLink = {
  href: string
  label: string
  icon: string
}

const groups: { label: string; links: NavLink[] }[] = [
  {
    label: 'Overview',
    links: [
      {
        href: '/dashboard',
        label: 'Dashboard',
        icon: 'M4 13h6V4H4v9Zm10 7h6V11h-6v9ZM4 20h6v-5H4v5Zm10-11h6V4h-6v5Z',
      },
      {
        href: '/inbox',
        label: 'Inbox',
        icon: 'M3 8l7.9 5.3a2 2 0 0 0 2.2 0L21 8M5 19h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2Z',
      },
    ],
  },
  {
    label: 'Work',
    links: [
        {
        href: '/focus',
        label: 'Focus',
        icon: 'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2m-8 10 2 2 4-4',
      },
        {
        href: '/time',
        label: 'Time',
        icon: 'M12 8v4l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
      },
      {
        href: '/clients',
        label: 'Clients',
        icon: 'M16 20v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm10 9v-1a4 4 0 0 0-3-3.87M16 3.13A4 4 0 0 1 16 11',
      },
 
      {
        href: '/projects',
        label: 'Projects',
        icon: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z',
      },
    ],
  },
  {
    label: 'Money',
    links: [
      {
        href: '/invoices',
        label: 'Invoices',
        icon: 'M6 2h9l5 5v15H6V2Zm8 0v5h5M9 13h6M9 17h6',
      },
      {
        href: '/quotations',
        label: 'Quotations',
        icon: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm0 0v6h6M9 13h6M9 17h4',
      },
      {
        href: '/expenses',
        label: 'Expenses',
        icon: 'M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z M14 8H8 M16 12H8 M13 16H8',
      },
      {
        href: '/reports',
        label: 'Reports',
        icon: 'M4 19h16M8 19v-5M12 19v-9M16 19v-7',
      },
    ],
  },
  {
    label: 'Account',
    links: [
      {
        href: '/settings',
        label: 'Settings',
        icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.1l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.9-1.1L14.5 3h-4l-.5 2.4a7.4 7.4 0 0 0-1.9 1.1l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.9 1.1l.5 2.4h4l.5-2.4a7.4 7.4 0 0 0 1.9-1.1l2.4 1 2-3.4-2-1.6c.1-.4.1-.7.1-1.1Z',
      },
    ],
  },
]

// `onNavigate` lets the mobile drawer close itself when a link is followed —
// the desktop sidebar has nothing to dismiss.
export function NavLinks({ onNavigate }: { onNavigate?: () => void } = {}) {
  const pathname = usePathname()

  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <div key={group.label}>
          <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40">
            {group.label}
          </p>
          <ul className="space-y-1">
            {group.links.map((link) => {
              const active = pathname === link.href || pathname.startsWith(`${link.href}/`)
              const tone = active ? 'bg-white/10 text-white' : 'text-white/65 hover:bg-white/[0.06] hover:text-white'
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex items-center gap-3 rounded-control px-3 py-2.5 text-body font-medium transition-colors ${focus} ${tone}`}
                  >
                    {active && (
                      <span
                        className="animate-bar-in absolute left-0 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full bg-mango"
                        aria-hidden="true"
                      />
                    )}
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d={link.icon} />
                    </svg>
                    {link.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}
