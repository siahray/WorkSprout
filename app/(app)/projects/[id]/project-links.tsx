'use client'

import { useActionState } from 'react'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { addProjectLink, deleteProjectLink } from '../actions'
import { projectLinkLabel, type ProjectLink } from '@/lib/project-links'
import { alertError, alertOk, btnGhost, btnPrimary, card, input, focus } from '@/lib/ui'
import type { FormState } from '@/lib/validation'
import { SubmitButton } from '@/components/ui/submit-button'

function LinkRow({ link, projectId }: { link: ProjectLink; projectId: string }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="min-w-0 flex-1">
        <a
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          className={`block truncate text-sm font-medium text-sprout-deep hover:underline ${focus}`}
        >
          {projectLinkLabel(link.label, link.url)}
        </a>
        <span className="block truncate text-xs text-ink-3">{link.url}</span>
      </span>
      <ConfirmAction
        action={deleteProjectLink}
        id={link.id}
        extra={{ project_id: projectId }}
        message={`Remove “${projectLinkLabel(link.label, link.url)}”? Your client will no longer see it in their portal.`}
        confirmLabel="Remove"
        className={`${btnGhost} px-2.5! py-1! text-xs`}
      >
        Remove
      </ConfirmAction>
    </li>
  )
}

export function ProjectLinks({ projectId, links }: { projectId: string; links: ProjectLink[] }) {
  const [state, formAction] = useActionState<FormState, FormData>(addProjectLink, {})

  return (
    <section className={`${card} mt-8 p-5`}>
      <h2 className="text-lg font-bold tracking-tight">Links</h2>
      <p className="mt-1 text-sm text-ink-2">
        Share work-in-progress URLs — live previews, staging sites, repos — with your client through their portal.
      </p>

      <form action={formAction} className="mt-4 flex flex-wrap items-end gap-3">
        <input type="hidden" name="project_id" value={projectId} />
        <label className="min-w-40 flex-1">
          <span className="mb-1 block text-xs font-medium text-ink-2">Label (optional)</span>
          <input name="label" type="text" maxLength={120} placeholder="Staging site" className={input} />
        </label>
        <label className="min-w-52 flex-[2]">
          <span className="mb-1 block text-xs font-medium text-ink-2">URL</span>
          <input
            name="url"
            type="url"
            required
            maxLength={2000}
            placeholder="https://…"
            className={input}
          />
        </label>
        <SubmitButton pendingText="Adding…" className={btnPrimary}>
          Add link
        </SubmitButton>
      </form>

      {(state.error || state.ok) && (
        <p role={state.error ? 'alert' : undefined} className={`mt-3 text-sm ${state.error ? alertError : alertOk}`}>
          {state.error ?? state.ok}
        </p>
      )}

      {links.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {links.map((link) => (
            <LinkRow key={link.id} link={link} projectId={projectId} />
          ))}
        </ul>
      )}
    </section>
  )
}
