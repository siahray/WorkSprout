import { describe, expect, test } from 'bun:test'
import { looksLikeAutomatedMail, parseTriageProposal } from '@/lib/ai/triage'

describe('looksLikeAutomatedMail', () => {
  test('flags bulk/notification sender patterns', () => {
    expect(looksLikeAutomatedMail('no-reply@shop.com', null)).toBe(true)
    expect(looksLikeAutomatedMail('mailer-daemon@google.com', null)).toBe(true)
    expect(looksLikeAutomatedMail('newsletter@news.io', null)).toBe(true)
  })

  test('passes real correspondents', () => {
    expect(looksLikeAutomatedMail('jane@client.com', null)).toBe(false)
    expect(looksLikeAutomatedMail('billing@agency.ph', null)).toBe(false)
  })

  test('honours the Auto-Submitted header', () => {
    expect(looksLikeAutomatedMail('jane@client.com', 'auto-replied')).toBe(true)
    expect(looksLikeAutomatedMail('jane@client.com', 'auto-generated')).toBe(true)
    expect(looksLikeAutomatedMail('jane@client.com', 'no')).toBe(false)
    expect(looksLikeAutomatedMail('jane@client.com', null)).toBe(false)
  })
})

describe('parseTriageProposal', () => {
  const valid = {
    intent: 'request',
    is_lead: true,
    urgency: 'high',
    summary: 'Wants a quote for a website rebuild.',
    reply_draft: 'Hi Jane, thanks for reaching out…',
    proposed_actions: [
      { kind: 'create_client', name: 'Jane Doe' },
      { kind: 'book_call', title: 'Discovery call', scheduled_at: '2026-12-10T14:00:00+08:00', duration_minutes: 30 },
      { kind: 'draft_invoice', description: 'Website design', quantity: 1, unit_amount: 50000 },
      { kind: 'add_todo', title: 'Send proposal', due_date: '2026-12-08' },
    ],
  }

  test('accepts a well-formed proposal', () => {
    const parsed = parseTriageProposal(valid)
    expect(parsed).not.toBeNull()
    expect(parsed!.intent).toBe('request')
    expect(parsed!.is_lead).toBe(true)
    expect(parsed!.proposed_actions).toHaveLength(4)
  })

  test('rejects non-objects and empty payloads', () => {
    expect(parseTriageProposal(null)).toBeNull()
    expect(parseTriageProposal('text')).toBeNull()
    expect(parseTriageProposal({ summary: '', reply_draft: '' })).toBeNull()
  })

  test('drops malformed actions but keeps the proposal', () => {
    const parsed = parseTriageProposal({
      ...valid,
      proposed_actions: [
        { kind: 'book_call', title: '', scheduled_at: 'not-a-date' },
        { kind: 'draft_invoice', description: 'X', unit_amount: -5 },
        { kind: 'nuke_database' },
        { kind: 'add_todo', title: 'Follow up' },
      ],
    })
    expect(parsed).not.toBeNull()
    expect(parsed!.proposed_actions).toHaveLength(1)
    expect(parsed!.proposed_actions[0].kind).toBe('add_todo')
  })

  test('clamps absurd values instead of trusting them', () => {
    const parsed = parseTriageProposal({
      summary: 's'.repeat(2000),
      reply_draft: 'r'.repeat(9000),
      urgency: 'catastrophic',
      intent: 'hack',
      proposed_actions: Array.from({ length: 10 }, (_, i) => ({
        kind: 'add_todo',
        title: `t${i}`,
      })),
    })
    expect(parsed!.summary.length).toBeLessThanOrEqual(600)
    expect(parsed!.reply_draft.length).toBeLessThanOrEqual(4000)
    expect(parsed!.urgency).toBe('normal')
    expect(parsed!.intent).toBe('other')
    expect(parsed!.proposed_actions.length).toBeLessThanOrEqual(4)
  })

  test('normalizes dates and durations', () => {
    const parsed = parseTriageProposal({
      summary: 'ok',
      proposed_actions: [
        { kind: 'book_call', title: 'Call', scheduled_at: '2026-12-10 14:00', duration_minutes: 9999 },
        { kind: 'add_todo', title: 'Thing', due_date: 'next friday' },
      ],
    })
    const call = parsed!.proposed_actions[0]
    expect(call.kind).toBe('book_call')
    if (call.kind === 'book_call') {
      expect(call.scheduled_at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
      expect(call.duration_minutes).toBeNull()
    }
    const todo = parsed!.proposed_actions[1]
    if (todo.kind === 'add_todo') expect(todo.due_date).toBeNull()
  })
})
