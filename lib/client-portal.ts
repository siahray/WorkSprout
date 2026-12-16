// The client portal: a short code a freelancer hands their client, which
// shows a read-only summary of that client's projects, invoices and next call.
// No account, no session — see supabase/migrations/20261130120000_client_portal.sql.

import { randomInt } from 'node:crypto'

// Excludes 0/O/1/I/L so a read-aloud or handwritten code is unambiguous.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const CODE_LENGTH = 8

// Remember the entered code so a reload or restart reopens the same portal.
// HttpOnly: the browser sends it back, page scripts never read it.
export const PORTAL_COOKIE = 'ws_portal_code'
export const PORTAL_COOKIE_MAX_AGE = 60 * 60 * 24 * 30

/** `XXXX-XXXX` from a 32-symbol alphabet: ~1.1 trillion combinations. */
export function generatePortalCode(): string {
  let raw = ''
  for (let i = 0; i < CODE_LENGTH; i++) raw += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  return `${raw.slice(0, 4)}-${raw.slice(4)}`
}

/** Matches regardless of how the client typed it: case, spaces, missing dash. */
export function normalizePortalCode(raw: string): string {
  const stripped = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (stripped.length !== CODE_LENGTH) return stripped
  return `${stripped.slice(0, 4)}-${stripped.slice(4)}`
}

export type PortalTask = { title: string; status: string; dueDate: string | null }
export type PortalPhase = { title: string; tasks: PortalTask[] }
export type PortalRevisionComment = {
  id: string
  authorType: 'client' | 'freelancer'
  authorName: string | null
  body: string
  createdAt: string
}
export type PortalRevision = {
  id: string
  status: 'open' | 'closed'
  note: string | null
  createdAt: string
  closedAt: string | null
  comments: PortalRevisionComment[]
}
export type PortalLink = { label: string; url: string; createdAt: string }
export type PortalProject = {
  id: string
  name: string
  status: string
  description: string | null
  hourlyRate: number | null
  fixedRate: number | null
  currency: string
  links: PortalLink[]
  phases: PortalPhase[]
  unphasedTasks: PortalTask[]
  revisionsIncluded: number | null
  revisions: PortalRevision[]
}
export type PortalInvoice = {
  number: string
  status: string
  issueDate: string
  dueDate: string | null
  total: number
  balance: number
  currency: string
  publicToken: string
}
export type PortalCall = { title: string; scheduledAt: string; durationMinutes: number; location: string | null }
export type PortalAnnouncement = { title: string; body: string; createdAt: string }

export type PortalSnapshot = {
  client: { name: string; company: string | null }
  business: { name: string; email: string | null }
  projects: PortalProject[]
  invoices: PortalInvoice[]
  calls: PortalCall[]
  nextCall: PortalCall | null
  announcements: PortalAnnouncement[]
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function numOrNull(value: unknown): number | null {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

type PortalPayload = {
  client: { name: string; company: string | null }
  business: { business_name: string | null; full_name: string | null; email: string | null }
  projects: {
    id?: string
    name: string
    status: string
    description: string | null
    hourly_rate?: unknown
    fixed_rate?: unknown
    currency?: string | null
    links?: { label?: string | null; url: string; created_at?: string | null }[]
    phases: { title: string; tasks: { title: string; status: string; due_date: string | null }[] }[]
    unphased_tasks: { title: string; status: string; due_date: string | null }[]
    revisions_included?: number | null
    revisions?: {
      id: string
      status: string
      note: string | null
      created_at: string
      closed_at: string | null
      comments?: { id: string; author_type: string; author_name: string | null; body: string; created_at: string }[]
    }[]
  }[]
  invoices: {
    number: string
    status: string
    issue_date: string
    due_date: string | null
    total: unknown
    balance: unknown
    currency?: string | null
    public_token: string
  }[]
  calls?: { title: string; scheduled_at: string; duration_minutes: unknown; location: string | null }[]
  next_call?: { title: string; scheduled_at: string; duration_minutes: unknown; location: string | null } | null
  announcements?: { title: string; body: string; created_at: string }[]
}

export function snapshotFromPortalPayload(payload: unknown): PortalSnapshot | null {
  if (!payload || typeof payload !== 'object') return null
  const p = payload as PortalPayload
  if (!p.client || !p.business) return null

  const calls = (p.calls ?? (p.next_call ? [p.next_call] : [])).map((call) => ({
    title: call.title,
    scheduledAt: call.scheduled_at,
    durationMinutes: Number(call.duration_minutes) || 0,
    location: str(call.location),
  }))

  return {
    client: { name: p.client.name, company: str(p.client.company) },
    business: {
      name: str(p.business.business_name) ?? str(p.business.full_name) ?? 'Your business',
      email: str(p.business.email),
    },
    projects: (p.projects ?? []).map((pr) => ({
      id: pr.id ?? '',
      name: pr.name,
      status: pr.status,
      description: str(pr.description),
      hourlyRate: numOrNull(pr.hourly_rate),
      fixedRate: numOrNull(pr.fixed_rate),
      currency: str(pr.currency) ?? 'PHP',
      links: (pr.links ?? [])
        .filter((l) => typeof l.url === 'string' && /^https?:\/\//i.test(l.url))
        .map((l) => ({
          label: str(l.label) ?? '',
          url: l.url,
          createdAt: l.created_at ?? '',
        })),
      phases: (pr.phases ?? []).map((ph) => ({
        title: ph.title,
        tasks: (ph.tasks ?? []).map((t) => ({ title: t.title, status: t.status, dueDate: t.due_date ?? null })),
      })),
      unphasedTasks: (pr.unphased_tasks ?? []).map((t) => ({
        title: t.title,
        status: t.status,
        dueDate: t.due_date ?? null,
      })),
      revisionsIncluded: pr.revisions_included ?? null,
      revisions: (pr.revisions ?? []).map((r) => ({
        id: r.id,
        status: r.status === 'open' ? 'open' : 'closed',
        note: str(r.note),
        createdAt: r.created_at,
        closedAt: r.closed_at ?? null,
        comments: (r.comments ?? []).map((cm) => ({
          id: cm.id,
          authorType: cm.author_type === 'freelancer' ? 'freelancer' : 'client',
          authorName: str(cm.author_name),
          body: cm.body,
          createdAt: cm.created_at,
        })),
      })),
    })),
    invoices: (p.invoices ?? []).map((inv) => ({
      number: inv.number,
      status: inv.status,
      issueDate: inv.issue_date,
      dueDate: inv.due_date,
      total: Number(inv.total) || 0,
      balance: Number(inv.balance) || 0,
      currency: inv.currency || 'PHP',
      publicToken: inv.public_token,
    })),
    calls,
    nextCall: calls[0] ?? null,
    announcements: (p.announcements ?? []).map((a) => ({
      title: a.title,
      body: a.body,
      createdAt: a.created_at,
    })),
  }
}
