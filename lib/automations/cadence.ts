// Cadence math for the automatic unbilled-time invoice draft. Each user picks
// a schedule on their profile; the cron job asks isInvoiceCadenceDue() which
// users are due today (Manila) and invoiceCadencePeriod() for the dedupe key
// that keeps a retried run exactly-once per period.

import { isoWeekKey } from '@/lib/automations/shared'

export type InvoiceCadence = 'off' | 'daily' | 'weekly' | 'biweekly' | 'monthly'

export const INVOICE_CADENCES: InvoiceCadence[] = ['off', 'daily', 'weekly', 'biweekly', 'monthly']

export function isInvoiceCadence(value: string): value is InvoiceCadence {
  return (INVOICE_CADENCES as string[]).includes(value)
}

export const CADENCE_LABELS: Record<InvoiceCadence, string> = {
  off: 'Off',
  daily: 'Every day',
  weekly: 'Weekly (Fridays)',
  biweekly: 'Every other Friday',
  monthly: 'Monthly (last day)',
}

const FRIDAY = 5

function manilaWeekday(dateStr: string): number {
  // The date is already a Manila calendar day; its weekday is timezone-free.
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay()
}

function daysInMonth(dateStr: string): number {
  const [y, m] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export function isInvoiceCadenceDue(cadence: InvoiceCadence, manilaDate: string): boolean {
  switch (cadence) {
    case 'off':
      return false
    case 'daily':
      return true
    case 'weekly':
      return manilaWeekday(manilaDate) === FRIDAY
    case 'biweekly': {
      if (manilaWeekday(manilaDate) !== FRIDAY) return false
      const week = Number(isoWeekKey(manilaDate).split('-W')[1])
      return week % 2 === 0
    }
    case 'monthly':
      return Number(manilaDate.slice(8, 10)) === daysInMonth(manilaDate)
  }
}

// Stable per-period key for automation_period dedupe. Different cadences can
// never collide because the cadence is part of the key.
export function invoiceCadencePeriod(cadence: InvoiceCadence, manilaDate: string): string {
  switch (cadence) {
    case 'daily':
      return `daily:${manilaDate}`
    case 'weekly':
    case 'biweekly':
      return `${cadence}:${isoWeekKey(manilaDate)}`
    case 'monthly':
      return `monthly:${manilaDate.slice(0, 7)}`
    case 'off':
      return 'off'
  }
}
