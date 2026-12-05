import { describe, expect, test } from 'bun:test'
import { DEFAULT_AUTOMATION_PREFS, parseAutomationPrefs } from '../lib/automation-prefs'

describe('parseAutomationPrefs', () => {
  test('empty/missing prefs mean everything on with weekly cadence', () => {
    expect(parseAutomationPrefs(null)).toEqual(DEFAULT_AUTOMATION_PREFS)
    expect(parseAutomationPrefs(undefined)).toEqual(DEFAULT_AUTOMATION_PREFS)
    expect(parseAutomationPrefs({})).toEqual(DEFAULT_AUTOMATION_PREFS)
  })

  test('valid overrides apply', () => {
    const prefs = parseAutomationPrefs({
      invoiceCadence: 'daily',
      dailyBrief: false,
      timerAutostop: false,
      invoiceDueDays: 30,
      overdueReminderDays: [5, 10, 20, 10],
      callReminderDay: false,
      dailyBriefHour: 9,
      autostopHours: 12,
    })
    expect(prefs.invoiceCadence).toBe('daily')
    expect(prefs.dailyBrief).toBe(false)
    expect(prefs.timerAutostop).toBe(false)
    expect(prefs.invoiceDueDays).toBe(30)
    expect(prefs.overdueReminderDays).toEqual([5, 10, 20]) // deduped + sorted
    expect(prefs.callReminderDay).toBe(false)
    expect(prefs.dailyBriefHour).toBe(9)
    expect(prefs.autostopHours).toBe(12)
    // Untouched keys keep defaults.
    expect(prefs.callReminders).toBe(true)
    expect(prefs.overdueReminders).toBe(true)
  })

  test('invalid values fall back to defaults', () => {
    const prefs = parseAutomationPrefs({
      invoiceCadence: 'hourly', // not a real cadence
      dailyBrief: 'yes', // not a boolean
      overdueReminders: 0,
      invoiceDueDays: 500, // out of range
      autostopHours: 7, // not an offered option
      dailyBriefHour: 3, // before earliest allowed
      overdueReminderDays: 'not-an-array',
    })
    expect(prefs.invoiceCadence).toBe('weekly')
    expect(prefs.dailyBrief).toBe(true)
    expect(prefs.overdueReminders).toBe(true)
    expect(prefs.invoiceDueDays).toBe(14)
    expect(prefs.autostopHours).toBe(8)
    expect(prefs.dailyBriefHour).toBe(7)
    expect(prefs.overdueReminderDays).toEqual([3, 7, 14])
  })
})
