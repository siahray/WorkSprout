import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { StatusBadge } from '@/components/ui/status-badge'
import { EmptyState } from '@/components/ui/empty-state'
import { ListSearch } from '@/components/ui/list-search'
import { ProgressBar } from '@/components/ui/progress-bar'
import { listHref } from '@/lib/pagination'
import { sanitizeSearch } from '@/lib/search'
import { money } from '@/lib/format'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { deleteProjectTemplate, restoreDeletedProject } from './actions'
import { btnPrimary, btnSecondary, btnGhost, card, focus, tableHead, th, rowHover } from '@/lib/ui'
import { display } from '@/lib/fonts'

export const metadata: Metadata = {
  title: 'Projects · WorkSprout',
}

type ProjectRow = {
  id: string
  name: string
  status: string | null
  hourly_rate: number | string | null
  fixed_rate: number | string | null
  client: { name: string; currency: string | null } | null
}

type TaskCountRow = {
  project_id: string
  status: string | null
}

type TaskStats = {
  total: number
  done: number
  inProgress: number
}

const STAGE_FILTERS = [
  { key: 'all', label: 'All', activeClass: 'border-ink bg-ink text-white' },
  { key: 'ongoing', label: 'Ongoing', activeClass: 'border-mango/50 bg-mango-wash text-mango-deep' },
  { key: 'not_started', label: 'Not Yet Started', activeClass: 'border-line-strong bg-canvas text-ink' },
  { key: 'finished', label: 'Finished', activeClass: 'border-sprout/40 bg-sprout-wash text-sprout-deep' },
] as const

type StageFilterKey = (typeof STAGE_FILTERS)[number]['key']

function parseStageFilter(raw: string | undefined): StageFilterKey | undefined {
  if (!raw) return undefined
  const match = STAGE_FILTERS.find((item) => item.key === raw && item.key !== 'all')
  return match?.key
}

function projectStage(project: ProjectRow, stats: TaskStats | undefined): Exclude<StageFilterKey, 'all'> | 'archived' {
  const total = stats?.total ?? 0
  const done = stats?.done ?? 0
  const inProgress = stats?.inProgress ?? 0
  if (project.status === 'completed' || (total > 0 && done === total)) return 'finished'
  if (project.status === 'archived') return 'archived'
  if (done === 0 && inProgress === 0) return 'not_started'
  return 'ongoing'
}

function rateLabel(p: ProjectRow): string {
  const currency = p.client?.currency ?? 'PHP'
  const parts = []
  if (p.hourly_rate != null) parts.push(`${money(p.hourly_rate, currency)}/hr`)
  if (p.fixed_rate != null) parts.push(`${money(p.fixed_rate, currency)} fixed`)
  return parts.length ? parts.join(' · ') : 'No rate'
}

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; stage?: string; deleted?: string }>
}) {
  const { q: rawQ, stage: rawStage, deleted } = await searchParams
  const q = sanitizeSearch(rawQ)
  const stageFilter = parseStageFilter(rawStage)
  const showDeleted = deleted === '1'

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const projectQuery = supabase
    .from('projects')
    .select('id, name, status, hourly_rate, fixed_rate, deleted_at, client:clients(name, currency)')
    .order('created_at', { ascending: false })
  const [{ data }, { count: deletedCount }, { data: tasksData }, { data: templatesData }] = await Promise.all([
    showDeleted ? projectQuery.not('deleted_at', 'is', null) : projectQuery.is('deleted_at', null),
    supabase.from('projects').select('id', { count: 'exact', head: true }).not('deleted_at', 'is', null),
    supabase.from('tasks').select('project_id, status'),
    supabase
      .from('project_templates')
      .select('id, name, description, hourly_rate, fixed_rate')
      .order('created_at', { ascending: false }),
  ])

  const tasksByProject = new Map<string, TaskStats>()
  for (const task of (tasksData ?? []) as TaskCountRow[]) {
    const stats = tasksByProject.get(task.project_id) ?? { total: 0, done: 0, inProgress: 0 }
    stats.total += 1
    if (task.status === 'done') stats.done += 1
    else if (task.status === 'in_progress') stats.inProgress += 1
    tasksByProject.set(task.project_id, stats)
  }

  const allProjects = (data ?? []) as unknown as ProjectRow[]
  const templates = (templatesData ?? []) as {
    id: string
    name: string
    description: string | null
    hourly_rate: number | string | null
    fixed_rate: number | string | null
  }[]
  const needle = q.toLowerCase()
  const projects = allProjects.filter((p) => {
    if (needle) {
      const matchesText =
        p.name.toLowerCase().includes(needle) ||
        (p.client?.name ?? '').toLowerCase().includes(needle)
      if (!matchesText) return false
    }
    if (stageFilter && projectStage(p, tasksByProject.get(p.id)) !== stageFilter) {
      return false
    }
    return true
  })

  const hasFilters = q !== '' || Boolean(stageFilter)
  const showControls = allProjects.length > 0 || hasFilters

  return (
    <>
      <PageHeader
        title="Projects"
        description={
          showDeleted
            ? 'Deleted projects stay here for 30 days, then they\'re removed for good.'
            : 'Group tasks, tracked time, and invoices under a client.'
        }
      >
        {showDeleted ? (
          <Link href="/projects" className={`${btnSecondary} ${focus}`}>
            Active projects
          </Link>
        ) : (
          (deletedCount ?? 0) > 0 && (
            <Link href="/projects?deleted=1" className={`${btnSecondary} ${focus}`}>
              Recently deleted ({deletedCount})
            </Link>
          )
        )}
        {!showDeleted && (
          <Link href="/projects/new" className={`${btnPrimary} ${focus}`}>
            New Project
          </Link>
        )}
      </PageHeader>

      {showControls && (
        <div className="space-y-3">
          <ListSearch
            action="/projects"
            q={q}
            placeholder="Project or client"
            extraParams={{ stage: stageFilter }}
          />
          <div className="flex flex-wrap items-center gap-2">
            {STAGE_FILTERS.map((item) => {
              const active = item.key === 'all' ? !stageFilter : stageFilter === item.key
              const href = listHref(
                '/projects',
                { q, stage: item.key === 'all' ? undefined : item.key },
                1,
              )
              return (
                <Link
                  key={item.key}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${focus} ${
                    active
                      ? item.activeClass
                      : 'border-line bg-panel text-ink-2 hover:border-line-strong hover:bg-canvas hover:text-ink'
                  }`}
                >
                  {item.label}
                </Link>
              )
            })}
          </div>
        </div>
      )}

      <div className={showControls ? 'mt-4' : undefined}>
        {projects.length === 0 ? (
          hasFilters ? (
            <EmptyState
              title="No projects match"
              description={
                q
                  ? `Nothing here matches “${q}”. Try a different project, client name, or filter.`
                  : 'No projects match that filter yet.'
              }
            >
              <Link href="/projects" className={`mt-6 ${btnSecondary} ${focus}`}>
                Reset filters
              </Link>
            </EmptyState>
          ) : (
            <EmptyState
              title="No projects yet"
              description="Projects group the work you do for a client and set how it is billed."
              actionHref="/projects/new"
              actionLabel="Create a project"
            />
          )
        ) : (
          <div className={`${card} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className={tableHead}>
                  <tr>
                    <th className={th}>Project</th>
                    <th className={th}>Client</th>
                    <th className={th}>{showDeleted ? 'Deleted' : 'Progress'}</th>
                    <th className={th}>Rate</th>
                    <th className={th}>{showDeleted ? '' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {projects.map((p) => (
                    <tr key={p.id} className={rowHover}>
                      <td className="px-5 py-3.5">
                        <Link href={`/projects/${p.id}`} className={`font-semibold text-sprout-deep hover:underline ${focus}`}>
                          {p.name}
                        </Link>
                      </td>
                      <td className="px-5 py-3.5 text-ink-2">{p.client?.name ?? '—'}</td>
                      <td className="px-5 py-3.5">
                        <ProgressBar
                          done={tasksByProject.get(p.id)?.done ?? 0}
                          total={tasksByProject.get(p.id)?.total ?? 0}
                          className="w-36"
                        />
                      </td>
                      <td className="px-5 py-3.5 tabular-nums text-ink-2">{rateLabel(p)}</td>
                      <td className="px-5 py-3.5">
                        {showDeleted ? (
                          <ConfirmAction
                            action={restoreDeletedProject}
                            id={p.id}
                            tone="confirm"
                            title="Restore project?"
                            confirmLabel="Restore"
                            message={`Restore ${p.name}? It'll be back in your projects.`}
                            className={`${btnGhost} px-2.5! py-1.5! text-xs text-sprout-deep`}
                          >
                            Restore
                          </ConfirmAction>
                        ) : (
                          <StatusBadge status={p.status ?? 'active'} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {templates.length > 0 && (
        <section className="mt-10">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <p className="text-meta font-medium text-sprout-deep">Reusable</p>
              <h2 className={`${display.className} mt-1 text-xl font-extrabold tracking-tight`}>
                Project templates
              </h2>
            </div>
            <p className="text-xs text-ink-3">Save a project as a template from its page.</p>
          </div>
          <div className={`${card} divide-y divide-line`}>
            {templates.map((template) => {
              const rateParts = [
                template.hourly_rate != null
                  ? `${Number(template.hourly_rate).toLocaleString('en-PH')}/hr`
                  : null,
                template.fixed_rate != null
                  ? `${Number(template.fixed_rate).toLocaleString('en-PH')} fixed`
                  : null,
              ].filter(Boolean)
              return (
                <div key={template.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <p className="font-medium text-ink">{template.name}</p>
                    {template.description && (
                      <p className="mt-0.5 truncate text-xs text-ink-3">{template.description}</p>
                    )}
                    {rateParts.length > 0 && (
                      <p className="mt-0.5 text-xs tabular-nums text-ink-3">{rateParts.join(' · ')}</p>
                    )}
                  </div>
                  <span className="flex items-center gap-2">
                    <Link
                      href={`/projects/new?template_id=${template.id}`}
                      className={`${btnSecondary} ${focus} px-3! py-1.5! text-xs`}
                    >
                      Use Template
                    </Link>
                    <ConfirmAction
                      action={deleteProjectTemplate}
                      id={template.id}
                      tone="confirm"
                      message={`Delete the "${template.name}" template? Projects already created from it are not affected.`}
                      className={`${btnGhost} px-2.5! py-1.5! text-xs`}
                    >
                      Delete
                    </ConfirmAction>
                  </span>
                </div>
              )
            })}
          </div>
        </section>
      )}
    </>
  )
}
