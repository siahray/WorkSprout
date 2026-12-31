import type { Job } from '@/lib/jobs/runner'
import { overdueInvoicesJob } from '@/lib/jobs/overdue-invoices'
import { paymentBumpJob } from '@/lib/jobs/payment-bump'
import { quotationFollowupJob } from '@/lib/jobs/quotation-followup'
import { callRemindersJob } from '@/lib/jobs/call-reminders'
import { dailyBriefJob } from '@/lib/jobs/daily-brief'
import { taskDeadlinesJob } from '@/lib/jobs/task-deadlines'
import { purgeDeletedJob } from '@/lib/jobs/purge-deleted'
import { retentionJob } from '@/lib/jobs/retention'
import { AUTOMATION_JOBS } from '@/lib/automations'
import { webhookDeliveryJob } from '@/lib/webhooks/deliver'

// Registered cron jobs, in run order. Each is independently idempotent via
// automation_runs; order only matters for how a summary reads.
export const JOBS: Job[] = [
  overdueInvoicesJob,
  paymentBumpJob,
  quotationFollowupJob,
  callRemindersJob,
  taskDeadlinesJob,
  dailyBriefJob,
  purgeDeletedJob,
  retentionJob,
  ...AUTOMATION_JOBS,
  webhookDeliveryJob,
]

// Jobs worth running more often than daily. Webhook delivery is per-message
// (period keys are delivery ids, not dates) so a daily cron would delay every
// outbound webhook by up to a day; call reminders land closer to their windows
// too. Both dedupe through automation_runs, so overlapping schedules are safe.
const FAST_KINDS = new Set(['call.reminder', 'webhook.deliver'])

export function jobsForCronGroup(group: string | null): Job[] {
  if (group === 'fast') return JOBS.filter((job) => FAST_KINDS.has(job.kind))
  return JOBS
}
