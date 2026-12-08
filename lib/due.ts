// Deadlines. `due_date` is a Manila calendar date; `due_time` (optional) is a
// Manila wall-clock time. Without a time a deadline stays date-only, so nothing
// here invents an hour the user never set.

export const DUE_SOON_MS = 3 * 60 * 60 * 1000

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
// Postgres `time` comes back as "HH:MM:SS"; form inputs use "HH:MM".
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/

export type DeadlineState = 'none' | 'open' | 'soon' | 'overdue-recent' | 'overdue'

function clock(value: string): string | null {
  if (!TIME_RE.test(value)) return null
  return value.slice(0, 5)
}

// Manila deadline as an epoch instant, or null when the row has no usable time.
export function dueAt(
  dueDate: string | null | undefined,
  dueTime: string | null | undefined,
): number | null {
  if (!dueDate || !DATE_RE.test(dueDate) || !dueTime) return null
  const time = clock(dueTime)
  if (!time) return null
  const ms = Date.parse(`${dueDate}T${time}:00+08:00`)
  return Number.isNaN(ms) ? null : ms
}

export function manilaDate(now: Date = new Date()): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

export function deadlineState({
  dueDate,
  dueTime,
  done = false,
  now = new Date(),
  today,
}: {
  dueDate: string | null | undefined
  dueTime: string | null | undefined
  done?: boolean
  now?: Date
  today?: string
}): DeadlineState {
  if (!dueDate || done) return 'none'

  const at = dueAt(dueDate, dueTime)
  if (at === null) return dueDate < (today ?? manilaDate(now)) ? 'overdue' : 'open'

  const t = now.getTime()
  if (t < at - DUE_SOON_MS) return 'open'
  if (t < at) return 'soon'
  if (t < at + DUE_SOON_MS) return 'overdue-recent'
  return 'overdue'
}

// "2:30 PM" for a stored time, or null when unset/invalid.
export function formatDueTime(dueTime: string | null | undefined): string | null {
  if (!dueTime) return null
  const time = clock(dueTime)
  if (!time) return null
  const [h, m] = time.split(':').map(Number)
  // Wall-clock time with no timezone — formatToParts + fixed join so the
  // output can't drift between server and client ICU versions.
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(new Date(Date.UTC(2000, 0, 1, h, m)))
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('hour')}:${get('minute')} ${get('dayPeriod')}`
}

// "Due in 2h 15m" or "Overdue 45m" for a resolved deadline instant.
export function deadlineCountdown(at: number, now: Date = new Date()): string {
  const diff = at - now.getTime()
  const abs = Math.abs(diff)
  const h = Math.floor(abs / 3_600_000)
  const m = Math.round((abs % 3_600_000) / 60_000)
  const parts = h > 0 ? `${h}h${m > 0 ? ` ${m}m` : ''}` : `${m}m`
  return diff >= 0 ? `Due in ${parts}` : `Overdue ${parts}`
}
