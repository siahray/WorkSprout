// Field-level encryption for sensitive columns that RLS alone doesn't protect
// — bank account numbers, payment-claim sender details, webhook signing
// secrets. AES-256-GCM with a key derived from SUPABASE_SERVICE_ROLE_KEY, so
// no extra secret has to be provisioned; rotating the service-role key makes
// existing ciphertext unreadable (re-encrypt with the backfill script after).
//
// Stored format: `enc:v1:<iv>.<tag>.<ciphertext>` (base64url parts). Values
// without the prefix are legacy plaintext and pass through decryptField
// unchanged, so the backfill can run lazily.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const PREFIX = 'enc:v1:'
const KEY_LABEL = 'worksprout:field-encryption:v1'

function encryptionKey(): Buffer | null {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret) return null
  return createHash('sha256').update(`${KEY_LABEL}:${secret}`).digest()
}

export function isEncryptedField(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(PREFIX)
}

export function encryptField(value: string | null | undefined): string | null {
  if (value == null || value === '') return value ?? null
  if (isEncryptedField(value)) return value
  const key = encryptionKey()
  if (!key) return value

  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`
}

export function decryptField(value: string | null | undefined): string | null {
  if (value == null || value === '') return value ?? null
  if (!isEncryptedField(value)) return value

  const key = encryptionKey()
  if (!key) return value

  const [ivB64, tagB64, dataB64] = value.slice(PREFIX.length).split('.')
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'))
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'))
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8')
  } catch {
    // Wrong key or tampered ciphertext — return the stored value rather than
    // throwing inside a render path.
    return value
  }
}
