export const MONTH_RE = /^(\d{4})-(\d{2})$/
export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

export function pad(n: number): string {
  return String(n).padStart(2, '0')
}

export function isoDate(dt: Date): string {
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}

export function addDaysIso(iso: string, days: number): string {
  const dt = new Date(`${iso}T00:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + days)
  return isoDate(dt)
}

export function monthParts(ym: string): [number, number] {
  const match = MONTH_RE.exec(ym)!
  return [Number(match[1]), Number(match[2])]
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export function monthLabel(y: number, m: number): string {
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = monthParts(ym)
  return isoDate(new Date(Date.UTC(y, m - 1 + delta, 1))).slice(0, 7)
}

export function relativeDay(dayIso: string, todayIso: string): string {
  if (dayIso === todayIso) return 'Today'
  if (dayIso === addDaysIso(todayIso, 1)) return 'Tomorrow'
  if (dayIso === addDaysIso(todayIso, -1)) return 'Yesterday'
  return ''
}

export function summarize(
  rows: { due_date: string | null; done: boolean }[],
): Map<string, { total: number; done: number }> {
  const stats = new Map<string, { total: number; done: number }>()
  for (const row of rows) {
    if (!row.due_date) continue
    const s = stats.get(row.due_date) ?? { total: 0, done: 0 }
    s.total += 1
    if (row.done) s.done += 1
    stats.set(row.due_date, s)
  }
  return stats
}
