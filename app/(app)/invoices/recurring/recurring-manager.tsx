'use client'

import Link from 'next/link'
import { useActionState, useState } from 'react'
import { PageHeader } from '@/components/ui/page-header'
import { EmptyState } from '@/components/ui/empty-state'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { ConfirmSubmit } from '@/components/ui/confirm-submit'
import { RecurringForm, type RecurringDefaults, type RecurringRate } from './recurring-form'
import { deleteRecurringInvoice, runRecurringNow, setRecurringStatus } from './actions'
import { formatDate, money } from '@/lib/format'
import {
  btnDanger,
  btnMango,
  btnSecondary,
  card,
  focus,
  rowHover,
  tableHead,
  th,
} from '@/lib/ui'

type Template = RecurringDefaults & { clientName: string; clientCurrency: string; status: string }

function lineTotal(lines: RecurringDefaults['lines']): number {
  return lines.reduce((sum, l) => sum + l.quantity * l.unit_rate, 0)
}

function StatusToggle({ id, status }: { id: string; status: string }) {
  const [state, formAction] = useActionState(setRecurringStatus, {})
  const pausing = status === 'active'
  return (
    <form action={formAction} className="inline">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={pausing ? 'paused' : 'active'} />
      <ConfirmSubmit
        title={pausing ? 'Pause template?' : 'Resume template?'}
        tone="confirm"
        message={
          pausing
            ? 'No invoices will be drafted on schedule until you resume it.'
            : 'Drafting resumes — the next scheduled invoice will be created on its next run date.'
        }
        pendingText="Saving…"
        className={`${btnSecondary} px-2.5! py-1! text-xs`}
      >
        {pausing ? 'Pause' : 'Resume'}
      </ConfirmSubmit>
      {state.error && (
        <span role="alert" className="block text-xs font-medium text-danger">
          {state.error}
        </span>
      )}
    </form>
  )
}

function RunNowButton({ id }: { id: string }) {
  const [state, formAction] = useActionState(runRecurringNow, {})
  return (
    <form action={formAction} className="inline">
      <input type="hidden" name="id" value={id} />
      <ConfirmSubmit
        title="Draft invoice now?"
        tone="confirm"
        message="Create a draft invoice from this template right away — the schedule doesn't move. You can review and send it under Invoices."
        pendingText="Drafting…"
        className={`${btnSecondary} px-2.5! py-1! text-xs`}
      >
        Run now
      </ConfirmSubmit>
      {state.error && (
        <span role="alert" className="block text-xs font-medium text-danger">
          {state.error}
        </span>
      )}
      {state.ok && (
        <span role="status" className="block text-xs font-medium text-sprout-deep">
          {state.ok}
        </span>
      )}
    </form>
  )
}

export function RecurringManager({
  templates,
  clients,
  projects,
  rates = [],
}: {
  templates: Template[]
  clients: { id: string; name: string; currency?: string | null }[]
  projects: { id: string; name: string; clientId: string }[]
  rates?: RecurringRate[]
}) {
  const [editing, setEditing] = useState<Template | null | 'new'>(null)

  return (
    <>
      <PageHeader
        eyebrow="Invoices"
        title="Recurring invoices"
        description="Templates that draft an invoice on a schedule — review and send each one, or switch a template to auto-send."
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/invoices"
            className={`group shrink-0 ${btnSecondary} px-3.5! py-2! text-sm ${focus}`}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="text-ink-3 transition-transform group-hover:-translate-x-0.5 group-hover:text-ink"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
            Invoices
          </Link>
          {editing === null && (
            <button
              type="button"
              onClick={() => setEditing('new')}
              className={`${btnMango} ${focus}`}
            >
              New template
            </button>
          )}
        </div>
      </PageHeader>

      {editing !== null ? (
        <div className={`${card} mx-auto max-w-3xl p-6`}>
          <h2 className="mb-4 text-lg font-bold tracking-tight text-ink">
            {editing === 'new' ? 'New recurring invoice' : `Edit ${editing.label}`}
          </h2>
          <RecurringForm
            template={editing === 'new' ? undefined : editing}
            clients={clients}
            projects={projects}
            rates={rates}
            onSuccess={() => setEditing(null)}
            onCancel={() => setEditing(null)}
          />
        </div>
      ) : templates.length === 0 ? (
        <EmptyState
          title="No recurring templates yet"
          description="Set up a weekly or monthly template to automatically draft retainer invoices."
        >
          <button
            type="button"
            onClick={() => setEditing('new')}
            className={`mt-6 ${btnMango} ${focus}`}
          >
            New template
          </button>
        </EmptyState>
      ) : (
        <div className={`${card} overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className={tableHead}>
                <tr>
                  <th className={th}>Template</th>
                  <th className={th}>Client</th>
                  <th className={th}>Cadence</th>
                  <th className={th}>Next run</th>
                  <th className={`${th} text-right`}>Per invoice</th>
                  <th className={th}>Status</th>
                  <th className={th}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {templates.map((t) => (
                  <tr key={t.id} className={rowHover}>
                    <td className="px-5 py-3.5 font-medium text-ink">{t.label}</td>
                    <td className="px-5 py-3.5 text-ink-2">{t.clientName}</td>
                    <td className="px-5 py-3.5 capitalize text-ink-2">{t.cadence}</td>
                    <td className="px-5 py-3.5 whitespace-nowrap text-ink-2">
                      {formatDate(t.nextRunOn)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-medium tabular-nums text-ink">
                      {money(lineTotal(t.lines), t.clientCurrency)}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-chip px-2 py-0.5 text-meta font-semibold ${
                          t.status === 'active'
                            ? 'bg-sprout-wash text-sprout-deep'
                            : 'bg-canvas text-ink-3'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            t.status === 'active' ? 'bg-sprout' : 'bg-ink-4'
                          }`}
                        />
                        {t.status === 'active' ? 'Active' : 'Paused'}
                      </span>
                      {t.autoSend && (
                        <span className="ml-1.5 text-[11px] font-medium text-ink-3">auto-send</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditing(t)}
                          className={`${btnSecondary} px-2.5! py-1! text-xs`}
                        >
                          Edit
                        </button>
                        <RunNowButton id={t.id} />
                        <StatusToggle id={t.id} status={t.status} />
                        <ConfirmAction
                          action={deleteRecurringInvoice}
                          id={t.id}
                          message={`Delete "${t.label}"? Drafts it already created are kept.`}
                          className={`${btnDanger} px-2.5! py-1! text-xs`}
                        >
                          Delete
                        </ConfirmAction>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}
