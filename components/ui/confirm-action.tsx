'use client'

import type { ReactNode } from 'react'
import { useActionState } from 'react'
import type { ConfirmTone } from './confirm-dialog'
import { ConfirmSubmit } from './confirm-submit'
import type { FormState } from '@/lib/validation'

export function ConfirmAction({
  action,
  id,
  message,
  title,
  pendingText,
  tone = 'destructive',
  children,
  className,
  errorClassName,
  okClassName,
  extra,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>
  id: string
  message: string
  title?: string
  pendingText?: string
  tone?: ConfirmTone
  children: ReactNode
  className?: string
  errorClassName?: string
  okClassName?: string
  extra?: Record<string, string>
}) {
  const [state, formAction] = useActionState(action, {})

  return (
    <form action={formAction} className="inline-flex flex-col items-start gap-1">
      <input type="hidden" name="id" value={id} />
      {extra &&
        Object.entries(extra).map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
      <ConfirmSubmit
        message={message}
        title={title}
        pendingText={pendingText}
        tone={tone}
        className={className}
      >
        {children}
      </ConfirmSubmit>
      {state.error && (
        <span role="alert" className={errorClassName ?? 'text-xs font-medium text-danger'}>
          {state.error}
        </span>
      )}
      {state.ok && okClassName && (
        <span role="status" className={okClassName}>
          {state.ok}
        </span>
      )}
    </form>
  )
}
