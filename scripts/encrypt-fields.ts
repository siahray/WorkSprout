// One-off backfill: encrypt legacy plaintext values in field-encrypted
// columns (payment_methods.account_number, payment_claims.sender_account_number,
// webhook_endpoints.secret). Safe to re-run — values already carrying the
// `enc:v1:` prefix are skipped, and decryptField passes plaintext through, so
// nothing breaks if this runs late.
//
//   bun scripts/encrypt-fields.ts
//
// Requires NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in .env —
// the same key the app derives its field key from, so ciphertext stays
// readable to the app.

import { createClient } from '@supabase/supabase-js'
import { encryptField, isEncryptedField } from '../lib/field-crypto'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !serviceRoleKey) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.')
  process.exit(2)
}

const admin = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const TARGETS = [
  { table: 'payment_methods', column: 'account_number' },
  { table: 'payment_claims', column: 'sender_account_number' },
  { table: 'webhook_endpoints', column: 'secret' },
] as const

const PAGE = 500

for (const { table, column } of TARGETS) {
  let scanned = 0
  let encrypted = 0

  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from(table)
      .select(`id, ${column}`)
      .range(from, from + PAGE - 1)
    if (error) {
      console.error(`${table}: read failed — ${error.message}`)
      process.exit(1)
    }
    const rows = (data ?? []) as unknown as Record<string, string>[]
    if (rows.length === 0) break

    for (const row of rows) {
      scanned++
      const value = row[column]
      if (isEncryptedField(value)) continue
      const next = encryptField(value)
      if (next == null || next === value) continue
      const { error: updateError } = await admin
        .from(table)
        .update({ [column]: next })
        .eq('id', row.id)
      if (updateError) {
        console.error(`${table} ${row.id}: update failed — ${updateError.message}`)
        process.exit(1)
      }
      encrypted++
    }

    if (rows.length < PAGE) break
  }

  console.log(`${table}.${column}: ${encrypted} of ${scanned} row(s) encrypted`)
}
