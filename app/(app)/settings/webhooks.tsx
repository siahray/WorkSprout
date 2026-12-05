'use client'

import { useActionState, useState, useTransition } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  setWebhookEndpointActive,
  type WebhookFormState,
} from './actions'
import { alertError, alertOk, btnDanger, btnGhost, input, label as labelCls, rowHover, th, tableHead } from '@/lib/ui'
import { formatWebhookEvent, WEBHOOK_EVENT_GROUPS } from '@/lib/webhooks'

export type WebhookEndpointRow = {
  id: string
  url: string
  events: string[]
  active: boolean
  createdAt: string
}

export type WebhookDeliveryRow = {
  id: string
  eventType: string | null
  status: string
  attempts: number
  lastError: string | null
  createdAt: string
  endpointUrl: string
}

function CopyableSecret({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 overflow-x-auto rounded-control bg-ink px-3 py-2 font-mono text-xs text-white">
        {value}
      </code>
      <button type="button" onClick={copy} className={btnGhost}>
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

function EndpointToggle({ id, url, active }: { id: string; url: string; active: boolean }) {
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => setOpen(true)}
        className={`${btnGhost} px-2.5! py-1.5! text-xs disabled:opacity-60`}
      >
        {active ? 'Pause' : 'Resume'}
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={active ? 'Pause endpoint?' : 'Resume endpoint?'}
        tone="confirm"
        message={
          active
            ? `Events will stop being delivered to ${url}. You can resume at any time.`
            : `Events will be delivered to ${url} again, including anything queued while paused.`
        }
        confirmLabel={active ? 'Pause' : 'Resume'}
        onConfirm={() => {
          setOpen(false)
          startTransition(async () => {
            await setWebhookEndpointActive(id, !active)
          })
        }}
      />
    </>
  )
}

export function WebhooksCard({
  endpoints,
  deliveries,
}: {
  endpoints: WebhookEndpointRow[]
  deliveries: WebhookDeliveryRow[]
}) {
  const [allEvents, setAllEvents] = useState(true)
  const [selectedEvents, setSelectedEvents] = useState<string[]>([])

  const [state, action, pending] = useActionState<WebhookFormState, FormData>(
    async (prev, formData) => {
      const result = await createWebhookEndpoint(prev, formData)
      if (result.ok) {
        setAllEvents(true)
        setSelectedEvents([])
      }
      return result
    },
    {},
  )

  function toggleAllEvents(checked: boolean) {
    setAllEvents(checked)
    if (checked) setSelectedEvents([])
  }

  function toggleEvent(value: string) {
    if (allEvents) {
      setAllEvents(false)
      setSelectedEvents([value])
      return
    }
    setSelectedEvents((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-bold tracking-tight">Webhooks</h3>
        <p className="mt-1 text-sm text-ink-2">
          Push events to your own HTTPS endpoint instead of polling. Each POST carries the event as
          JSON plus an{' '}
          <code className="rounded bg-ink/5 px-1 py-0.5 font-mono text-xs">
            X-WorkSprout-Signature
          </code>{' '}
          HMAC you verify with the signing secret. Failed deliveries retry with backoff, then stop.
        </p>
      </div>

      {state.createdSecret && (
        <div className="space-y-2 rounded-control border border-sprout/30 bg-sprout/5 p-4">
          <p className="text-sm font-semibold text-sprout-deep">
            Signing secret for {state.createdUrl} — copy it now
          </p>
          <CopyableSecret value={state.createdSecret} />
          <p className="text-xs text-ink-2">
            Verify signatures as <code className="font-mono">sha256=&lt;hmac&gt;</code> of the raw
            request body. The secret is stored so deliveries can be signed, but it is only shown
            once here.
          </p>
        </div>
      )}

      <form action={action} aria-busy={pending} className="space-y-4">
        <Field
          label="Endpoint URL"
          htmlFor="webhook_url"
          hint="Must be HTTPS and publicly reachable — private addresses are refused."
        >
          <input
            id="webhook_url"
            name="url"
            type="url"
            placeholder="https://n8n.example.com/webhook/worksprout"
            className={input}
          />
        </Field>
        <fieldset className="space-y-3">
          <legend className={labelCls}>Events to send</legend>

          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              name="all_events"
              checked={allEvents}
              onChange={(event) => toggleAllEvents(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-ink-4 accent-ink text-sprout focus:ring-sprout"
            />
            <span>
              <span className="font-medium text-ink">All events</span>
              <span className="block text-xs text-ink-3">
                Send every activity update, or uncheck to choose specific events below.
              </span>
            </span>
          </label>

          <div className="grid gap-4 rounded-control border border-line bg-canvas/50 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {WEBHOOK_EVENT_GROUPS.map((group) => (
              <div key={group.label} className="space-y-2">
                <p className="text-xs font-semibold text-ink-2">{group.label}</p>
                <div className="space-y-1.5">
                  {group.events.map((ev) => {
                    const checked = !allEvents && selectedEvents.includes(ev.value)
                    return (
                      <label
                        key={ev.value}
                        className={`flex items-start gap-2 text-sm ${
                          allEvents ? 'text-ink-3' : 'text-ink'
                        }`}
                      >
                        <input
                          type="checkbox"
                          name="events"
                          value={ev.value}
                          checked={checked}
                          onChange={() => toggleEvent(ev.value)}
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-ink-4 accent-ink text-sprout focus:ring-sprout"
                        />
                        <span>{ev.label}</span>
                      </label>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </fieldset>

        {state.error && (
          <p role="alert" className={alertError}>
            {state.error}
          </p>
        )}
        {state.ok && !state.createdSecret && <p className={alertOk}>{state.ok}</p>}

        <SubmitButton pendingText="Adding…">Add endpoint</SubmitButton>
      </form>

      {endpoints.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className={tableHead}>
              <tr>
                <th scope="col" className={th}>URL</th>
                <th scope="col" className={th}>Events</th>
                <th scope="col" className={th}>Status</th>
                <th scope="col" className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {endpoints.map((endpoint) => (
                <tr key={endpoint.id} className={rowHover}>
                  <td className="max-w-0 px-5 py-3">
                    <span className="block truncate font-mono text-xs" title={endpoint.url}>
                      {endpoint.url}
                    </span>
                    <span className="text-xs text-ink-3">Added {endpoint.createdAt}</span>
                  </td>
                  <td
                    className="px-5 py-3 text-ink-2"
                    title={endpoint.events.length ? endpoint.events.join(', ') : undefined}
                  >
                    {endpoint.events.length ? endpoint.events.map(formatWebhookEvent).join(', ') : 'All events'}
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={`rounded-chip px-2 py-0.5 text-meta font-semibold ${
                        endpoint.active ? 'bg-sprout-wash text-sprout-deep' : 'bg-canvas text-ink-3'
                      }`}
                    >
                      {endpoint.active ? 'Active' : 'Paused'}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex justify-end gap-2">
                      <EndpointToggle id={endpoint.id} url={endpoint.url} active={endpoint.active} />
                      <ConfirmAction
                        action={deleteWebhookEndpoint}
                        id={endpoint.id}
                        message={`Remove ${endpoint.url}? Pending deliveries for it are dropped.`}
                        className={`${btnDanger} px-2.5! py-1.5! text-xs`}
                      >
                        Remove
                      </ConfirmAction>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {deliveries.length > 0 && (
        <div>
          <h4 className="mb-2 text-sm font-semibold text-ink-2">Recent deliveries</h4>
          <div className="overflow-x-auto rounded-panel border border-line">
            <table className="w-full text-left text-sm">
              <thead className={tableHead}>
                <tr>
                  <th scope="col" className={th}>Event</th>
                  <th scope="col" className={th}>Endpoint</th>
                  <th scope="col" className={th}>Status</th>
                  <th scope="col" className={th}>Tries</th>
                  <th scope="col" className={th}>When</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {deliveries.map((delivery) => (
                  <tr key={delivery.id} className={rowHover}>
                    <td className="px-5 py-3 text-ink" title={delivery.eventType ?? undefined}>
                      {delivery.eventType ? formatWebhookEvent(delivery.eventType) : '—'}
                    </td>
                    <td className="max-w-0 px-5 py-3">
                      <span className="block truncate font-mono text-xs text-ink-2" title={delivery.endpointUrl}>
                        {delivery.endpointUrl}
                      </span>
                      {delivery.lastError && (
                        <span className="text-xs text-danger" title={delivery.lastError}>
                          {delivery.lastError}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`rounded-chip px-2 py-0.5 text-meta font-semibold ${
                          delivery.status === 'delivered'
                            ? 'bg-sprout-wash text-sprout-deep'
                            : delivery.status === 'failed'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-mango-wash text-mango-deep'
                        }`}
                      >
                        {delivery.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 tabular-nums text-ink-2">{delivery.attempts}</td>
                    <td className="px-5 py-3 whitespace-nowrap text-ink-2">{delivery.createdAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
