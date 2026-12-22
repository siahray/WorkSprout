// Shared helpers for the Phase 3 automation jobs: grouping unbilled time into
// invoice lines, and the period math that makes each run exactly-once.

import type { SupabaseClient } from '@supabase/supabase-js'
import { coerceTaxes, round2, type Tax } from '@/lib/tax'
import { decimalHours } from '@/lib/format'
import type { DraftInvoiceLine } from '@/lib/invoice-draft'

export type EntryWithProject = {
  id: string
  duration_minutes: number | null
  task: {
    project: {
      id: string
      name: string
      client_id: string
      hourly_rate: number | string | null
      fixed_rate: number | string | null
      deleted_at?: string | null
    } | null
  } | null
}

export type ProjectBucket = {
  projectId: string
  name: string
  clientId: string
  hourlyRate: number
  fixedRate: number
  minutes: number
  entryIds: string[]
}

// Unbilled time grouped per project — the unit an invoice line is built from.
export function bucketEntriesByProject(entries: EntryWithProject[]): ProjectBucket[] {
  const map = new Map<string, ProjectBucket>()
  for (const entry of entries) {
    const project = entry.task?.project
    if (!project || project.deleted_at) continue
    let bucket = map.get(project.id)
    if (!bucket) {
      bucket = {
        projectId: project.id,
        name: project.name,
        clientId: project.client_id,
        hourlyRate: Number(project.hourly_rate ?? 0),
        fixedRate: Number(project.fixed_rate ?? 0),
        minutes: 0,
        entryIds: [],
      }
      map.set(project.id, bucket)
    }
    bucket.minutes += entry.duration_minutes ?? 0
    bucket.entryIds.push(entry.id)
  }
  return [...map.values()]
}

// Hourly/unrated time becomes one line per project. Fixed-price projects are
// skipped outright: their flat fee is a separate, once-ever invoice line.
export function hourlyLines(buckets: ProjectBucket[]): { items: DraftInvoiceLine[]; linkedEntryIds: string[] } {
  const items: DraftInvoiceLine[] = []
  const linkedEntryIds: string[] = []
  for (const bucket of buckets) {
    if (bucket.fixedRate > 0) continue
    const quantity = decimalHours(bucket.minutes)
    if (quantity <= 0) continue
    items.push({
      description: `${bucket.name} — tracked time`,
      quantity,
      unit_rate: round2(bucket.hourlyRate),
    })
    linkedEntryIds.push(...bucket.entryIds)
  }
  return { items, linkedEntryIds }
}

export async function profileTaxes(db: SupabaseClient, userId: string): Promise<Tax[]> {
  const { data } = await db.from('profiles').select('taxes').eq('id', userId).maybeSingle()
  return coerceTaxes(data?.taxes)
}

// --- Period math ------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000

// ISO-8601 week key ("2026-W49") for a Manila calendar date (YYYY-MM-DD).
export function isoWeekKey(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00Z`)
  const weekday = (date.getUTCDay() + 6) % 7 // Monday = 0
  const thursday = new Date(date.getTime() + (3 - weekday) * DAY_MS)
  const year = thursday.getUTCFullYear()
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const week1Monday = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * DAY_MS)
  const week = Math.floor((thursday.getTime() - week1Monday.getTime()) / (7 * DAY_MS)) + 1
  return `${year}-W${String(week).padStart(2, '0')}`
}

// Advance a YYYY-MM-DD date by one cadence step. Monthly/yearly clamp to the
// target month's last day rather than overflowing into the next month.
export function advanceCadence(dateStr: string, cadence: 'weekly' | 'monthly' | 'yearly'): string {
  const date = new Date(`${dateStr}T00:00:00Z`)
  if (cadence === 'weekly') {
    return new Date(date.getTime() + 7 * DAY_MS).toISOString().slice(0, 10)
  }
  const months = cadence === 'yearly' ? 12 : 1
  const day = date.getUTCDate()
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day, lastDay))
  return target.toISOString().slice(0, 10)
}
