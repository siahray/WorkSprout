'use client'

import { useActionState, useState } from 'react'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { ConfirmSubmit } from '@/components/ui/confirm-submit'
import { RecurringForm, type RecurringDefaults } from './recurring-form'
import { deleteRecurringInvoice, setRecurringStatus } from './actions'
import { formatDate, peso } from '@/lib/format'
import { btnDanger, btnGhost, btnMango, card, focus, rowHover, tableHead, th } from '@/lib/ui'

type Template = RecurringDefaults & { clientName: string; status: string }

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
        className={`${btnGhost} px-2.5! py-1.5! text-xs`}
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

export function RecurringManager({
  templates,
  clients,
  projects,
}: {
  templates: Template[]
  clients: { id: string; name: string }[]
  projects: { id: string; name: string; clientId: string }[]
}) {
  const [editing, setEditing] = useState<Template | null | 'new'>(null)

  return (
    <div className="space-y-6">
      {templates.length > 0 && editing === null && (
        <div className="overflow-x-auto rounded-panel border border-line">
          <table className="w-full text-left text-sm">
            <thead className={tableHead}>
              <tr>
                <th className={th}>Template</th>
                <th className={th}>Client</th>
                <th className={th}>Cadence</th>
                <th className={th}>Next run</th>
                <th className={th}>Per invoice</th>
                <th className={th}>Status</th>
                <th className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {templates.map((t) => (
                <tr key={t.id} className={rowHover}>
                  <td className="px-5 py-3 font-medium">{t.label}</td>
                  <td className="px-5 py-3 text-ink-2">{t.clientName}</td>
                  <td className="px-5 py-3 text-ink-2 capitalize">{t.cadence}</td>
                  <td className="px-5 py-3 whitespace-nowrap text-ink-2">{formatDate(t.nextRunOn)}</td>
                  <td className="px-5 py-3 tabular-nums">{peso(lineTotal(t.lines))}</td>
                  <td className="px-5 py-3">
                    <span
                      className={`rounded-chip px-2 py-0.5 text-meta font-semibold ${
                        t.status === 'active' ? 'bg-sprout-wash text-sprout-deep' : 'bg-canvas text-ink-3'
                      }`}
                    >
                      {t.status === 'active' ? 'Active' : 'Paused'}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setEditing(t)} className={`${btnGhost} px-2.5! py-1.5! text-xs`}>
                        Edit
                      </button>
                      <StatusToggle id={t.id} status={t.status} />
                      <ConfirmAction
                        action={deleteRecurringInvoice}
                        id={t.id}
                        message={`Delete "${t.label}"? Drafts it already created are kept.`}
                        className={`${btnDanger} px-2.5! py-1.5! text-xs`}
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
      )}

      {editing === null ? (
        <div className={`${card} p-5`}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold tracking-tight">Recurring invoices</h3>
              <p className="mt-1 text-small text-ink-3">
                Templates draft an invoice automatically — sending always stays manual.
              </p>
            </div>
            <button type="button" onClick={() => setEditing('new')} className={`${btnMango} ${focus}`}>
              New template
            </button>
          </div>
        </div>
      ) : (
        <div className={`${card} p-5`}>
          <h3 className="mb-4 text-lg font-bold tracking-tight">
            {editing === 'new' ? 'New recurring invoice' : `Edit ${editing.label}`}
          </h3>
          <RecurringForm
            template={editing === 'new' ? undefined : editing}
            clients={clients}
            projects={projects}
            onSuccess={() => setEditing(null)}
            onCancel={() => setEditing(null)}
          />
        </div>
      )}
    </div>
  )
}
