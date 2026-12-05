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

export type PortalTask = { title: string; status: string }
export type PortalPhase = { title: string; tasks: PortalTask[] }
export type PortalProject = {
  name: string
  status: string
  description: string | null
  phases: PortalPhase[]
  unphasedTasks: PortalTask[]
}
export type PortalInvoice = {
  number: string
  status: string
  issueDate: string
  dueDate: string | null
  total: number
  balance: number
  publicToken: string
}
export type PortalCall = { title: string; scheduledAt: string; durationMinutes: number; location: string | null }

export type PortalSnapshot = {
  client: { name: string; company: string | null }
  business: { name: string; email: string | null }
  projects: PortalProject[]
  invoices: PortalInvoice[]
  nextCall: PortalCall | null
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

type PortalPayload = {
  client: { name: string; company: string | null }
  business: { business_name: string | null; full_name: string | null; email: string | null }
  projects: {
    name: string
    status: string
    description: string | null
    phases: { title: string; tasks: { title: string; status: string }[] }[]
    unphased_tasks: { title: string; status: string }[]
  }[]
  invoices: {
    number: string
    status: string
    issue_date: string
    due_date: string | null
    total: unknown
    balance: unknown
    public_token: string
  }[]
  next_call: { title: string; scheduled_at: string; duration_minutes: unknown; location: string | null } | null
}

export function snapshotFromPortalPayload(payload: unknown): PortalSnapshot | null {
  if (!payload || typeof payload !== 'object') return null
  const p = payload as PortalPayload
  if (!p.client || !p.business) return null

  return {
    client: { name: p.client.name, company: str(p.client.company) },
    business: {
      name: str(p.business.business_name) ?? str(p.business.full_name) ?? 'Your business',
      email: str(p.business.email),
    },
    projects: (p.projects ?? []).map((pr) => ({
      name: pr.name,
      status: pr.status,
      description: str(pr.description),
      phases: (pr.phases ?? []).map((ph) => ({
        title: ph.title,
        tasks: (ph.tasks ?? []).map((t) => ({ title: t.title, status: t.status })),
      })),
      unphasedTasks: (pr.unphased_tasks ?? []).map((t) => ({ title: t.title, status: t.status })),
    })),
    invoices: (p.invoices ?? []).map((inv) => ({
      number: inv.number,
      status: inv.status,
      issueDate: inv.issue_date,
      dueDate: inv.due_date,
      total: Number(inv.total) || 0,
      balance: Number(inv.balance) || 0,
      publicToken: inv.public_token,
    })),
    nextCall: p.next_call
      ? {
          title: p.next_call.title,
          scheduledAt: p.next_call.scheduled_at,
          durationMinutes: Number(p.next_call.duration_minutes) || 0,
          location: str(p.next_call.location),
        }
      : null,
  }
}
