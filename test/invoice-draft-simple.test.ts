import { test, expect } from 'bun:test'
import { insertInvoiceDraft } from '../lib/invoice-draft'

type Client = Parameters<typeof insertInvoiceDraft>[0]

// Only the one select the replay path makes. Any other call throws, so a stray
// write in the duplicate path fails the test instead of passing silently.
function replayClient(existing: { id: string; number: string } | null) {
  const calls: string[] = []
  const client = {
    from(table: string) {
      calls.push(table)
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: existing, error: null }),
            }),
          }),
        }),
      }
    },
  } as unknown as Client
  return { client, calls }
}

test('replaying an automation period returns the first invoice without writing', async () => {
  const { client, calls } = replayClient({ id: 'inv-1', number: 'INV-0007' })

  const result = await insertInvoiceDraft(client, {
    userId: 'u1',
    clientId: 'c1',
    issueDate: '2026-12-04',
    taxes: [],
    items: [{ description: 'Retainer', quantity: 1, unit_rate: 5000 }],
    automationPeriod: 'recurring:t1:2026-12-04',
  })

  expect(result).toEqual({ ok: true, id: 'inv-1', number: 'INV-0007', duplicate: true })
  expect(calls).toEqual(['invoices'])
})

test('no lines is rejected before any database call', async () => {
  const { client, calls } = replayClient(null)

  const result = await insertInvoiceDraft(client, {
    userId: 'u1',
    clientId: 'c1',
    issueDate: '2026-12-04',
    taxes: [],
    items: [],
  })

  expect(result.ok).toBe(false)
  expect(calls).toEqual([])
})
