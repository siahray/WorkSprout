import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { DiscardBackLink } from '@/components/ui/discard-changes'
import { EmptyState } from '@/components/ui/empty-state'
import { ProjectForm } from '../project-form'
import { createProject } from '../actions'
import { isUuid } from '@/lib/validation'

export const metadata: Metadata = {
  title: 'New Project · WorkSprout',
}

export default async function NewProjectPage({
  searchParams,
}: {
  searchParams: Promise<{ client_id?: string; template_id?: string }>
}) {
  const { client_id, template_id } = await searchParams
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) redirect('/login')

  // Deep links preselect a client. Keep that one even if it has since been
  // archived, so the form shows who it is — createProject refuses archived
  // clients with a clear message rather than silently falling back to another.
  const preselect = typeof client_id === 'string' && isUuid(client_id) ? client_id : null
  const templateId = typeof template_id === 'string' && isUuid(template_id) ? template_id : null

  const clientQuery = supabase.from('clients').select('id, name').is('deleted_at', null).order('name', { ascending: true })
  const [{ data: clients }, { data: template }, { data: rates }] = await Promise.all([
    preselect
      ? clientQuery.or(`archived_at.is.null,id.eq.${preselect}`)
      : clientQuery.is('archived_at', null),
    templateId
      ? supabase
          .from('project_templates')
          .select('name, description, hourly_rate, fixed_rate')
          .eq('id', templateId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from('service_rates')
      .select('id, name, unit, unit_rate, currency, inclusions, revisions_included')
      .order('created_at', { ascending: true }),
  ])

  if (!clients || clients.length === 0) {
    return (
      <>
        <PageHeader
          back={<DiscardBackLink href="/projects" label="Projects" />}
          title="New Project"
          description="Projects group tasks, time, and invoices under a client."
        />
        <EmptyState
          title="Add a client first"
          description="Every project belongs to a client. Create one, then come back to add the project."
          actionHref="/clients/new"
          actionLabel="Add a client"
        />
      </>
    )
  }

  return (
    <>
      <PageHeader
        back={<DiscardBackLink href="/projects" label="Projects" />}
        title={template ? `New Project from “${template.name}”` : 'New Project'}
        description={
          template
            ? 'The template filled in the name, description, and rates — pick the client and adjust anything.'
            : 'Projects group tasks, time, and invoices under a client.'
        }
      />
      <ProjectForm
        action={createProject}
        clients={clients}
        rates={rates ?? []}
        defaults={{
          client_id: preselect ?? undefined,
          name: template?.name ?? undefined,
          description: template?.description ?? undefined,
          hourly_rate: template?.hourly_rate ?? undefined,
          fixed_rate: template?.fixed_rate ?? undefined,
        }}
        submitLabel="Create Project"
        cancelHref="/projects"
      />
    </>
  )
}
