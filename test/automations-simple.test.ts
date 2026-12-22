import { test, expect } from 'bun:test'
import { isoWeekKey, advanceCadence, bucketEntriesByProject, hourlyLines } from '../lib/automations/shared'
import { autoStopDurationMinutes } from '../lib/automations/timer-autostop'
import { parseRecurringLines } from '../lib/recurring-lines'

test('isoWeekKey returns ISO week keys', () => {
  expect(isoWeekKey('2026-12-03')).toBe('2026-W49')
  // Jan 1 2026 is a Thursday → ISO week 1 of 2026.
  expect(isoWeekKey('2026-01-01')).toBe('2026-W01')
  // Dec 29 2025 belongs to ISO week 1 of 2026.
  expect(isoWeekKey('2025-12-29')).toBe('2026-W01')
})

test('advanceCadence steps weekly, monthly, and yearly', () => {
  expect(advanceCadence('2026-12-04', 'weekly')).toBe('2026-12-11')
  expect(advanceCadence('2026-12-04', 'monthly')).toBe('2027-01-04')
  // Month-end clamps instead of overflowing.
  expect(advanceCadence('2026-01-31', 'monthly')).toBe('2026-02-28')
  expect(advanceCadence('2026-12-04', 'yearly')).toBe('2027-12-04')
  // Feb 29 clamps to Feb 28 the following year.
  expect(advanceCadence('2024-02-29', 'yearly')).toBe('2025-02-28')
})

test('bucketEntriesByProject groups minutes and entry ids', () => {
  const entries = [
    {
      id: 'e1',
      duration_minutes: 60,
      task: { project: { id: 'p1', name: 'Site', client_id: 'c1', hourly_rate: '500', fixed_rate: null } },
    },
    {
      id: 'e2',
      duration_minutes: 30,
      task: { project: { id: 'p1', name: 'Site', client_id: 'c1', hourly_rate: '500', fixed_rate: null } },
    },
    {
      id: 'e3',
      duration_minutes: 45,
      task: { project: { id: 'p2', name: 'App', client_id: 'c1', hourly_rate: null, fixed_rate: '10000' } },
    },
  ]
  const buckets = bucketEntriesByProject(entries as never)
  expect(buckets).toHaveLength(2)
  const site = buckets.find((b) => b.projectId === 'p1')!
  expect(site.minutes).toBe(90)
  expect(site.entryIds).toEqual(['e1', 'e2'])
  expect(site.hourlyRate).toBe(500)
})

test('hourlyLines emits one line per project with decimal hours', () => {
  const buckets = bucketEntriesByProject([
    {
      id: 'e1',
      duration_minutes: 90,
      task: { project: { id: 'p1', name: 'Site', client_id: 'c1', hourly_rate: 500, fixed_rate: null } },
    },
  ] as never)
  const { items, linkedEntryIds } = hourlyLines(buckets)
  expect(items).toEqual([{ description: 'Site — tracked time', quantity: 1.5, unit_rate: 500 }])
  expect(linkedEntryIds).toEqual(['e1'])
})

test('hourlyLines skips fixed-price projects entirely', () => {
  const buckets = bucketEntriesByProject([
    {
      id: 'e1',
      duration_minutes: 90,
      task: { project: { id: 'p1', name: 'Site', client_id: 'c1', hourly_rate: 500, fixed_rate: null } },
    },
    {
      id: 'e2',
      duration_minutes: 120,
      task: { project: { id: 'p2', name: 'App', client_id: 'c1', hourly_rate: 500, fixed_rate: '10000' } },
    },
  ] as never)
  const { items, linkedEntryIds } = hourlyLines(buckets)
  expect(items).toEqual([{ description: 'Site — tracked time', quantity: 1.5, unit_rate: 500 }])
  expect(linkedEntryIds).toEqual(['e1'])
})

test('autoStopDurationMinutes caps at 8h minus pauses', () => {
  const start = '2026-12-03T00:00:00Z'
  // No pauses → exactly 480 minutes.
  expect(autoStopDurationMinutes({ start_time: start, paused_at: null, paused_seconds: 0 })).toBe(480)
  // One finished 30-minute pause → 450.
  expect(
    autoStopDurationMinutes({ start_time: start, paused_at: null, paused_seconds: 30 * 60 }),
  ).toBe(450)
  // Currently paused since hour 7 → the last hour of the cap is paused too.
  expect(
    autoStopDurationMinutes({
      start_time: start,
      paused_at: '2026-12-03T07:00:00Z',
      paused_seconds: 0,
    }),
  ).toBe(420)
})

test('parseRecurringLines validates template lines', () => {
  expect(parseRecurringLines([{ description: 'Retainer', quantity: 1, unit_rate: 5000 }])).toEqual([
    { description: 'Retainer', quantity: 1, unit_rate: 5000 },
  ])
  expect(parseRecurringLines([])).toBeNull()
  expect(parseRecurringLines([{ description: '', quantity: 1, unit_rate: 5 }])).toBeNull()
  expect(parseRecurringLines([{ description: 'X', quantity: -1, unit_rate: 5 }])).toBeNull()
  expect(parseRecurringLines('nope')).toBeNull()

  // Rate-card references survive parsing, normalizing the currency; a malformed
  // id rejects the whole template rather than billing a stale snapshot.
  const rateId = '00000000-0000-0000-0000-000000000000'
  expect(
    parseRecurringLines([
      { description: 'Retainer', quantity: 1, unit_rate: 500, rate_id: rateId, rate_currency: 'usd' },
    ]),
  ).toEqual([{ description: 'Retainer', quantity: 1, unit_rate: 500, rate_id: rateId, rate_currency: 'USD' }])
  expect(
    parseRecurringLines([{ description: 'X', quantity: 1, unit_rate: 5, rate_id: 'not-a-uuid' }]),
  ).toBeNull()
})
