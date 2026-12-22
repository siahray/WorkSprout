import type { Job } from '@/lib/jobs/runner'
import { timerAutostopJob } from '@/lib/automations/timer-autostop'
import { invoiceCadenceJob } from '@/lib/automations/invoice-cadence'
import { invoiceIdleJob } from '@/lib/automations/invoice-idle'
import { projectFinalJob } from '@/lib/automations/project-final'
import { recurringInvoiceJob } from '@/lib/automations/recurring'
import { recurringExpenseJob } from '@/lib/automations/recurring-expense'
import { progressBillingJob } from '@/lib/automations/progress-billing'
import { callFollowupJob } from '@/lib/automations/call-followup'

// Phase 3 automations. Every one writes drafts/notifications only — never
// sends client-facing mail, never mutates an issued invoice.
export const AUTOMATION_JOBS: Job[] = [
  timerAutostopJob,
  invoiceCadenceJob,
  invoiceIdleJob,
  projectFinalJob,
  recurringInvoiceJob,
  recurringExpenseJob,
  progressBillingJob,
  callFollowupJob,
]
