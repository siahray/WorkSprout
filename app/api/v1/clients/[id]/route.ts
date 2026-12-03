import type { NextRequest } from 'next/server'
import { authFailure, authenticate } from '@/lib/api-auth'
import { readJsonBody, withIdempotency } from '@/lib/api-idempotency'
import { deleteClientRecord, updateClientRecord } from '@/lib/api-mutations'
import { createAdminClient } from '@/lib/supabase/admin'
import { writeError } from '@/lib/api-errors'

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const auth = await authenticate(request)
  if (!auth.ok) return authFailure(auth)

  const { id } = await params
  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  if (!parsed.body || typeof parsed.body !== 'object' || Array.isArray(parsed.body)) {
    return Response.json(
      { error: 'invalid_request', message: 'The request body must be a JSON object.' },
      { status: 400 },
    )
  }

  const supabase = createAdminClient()
  return withIdempotency(request, supabase, auth.userId, parsed.raw, async () => {
    const result = await updateClientRecord(
      supabase,
      auth.userId,
      id,
      parsed.body as Record<string, unknown>,
    )
    if (!result.ok) return writeError(result.status, result.error)
    return { status: 200, body: { id: result.value.id } }
  })
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const auth = await authenticate(request)
  if (!auth.ok) return authFailure(auth)

  const { id } = await params
  const supabase = createAdminClient()
  return withIdempotency(request, supabase, auth.userId, '', async () => {
    const result = await deleteClientRecord(supabase, auth.userId, id)
    if (!result.ok) return writeError(result.status, result.error)
    return { status: 200, body: { id: result.value.id } }
  })
}
