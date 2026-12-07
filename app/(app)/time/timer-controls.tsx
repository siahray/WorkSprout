'use client'

import { useEffect, useState, useTransition } from 'react'
import { pauseTimer, resumeTimer, startTimer, stopTimer } from './actions'
import { StopTimerDialog } from '@/components/stop-timer-dialog'
import { alertError, btnMango, btnPrimary, btnSecondary, card, focus, input } from '@/lib/ui'
import { display } from '@/lib/fonts'
import { formatElapsed, timerElapsedSeconds, type RunningTimer } from '@/lib/timer'

export type ProjectOption = {
  id: string
  name: string
  clientName: string | null
  tasks: { id: string; title: string; phaseName: string | null }[]
}

export type ActiveTimer = RunningTimer

export function StartTimer({
  projects,
  initialProjectId,
  hasRunning,
  emptyMessage,
  bare = false,
}: {
  projects: ProjectOption[]
  initialProjectId?: string
  hasRunning: boolean
  emptyMessage?: string
  bare?: boolean
}) {
  const withTasks = projects.filter((p) => p.tasks.length > 0)
  const first = withTasks.find((p) => p.id === initialProjectId) ?? withTasks[0]

  const [projectId, setProjectId] = useState(first?.id ?? '')
  const [taskId, setTaskId] = useState(first?.tasks[0]?.id ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const tasks = projects.find((p) => p.id === projectId)?.tasks ?? []

  if (withTasks.length === 0) {
    return (
      <div
        className={
          bare
            ? 'rounded-control bg-canvas p-5 text-sm text-ink-2'
            : `${card} p-6 text-sm text-ink-2`
        }
      >
        {emptyMessage ?? 'Add a project and an open task, then you can start tracking time here.'}
      </div>
    )
  }

  if (hasRunning) {
    return (
      <div
        className={
          bare
            ? 'rounded-control bg-canvas p-5 text-sm text-ink-2'
            : `${card} p-6 text-sm text-ink-2`
        }
      >
        A timer is already running. Pause or stop it above to start a new one.
      </div>
    )
  }

  function changeProject(id: string) {
    setProjectId(id)
    setTaskId(projects.find((p) => p.id === id)?.tasks[0]?.id ?? '')
    setError(null)
  }

  function submit() {
    if (!taskId) {
      setError('Choose a task first.')
      return
    }
    setError(null)
    startTransition(async () => {
      const result = await startTimer(taskId)
      if (result.error) setError(result.error)
    })
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
      className="space-y-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5">
          <span className="text-xs font-medium text-ink-2">Project</span>
          <select
            value={projectId}
            onChange={(event) => changeProject(event.target.value)}
            className={input}
          >
            {withTasks.map((p) => (
              <option key={p.id} value={p.id}>
                {p.clientName ? `${p.clientName} · ` : ''}
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="text-xs font-medium text-ink-2">Task</span>
          <select
            value={taskId}
            onChange={(event) => setTaskId(event.target.value)}
            disabled={tasks.length === 0}
            className={input}
          >
            {tasks.length === 0 ? (
              <option value="">No tasks in this project</option>
            ) : (
              tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.phaseName ? `${t.phaseName} · ` : ''}
                  {t.title}
                </option>
              ))
            )}
          </select>
        </label>
      </div>

      {error && <p role="alert" className={alertError}>{error}</p>}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending || !taskId} className={`${btnMango} ${focus}`}>
          {pending ? 'Starting…' : 'Start Timer'}
        </button>
      </div>
    </form>
  )
}

export function RunningTimerCard({ active }: { active: ActiveTimer }) {
  const [now, setNow] = useState(() => Date.now())
  const [pending, startTransition] = useTransition()
  const [confirmStop, setConfirmStop] = useState(false)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const paused = active.pausedAt != null
  const elapsed = formatElapsed(timerElapsedSeconds(active, now))

  function run(action: () => Promise<{ error?: string } | void>) {
    startTransition(async () => {
      await action()
    })
  }

  return (
    <div
      className={`${card} relative overflow-hidden p-6 ${
        paused ? 'border-mango/50' : 'border-sprout/40'
      }`}
    >
      <span
        className={`absolute inset-x-0 top-0 h-1 ${paused ? 'bg-mango' : 'bg-sprout'}`}
        aria-hidden="true"
      />
      <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <span
            className={`inline-flex items-center gap-2 text-meta font-medium ${
              paused ? 'text-mango-deep' : 'text-sprout-deep'
            }`}
          >
            <span className="relative flex h-2 w-2">
              {!paused && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sprout opacity-60" />
              )}
              <span
                className={`relative inline-flex h-2 w-2 rounded-full ${paused ? 'bg-mango' : 'bg-sprout'}`}
              />
            </span>
            {paused ? 'Paused' : 'Running now'}
          </span>
          <p className="mt-2 truncate font-semibold text-ink">{active.label}</p>
          <p
            suppressHydrationWarning
            className={`${display.className} mt-3 text-4xl font-extrabold leading-none tabular-nums sm:text-5xl ${
              paused ? 'text-mango-deep' : 'text-sprout-deep'
            }`}
          >
            {elapsed}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => (paused ? resumeTimer(active.id) : pauseTimer(active.id)))}
            className={`${btnSecondary} ${focus}`}
          >
            {pending ? 'Working…' : paused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => setConfirmStop(true)}
            className={`${btnPrimary} ${focus}`}
          >
            {pending ? 'Stopping…' : 'Stop & Save'}
          </button>
          <StopTimerDialog
            open={confirmStop}
            onOpenChange={setConfirmStop}
            label={active.label}
            elapsed={elapsed}
            onConfirm={() => {
              setConfirmStop(false)
              run(() => stopTimer(active.id))
            }}
          />
        </div>
      </div>
    </div>
  )
}
