'use server'

import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { isUuid, optionalText, text, type FormState } from '@/lib/validation'

export async function addProjectRevision(_prev: FormState, formData: FormData): Promise<FormState> {
  const projectId = text(formData, 'project_id')
  const note = optionalText(formData, 'note')

  if (!isUuid(projectId)) return { error: 'That project could not be found.' }
  if (note && note.length > 500) return { error: 'Keep the note under 500 characters.' }

  const supabase = await createClient()
  const { data: open } = await supabase
    .from('project_revisions')
    .select('id')
    .eq('project_id', projectId)
    .eq('status', 'open')
    .limit(1)
    .maybeSingle()
  if (open) return { error: 'A revision round is already open. Close it before starting a new one.' }

  const { error } = await supabase.from('project_revisions').insert({
    project_id: projectId,
    note: note || null,
    status: 'open',
  })

  if (error) {
    logError('add project revision failed', { error })
    return { error: 'Could not open the revision round — please try again.' }
  }

  revalidatePath(`/projects/${projectId}`)
  revalidatePath('/portal')
  return { ok: 'Revision round opened.' }
}

export async function closeProjectRevision(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const projectId = optionalText(formData, 'project_id')
  if (!isUuid(id)) return { error: 'That revision could not be found.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('project_revisions')
    .update({ status: 'closed', closed_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'open')
    .select('project_id')
    .maybeSingle()

  if (error) {
    logError('close project revision failed', { error })
    return { error: 'Could not close the revision round — please try again.' }
  }
  if (!data) return { error: 'That revision round could not be found.' }

  revalidatePath(`/projects/${data.project_id}`)
  if (projectId && isUuid(projectId)) revalidatePath(`/projects/${projectId}`)
  revalidatePath('/portal')
  return { ok: 'Revision round closed.' }
}

export async function deleteProjectRevision(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const projectId = optionalText(formData, 'project_id')

  if (!isUuid(id)) return { error: 'That revision could not be found.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('project_revisions')
    .delete()
    .eq('id', id)
    .select('project_id')
    .maybeSingle()

  if (error) {
    logError('delete project revision failed', { error })
    return { error: 'Could not remove the revision — please try again.' }
  }
  if (!data) return { error: 'That revision could not be found.' }

  revalidatePath(`/projects/${data.project_id}`)
  if (projectId && isUuid(projectId)) revalidatePath(`/projects/${projectId}`)
  revalidatePath('/portal')
  return { ok: 'Revision removed.' }
}
