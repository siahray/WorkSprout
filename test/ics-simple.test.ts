import { describe, expect, test } from 'bun:test'
import { buildIcs, buildIcsFeed } from '@/lib/ics'

const base = {
  uid: 'call-1@worksprout.app',
  title: 'Discovery call',
  start: new Date('2026-12-10T06:00:00Z'),
  end: new Date('2026-12-10T06:30:00Z'),
}

describe('buildIcsFeed', () => {
  test('emits a PUBLISH calendar with one VEVENT per call', () => {
    const ics = buildIcsFeed([
      base,
      { ...base, uid: 'call-2@worksprout.app', title: 'Follow-up', status: 'CANCELLED' as const },
    ])
    expect(ics).toContain('METHOD:PUBLISH')
    expect(ics).toContain('X-WR-CALNAME:WorkSprout calls')
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBe(2)
    expect(ics).toContain('STATUS:CANCELLED')
    expect(ics).toContain('DTSTART:20261210T060000Z')
    expect(ics).toContain('DTEND:20261210T063000Z')
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true)
  })

  test('escapes text and omits empty optional lines', () => {
    const ics = buildIcsFeed([{ ...base, title: 'Call, with; specials\nand newline', description: null }])
    expect(ics).toContain('SUMMARY:Call\\, with\\; specials\\nand newline')
    expect(ics).not.toContain('DESCRIPTION:')
    expect(ics).not.toContain('LOCATION:')
    expect(ics).not.toContain('ATTENDEE')
  })

  test('empty feed is still a valid calendar', () => {
    const ics = buildIcsFeed([])
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('END:VCALENDAR')
    expect(ics).not.toContain('BEGIN:VEVENT')
  })

  test('single invite still uses REQUEST with attendees', () => {
    const ics = buildIcs({ ...base, attendeeEmail: 'client@example.com' })
    expect(ics).toContain('METHOD:REQUEST')
    expect(ics).toContain('ATTENDEE')
  })
})
