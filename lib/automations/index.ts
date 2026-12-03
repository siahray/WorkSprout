import type { Job } from '@/lib/jobs/runner'
import { timerAutostopJob } from '@/lib/automations/timer-autostop'
import { weeklyInvoiceJob } from '@/lib/automations/weekly-invoice'
import { projectFinalJob } from '@/lib/automations/project-final'
import { recurringInvoiceJob } from '@/lib/automations/recurring'
import { callFollowupJob } from '@/lib/automations/call-followup'

// Phase 3 automations. Every one writes drafts/notifications only — never
// sends client-facing mail, never mutates an issued invoice.
export const AUTOMATION_JOBS: Job[] = [
  timerAutostopJob,
  weeklyInvoiceJob,
  projectFinalJob,
  recurringInvoiceJob,
  callFollowupJob,
]
