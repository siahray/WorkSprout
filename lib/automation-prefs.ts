// Per-user automation preferences, stored as one JSONB column on profiles.
// Every toggle defaults to ON and every parameter defaults to the shipped
// behavior, so '{}' means "all automations enabled with default settings".
// Unknown/missing/invalid keys fall back to defaults, which keeps old rows
// and future settings safe.

import type { SupabaseClient } from '@supabase/supabase-js'
import { isInvoiceCadence, type InvoiceCadence } from '@/lib/automations/cadence'

export type AutomationPrefs = {
  invoiceCadence: InvoiceCadence
  invoiceDueDays: number
  autoInvoiceIdle: boolean
  autoInvoiceIdleHours: number
  projectFinalInvoice: boolean
  recurringInvoices: boolean
  autoSendRecurring: boolean
  overdueReminders: boolean
  overdueReminderDays: number[]
  callReminders: boolean
  callReminder3d: boolean
  callReminderDay: boolean
  callReminderHour: boolean
  dailyBrief: boolean
  dailyBriefHour: number
  callFollowup: boolean
  timerAutostop: boolean
  autostopHours: number
  paymentBump: boolean
  paymentBumpDays: number
  quoteFollowup: boolean
  quoteFollowupDays: number
  quoteAutoProject: boolean
  progressBilling: boolean
}

export const DEFAULT_AUTOMATION_PREFS: AutomationPrefs = {
  invoiceCadence: 'weekly',
  invoiceDueDays: 14,
  autoInvoiceIdle: true,
  autoInvoiceIdleHours: 24,
  projectFinalInvoice: true,
  recurringInvoices: true,
  autoSendRecurring: true,
  overdueReminders: true,
  overdueReminderDays: [3, 7, 14],
  callReminders: true,
  callReminder3d: false,
  callReminderDay: true,
  callReminderHour: true,
  dailyBrief: true,
  dailyBriefHour: 7,
  callFollowup: true,
  timerAutostop: true,
  autostopHours: 8,
  paymentBump: true,
  paymentBumpDays: 1,
  quoteFollowup: true,
  quoteFollowupDays: 5,
  quoteAutoProject: true,
  progressBilling: true,
}

const BOOLEAN_KEYS = [
  'autoInvoiceIdle',
  'projectFinalInvoice',
  'recurringInvoices',
  'autoSendRecurring',
  'overdueReminders',
  'callReminders',
  'callReminder3d',
  'callReminderDay',
  'callReminderHour',
  'dailyBrief',
  'callFollowup',
  'timerAutostop',
  'paymentBump',
  'quoteFollowup',
  'quoteAutoProject',
  'progressBilling',
] as const

const AUTOSTOP_OPTIONS = [4, 8, 12, 24] as const
export const IDLE_HOUR_OPTIONS = [6, 12, 24, 48, 72] as const
const BRIEF_HOUR_MIN = 5
const BRIEF_HOUR_MAX = 12
const DAY_COUNT_MIN = 1
const DAY_COUNT_MAX = 90

function intInRange(value: unknown, min: number, max: number): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  if (!Number.isInteger(n) || n < min || n > max) return null
  return n
}

export function parseAutomationPrefs(raw: unknown): AutomationPrefs {
  const prefs = { ...DEFAULT_AUTOMATION_PREFS, overdueReminderDays: [...DEFAULT_AUTOMATION_PREFS.overdueReminderDays] }
  if (!raw || typeof raw !== 'object') return prefs
  const obj = raw as Record<string, unknown>

  if (typeof obj.invoiceCadence === 'string' && isInvoiceCadence(obj.invoiceCadence)) {
    prefs.invoiceCadence = obj.invoiceCadence
  }
  for (const key of BOOLEAN_KEYS) {
    if (typeof obj[key] === 'boolean') prefs[key] = obj[key]
  }

  const dueDays = intInRange(obj.invoiceDueDays, DAY_COUNT_MIN, DAY_COUNT_MAX)
  if (dueDays !== null) prefs.invoiceDueDays = dueDays

  const autostop = intInRange(obj.autostopHours, 1, 48)
  if (autostop !== null && (AUTOSTOP_OPTIONS as readonly number[]).includes(autostop)) {
    prefs.autostopHours = autostop
  }

  const bumpDays = intInRange(obj.paymentBumpDays, 1, 30)
  if (bumpDays !== null) prefs.paymentBumpDays = bumpDays

  const followupDays = intInRange(obj.quoteFollowupDays, 1, 30)
  if (followupDays !== null) prefs.quoteFollowupDays = followupDays

  const idleHours = intInRange(obj.autoInvoiceIdleHours, 1, 168)
  if (idleHours !== null && (IDLE_HOUR_OPTIONS as readonly number[]).includes(idleHours)) {
    prefs.autoInvoiceIdleHours = idleHours
  }

  const briefHour = intInRange(obj.dailyBriefHour, BRIEF_HOUR_MIN, BRIEF_HOUR_MAX)
  if (briefHour !== null) prefs.dailyBriefHour = briefHour

  if (Array.isArray(obj.overdueReminderDays)) {
    const days = [
      ...new Set(
        obj.overdueReminderDays
          .map((d) => intInRange(d, DAY_COUNT_MIN, DAY_COUNT_MAX))
          .filter((d): d is number => d !== null),
      ),
    ].sort((a, b) => a - b)
    if (days.length > 0) prefs.overdueReminderDays = days
  }

  return prefs
}

// Batch-load prefs for a set of users — jobs call this once per findDue.
export async function loadAutomationPrefs(
  admin: SupabaseClient,
  userIds: string[],
): Promise<Map<string, AutomationPrefs>> {
  const map = new Map<string, AutomationPrefs>()
  if (userIds.length === 0) return map

  const { data, error } = await admin
    .from('profiles')
    .select('id, automation_prefs')
    .in('id', userIds)
  if (error) throw new Error(`load automation prefs: ${error.message}`)

  for (const row of (data ?? []) as { id: string; automation_prefs: unknown }[]) {
    map.set(row.id, parseAutomationPrefs(row.automation_prefs))
  }
  return map
}
