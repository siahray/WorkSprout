import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { ProjectForm } from '../../project-form'
import { updateProject } from '../../actions'

export const metadata: Metadata = {
  title: 'Edit Project · WorkSprout',
}

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const { data: project } = await supabase
    .from('projects')
    .select('id, client_id, name, description, status, hourly_rate, fixed_rate, service_rate_id, revisions_included, inclusions')
    .eq('id', id)
    .maybeSingle()

  if (!project) notFound()

  // Archived clients are hidden from pickers, but this project's own client
  // must stay selectable so the form never silently repoints it.
  const [{ data: clients }, { data: rates }] = await Promise.all([
    supabase
      .from('clients')
      .select('id, name')
      .or(`archived_at.is.null,id.eq.${project.client_id}`)
      .order('name', { ascending: true }),
    supabase
      .from('service_rates')
      .select('id, name, unit, unit_rate, currency, inclusions, revisions_included')
      .order('created_at', { ascending: true }),
  ])

  return (
    <>
      <PageHeader title="Edit Project" description="Update details, status, and billing." />
      <ProjectForm
        action={updateProject}
        clients={clients ?? []}
        rates={rates ?? []}
        defaults={project}
        submitLabel="Save Changes"
        cancelHref={`/projects/${id}`}
      />
    </>
  )
}
