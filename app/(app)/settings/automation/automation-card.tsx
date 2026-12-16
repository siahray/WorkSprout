'use client'

import { useActionState, useState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { updateAutomationPrefs } from '../actions'
import { alertError, alertOk, card, focus, input } from '@/lib/ui'
import { CADENCE_LABELS, INVOICE_CADENCES, type InvoiceCadence } from '@/lib/automations/cadence'
import { IDLE_HOUR_OPTIONS, type AutomationPrefs } from '@/lib/automation-prefs'

const DUE_DAY_OPTIONS = [7, 14, 30]
const BUMP_DAY_OPTIONS = [1, 2, 3, 5, 7]
const BRIEF_HOUR_OPTIONS = [5, 6, 7, 8, 9, 10, 11, 12]
const AUTOSTOP_OPTIONS = [4, 8, 12, 24]

function ToggleRow({
  name,
  title,
  hint,
  checked,
  onChange,
  disabled,
  children,
}: {
  name: string
  title: string
  hint: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled: boolean
  children?: React.ReactNode
}) {
  return (
    <div className="py-4 first:pt-0 last:pb-0">
      <label className="flex cursor-pointer items-start justify-between gap-4">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink">{title}</span>
          <span className="mt-0.5 block text-xs text-ink-3">{hint}</span>
        </span>
        <span className="relative mt-0.5 inline-flex shrink-0 items-center">
          <input
            type="checkbox"
            name={name}
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            disabled={disabled}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className={`h-6 w-11 rounded-full bg-line-strong transition-colors peer-checked:bg-sprout-deep peer-disabled:cursor-not-allowed peer-disabled:opacity-55 ${focus} peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sprout`}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-panel shadow-sm transition-transform peer-checked:translate-x-5"
          />
        </span>
      </label>

      {children && (
        <div className={checked ? 'mt-3 rounded-control bg-canvas p-3.5' : 'hidden'}>
          {children}
        </div>
      )}
    </div>
  )
}

export function AutomationCard({ prefs }: { prefs: AutomationPrefs }) {
  const [state, formAction, pending] = useActionState(updateAutomationPrefs, {})

  const [projectFinalInvoice, setProjectFinalInvoice] = useState(prefs.projectFinalInvoice)
  const [recurringInvoices, setRecurringInvoices] = useState(prefs.recurringInvoices)
  const [autoSendRecurring, setAutoSendRecurring] = useState(prefs.autoSendRecurring)
  const [overdueReminders, setOverdueReminders] = useState(prefs.overdueReminders)
  const [callReminders, setCallReminders] = useState(prefs.callReminders)
  const [dailyBrief, setDailyBrief] = useState(prefs.dailyBrief)
  const [callFollowup, setCallFollowup] = useState(prefs.callFollowup)
  const [timerAutostop, setTimerAutostop] = useState(prefs.timerAutostop)
  const [paymentBump, setPaymentBump] = useState(prefs.paymentBump)
  const [autoInvoiceIdle, setAutoInvoiceIdle] = useState(prefs.autoInvoiceIdle)
  const [progressBilling, setProgressBilling] = useState(prefs.progressBilling)
  const [quoteFollowup, setQuoteFollowup] = useState(prefs.quoteFollowup)
  const [quoteAutoProject, setQuoteAutoProject] = useState(prefs.quoteAutoProject)

  // Controlled fields: React resets uncontrolled inputs after a form action,
  // which flashed stale defaults before the revalidated props arrived.
  const [invoiceCadence, setInvoiceCadence] = useState<InvoiceCadence>(prefs.invoiceCadence)
  const [invoiceDueDays, setInvoiceDueDays] = useState(String(prefs.invoiceDueDays))
  const [overdueReminderDays, setOverdueReminderDays] = useState(prefs.overdueReminderDays.join(', '))
  const [callReminderDay, setCallReminderDay] = useState(prefs.callReminderDay)
  const [callReminderHour, setCallReminderHour] = useState(prefs.callReminderHour)
  const [dailyBriefHour, setDailyBriefHour] = useState(String(prefs.dailyBriefHour))
  const [autostopHours, setAutostopHours] = useState(String(prefs.autostopHours))
  const [paymentBumpDays, setPaymentBumpDays] = useState(String(prefs.paymentBumpDays))
  const [quoteFollowupDays, setQuoteFollowupDays] = useState(String(prefs.quoteFollowupDays))

  return (
    <form action={formAction} aria-busy={pending} className="space-y-6">
      <section className={`${card} space-y-5 p-6`}>
        <div>
          <h2 className="text-base font-bold tracking-tight text-ink">Invoice Drafts</h2>
          <p className="mt-0.5 text-sm text-ink-3">
            Drafts land for your review first — only templates you mark auto-send email the client directly.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Unbilled-time schedule" htmlFor="invoiceCadence">
            <select
              id="invoiceCadence"
              name="invoiceCadence"
              value={invoiceCadence}
              onChange={(event) => setInvoiceCadence(event.target.value as InvoiceCadence)}
              disabled={pending}
              className={input}
            >
              {INVOICE_CADENCES.map((c) => (
                <option key={c} value={c}>
                  {CADENCE_LABELS[c]}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Payment due window" htmlFor="invoiceDueDays">
            <select
              id="invoiceDueDays"
              name="invoiceDueDays"
              value={invoiceDueDays}
              onChange={(event) => setInvoiceDueDays(event.target.value)}
              disabled={pending}
              className={input}
            >
              {DUE_DAY_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {d} days after issue
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="divide-y divide-line border-t border-line pt-4">
          <ToggleRow
            name="autoInvoiceIdle"
            title="Idle-Time Drafts"
            hint="Draft an invoice for each client once their unbilled time has sat untouched for the chosen number of hours. Logging new time resets the clock."
            checked={autoInvoiceIdle}
            onChange={setAutoInvoiceIdle}
            disabled={pending}
          >
            <Field label="Idle for" htmlFor="autoInvoiceIdleHours" className="max-w-xs">
              <select
                id="autoInvoiceIdleHours"
                name="autoInvoiceIdleHours"
                defaultValue={String(prefs.autoInvoiceIdleHours)}
                disabled={pending}
                className={input}
              >
                {IDLE_HOUR_OPTIONS.map((h) => (
                  <option key={h} value={h}>
                    {h} hours
                  </option>
                ))}
              </select>
            </Field>
          </ToggleRow>
          <ToggleRow
            name="projectFinalInvoice"
            title="Project Completion Drafts"
            hint="Draft a final invoice once when all tasks in a project are done and unbilled time remains."
            checked={projectFinalInvoice}
            onChange={setProjectFinalInvoice}
            disabled={pending}
          />
          <ToggleRow
            name="recurringInvoices"
            title="Recurring Invoice Drafts"
            hint="Draft invoices from your recurring templates when their schedule comes due."
            checked={recurringInvoices}
            onChange={setRecurringInvoices}
            disabled={pending}
          >
            <label className="flex cursor-pointer items-start justify-between gap-4">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-ink">Email drafts automatically</span>
                <span className="mt-0.5 block text-xs text-ink-3">
                  Send each draft to the client right away — only for templates with auto-send turned on.
                </span>
              </span>
              <input
                type="checkbox"
                name="autoSendRecurring"
                checked={autoSendRecurring}
                onChange={(event) => setAutoSendRecurring(event.target.checked)}
                disabled={pending || !recurringInvoices}
                className="mt-1 h-4 w-4 shrink-0 accent-sprout"
              />
            </label>
          </ToggleRow>
          <ToggleRow
            name="progressBilling"
            title="Phase Progress Drafts"
            hint="On fixed-price projects, draft an invoice for an equal share of the fee each time a phase's tasks are all done. Capped at the remaining balance — never over-bills."
            checked={progressBilling}
            onChange={setProgressBilling}
            disabled={pending}
          />
        </div>
      </section>

      <section className={`${card} space-y-5 p-6`}>
        <div>
          <h2 className="text-base font-bold tracking-tight text-ink">Quotations</h2>
          <p className="mt-0.5 text-sm text-ink-3">
            Follow-ups and hand-offs once a quotation goes out.
          </p>
        </div>

        <div className="divide-y divide-line">
          <ToggleRow
            name="quoteFollowup"
            title="Follow-up Reminders"
            hint="Email the client a nudge when a sent quotation has no answer after the chosen number of days. Fires once per quotation; expired quotes are skipped."
            checked={quoteFollowup}
            onChange={setQuoteFollowup}
            disabled={pending}
          >
            <Field label="Nudge after" htmlFor="quoteFollowupDays" className="max-w-xs">
              <select
                id="quoteFollowupDays"
                name="quoteFollowupDays"
                value={quoteFollowupDays}
                onChange={(event) => setQuoteFollowupDays(event.target.value)}
                disabled={pending}
                className={input}
              >
                {[2, 3, 5, 7, 10, 14].map((d) => (
                  <option key={d} value={d}>
                    {d} days
                  </option>
                ))}
              </select>
            </Field>
          </ToggleRow>

          <ToggleRow
            name="quoteAutoProject"
            title="Create Project on Accept"
            hint="When a quotation is marked accepted and has no project, create one automatically so time, tasks and invoices have a home."
            checked={quoteAutoProject}
            onChange={setQuoteAutoProject}
            disabled={pending}
          />
        </div>
      </section>

      <section className={`${card} space-y-5 p-6`}>
        <div>
          <h2 className="text-base font-bold tracking-tight text-ink">Reminders &amp; Summaries</h2>
          <p className="mt-0.5 text-sm text-ink-3">
            Notifications and follow-ups for overdue invoices, calls, and your daily agenda.
          </p>
        </div>

        <div className="divide-y divide-line">
          <ToggleRow
            name="overdueReminders"
            title="Overdue Invoice Reminders"
            hint="Email your client on each configured day past due, and notify you."
            checked={overdueReminders}
            onChange={setOverdueReminders}
            disabled={pending}
          >
            <Field
              label="Reminder days past due"
              htmlFor="overdueReminderDays"
              hint="Comma-separated days after the due date (1–90)."
              className="max-w-xs"
            >
              <input
                id="overdueReminderDays"
                name="overdueReminderDays"
                type="text"
                inputMode="numeric"
                value={overdueReminderDays}
                onChange={(event) => setOverdueReminderDays(event.target.value)}
                disabled={pending}
                placeholder="3, 7, 14"
                className={`${input} font-mono`}
              />
            </Field>
          </ToggleRow>

          <ToggleRow
            name="callReminders"
            title="Call Reminders"
            hint="Notify you before a scheduled call."
            checked={callReminders}
            onChange={setCallReminders}
            disabled={pending}
          >
            <div className="flex flex-wrap gap-5">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  name="callReminder3d"
                  defaultChecked={prefs.callReminder3d}
                  disabled={pending}
                  className="h-4 w-4 accent-sprout"
                />
                3 Days Before
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  name="callReminderDay"
                  checked={callReminderDay}
                  onChange={(event) => setCallReminderDay(event.target.checked)}
                  disabled={pending}
                  className="h-4 w-4 accent-sprout"
                />
                24 Hours Before
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  name="callReminderHour"
                  checked={callReminderHour}
                  onChange={(event) => setCallReminderHour(event.target.checked)}
                  disabled={pending}
                  className="h-4 w-4 accent-sprout"
                />
                1 Hour Before
              </label>
            </div>
          </ToggleRow>

          <ToggleRow
            name="dailyBrief"
            title="Daily Brief"
            hint="One morning notification summarising to-dos, calls, and overdue invoices."
            checked={dailyBrief}
            onChange={setDailyBrief}
            disabled={pending}
          >
            <Field label="Brief time (Manila)" htmlFor="dailyBriefHour" className="max-w-xs">
              <select
                id="dailyBriefHour"
                name="dailyBriefHour"
                value={dailyBriefHour}
                onChange={(event) => setDailyBriefHour(event.target.value)}
                disabled={pending}
                className={input}
              >
                {BRIEF_HOUR_OPTIONS.map((h) => (
                  <option key={h} value={h}>
                    {h}:00
                  </option>
                ))}
              </select>
            </Field>
          </ToggleRow>

          <ToggleRow
            name="callFollowup"
            title="Call Follow-up To-dos"
            hint="Add a follow-up to-do when you mark a call as completed."
            checked={callFollowup}
            onChange={setCallFollowup}
            disabled={pending}
          />

          <ToggleRow
            name="paymentBump"
            title="Payment Bump"
            hint="If a sent invoice is still unpaid, email your client a reminder and post a portal announcement — a nudge before it goes overdue."
            checked={paymentBump}
            onChange={setPaymentBump}
            disabled={pending}
          >
            <Field label="Bump after" htmlFor="paymentBumpDays" className="max-w-xs">
              <select
                id="paymentBumpDays"
                name="paymentBumpDays"
                value={paymentBumpDays}
                onChange={(event) => setPaymentBumpDays(event.target.value)}
                disabled={pending}
                className={input}
              >
                {BUMP_DAY_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d} day{d === 1 ? '' : 's'} after sending
                  </option>
                ))}
              </select>
            </Field>
          </ToggleRow>
        </div>
      </section>

      <section className={`${card} space-y-5 p-6`}>
        <div>
          <h2 className="text-base font-bold tracking-tight text-ink">Time Tracking</h2>
          <p className="mt-0.5 text-sm text-ink-3">
            Guardrails for active timers.
          </p>
        </div>

        <ToggleRow
          name="timerAutostop"
          title="Timer Auto-Stop"
          hint="Stop a forgotten timer at the cap and flag the entry for review."
          checked={timerAutostop}
          onChange={setTimerAutostop}
          disabled={pending}
        >
          <Field label="Auto-stop after" htmlFor="autostopHours" className="max-w-xs">
            <select
              id="autostopHours"
              name="autostopHours"
              value={autostopHours}
              onChange={(event) => setAutostopHours(event.target.value)}
              disabled={pending}
              className={input}
            >
              {AUTOSTOP_OPTIONS.map((h) => (
                <option key={h} value={h}>
                  {h} hours
                </option>
              ))}
            </select>
          </Field>
        </ToggleRow>
      </section>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className={alertOk}>
          {state.ok}
        </p>
      )}

      <SubmitButton pendingText="Saving…">Save Automation Settings</SubmitButton>
    </form>
  )
}
