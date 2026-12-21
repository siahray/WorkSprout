'use server'

import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { attachmentPathsForParent, removeAttachmentObjects } from '@/lib/attachments-server'
import { isExpenseCadence, isExpenseCategory } from '@/lib/expenses'
import { isCurrency } from '@/lib/currency'
import { advanceCadence } from '@/lib/automations/shared'
import { round2 } from '@/lib/tax'
import { isUuid, money, optionalText, text, type FormState } from '@/lib/validation'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export async function createExpense(_prev: FormState, formData: FormData): Promise<FormState> {
  const description = text(formData, 'description')
  const category = text(formData, 'category')
  const projectId = optionalText(formData, 'project_id')
  const spentOn = text(formData, 'spent_on')
  const note = optionalText(formData, 'note')
  const amount = money(formData, 'amount')
  const currency = optionalText(formData, 'currency')
  const recurring = formData.get('recurring') === 'on'
  const cadenceRaw = optionalText(formData, 'recurring_cadence')
  const cadence = isExpenseCadence(cadenceRaw) ? cadenceRaw : null

  if (!description) return { error: 'Describe the expense.' }
  if (!isExpenseCategory(category)) return { error: 'Choose a category.' }
  if (currency && !isCurrency(currency)) return { error: 'Choose a valid currency.' }
  if (projectId && !isUuid(projectId)) return { error: 'That project could not be found.' }
  if (!DATE_RE.test(spentOn)) return { error: 'Enter a valid date.' }
  if (amount === null || amount <= 0) return { error: 'Enter an amount greater than zero.' }
  if (recurring && !cadence) return { error: 'Choose a repeat interval.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  if (projectId) {
    const { data: project } = await supabase.from('projects').select('id').eq('id', projectId).is('deleted_at', null).maybeSingle()
    if (!project) return { error: 'That project could not be found.' }
  }

  const { error } = await supabase.from('expenses').insert({
    user_id: userId,
    project_id: projectId || null,
    category,
    description,
    amount: round2(amount),
    currency: currency ? currency.toUpperCase() : undefined,
    spent_on: spentOn,
    note: note || null,
    // This row is the first occurrence; the job clones it forward from
    // recurring_next_on, one cadence step after spent_on.
    recurring,
    recurring_cadence: recurring ? cadence : null,
    recurring_next_on: recurring && cadence ? advanceCadence(spentOn, cadence) : null,
  })

  if (error) {
    logError('create expense failed', { error })
    return { error: 'Could not save the expense — please try again.' }
  }

  revalidatePath('/expenses')
  revalidatePath('/dashboard')
  return { ok: 'Expense added.' }
}

export async function updateExpense(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const description = text(formData, 'description')
  const category = text(formData, 'category')
  const projectId = optionalText(formData, 'project_id')
  const spentOn = text(formData, 'spent_on')
  const note = optionalText(formData, 'note')
  const amount = money(formData, 'amount')
  const currency = optionalText(formData, 'currency')
  const recurring = formData.get('recurring') === 'on'
  const cadenceRaw = optionalText(formData, 'recurring_cadence')
  const cadence = isExpenseCadence(cadenceRaw) ? cadenceRaw : null

  if (!isUuid(id)) return { error: 'That expense could not be found.' }
  if (!description) return { error: 'Describe the expense.' }
  if (!isExpenseCategory(category)) return { error: 'Choose a category.' }
  if (currency && !isCurrency(currency)) return { error: 'Choose a valid currency.' }
  if (projectId && !isUuid(projectId)) return { error: 'That project could not be found.' }
  if (!DATE_RE.test(spentOn)) return { error: 'Enter a valid date.' }
  if (amount === null || amount <= 0) return { error: 'Enter an amount greater than zero.' }
  if (recurring && !cadence) return { error: 'Choose a repeat interval.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  if (projectId) {
    const { data: project } = await supabase.from('projects').select('id').eq('id', projectId).is('deleted_at', null).maybeSingle()
    if (!project) return { error: 'That project could not be found.' }
  }

  // The schedule anchor survives edits: keeping "recurring" checked must not
  // push the next run out a whole cadence just because the amount changed.
  const { data: existingData } = await supabase
    .from('expenses')
    .select('recurring, recurring_next_on')
    .eq('id', id)
    .maybeSingle()
  const existing = existingData as { recurring: boolean; recurring_next_on: string | null } | null

  const recurringFields = recurring
    ? {
        recurring: true,
        recurring_cadence: cadence,
        recurring_next_on:
          existing?.recurring && existing.recurring_next_on
            ? existing.recurring_next_on
            : advanceCadence(spentOn, cadence as 'weekly' | 'monthly' | 'yearly'),
      }
    : { recurring: false, recurring_cadence: null, recurring_next_on: null }

  // `.select()` distinguishes "not found / not yours" from a successful update,
  // which an update without it cannot: both return no error.
  const { data: updated, error } = await supabase
    .from('expenses')
    .update({
      project_id: projectId || null,
      category,
      description,
      amount: round2(amount),
      currency: currency ? currency.toUpperCase() : undefined,
      spent_on: spentOn,
      note: note || null,
      ...recurringFields,
    })
    .eq('id', id)
    .select('id')
    .maybeSingle()

  if (error) {
    logError('update expense failed', { error })
    return { error: 'Could not save the expense — please try again.' }
  }
  if (!updated) return { error: 'That expense could not be found.' }

  revalidatePath('/expenses')
  revalidatePath('/dashboard')
  return { ok: 'Expense updated.' }
}

export async function deleteExpense(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That expense could not be found.' }

  const supabase = await createClient()

  // Remove Storage objects before the cascading delete drops their metadata rows.
  await removeAttachmentObjects(supabase, await attachmentPathsForParent(supabase, { expense_id: id }))

  const { error } = await supabase.from('expenses').delete().eq('id', id)

  if (error) {
    logError('delete expense failed', { error })
    return { error: 'Could not delete the expense — please try again.' }
  }

  revalidatePath('/expenses')
  revalidatePath('/dashboard')
  return { ok: 'Expense removed.' }
}