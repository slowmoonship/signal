import { describe, expect, it } from 'vitest'

import { chooseHighlights, coverageProblem, eventsInWeek, eventStatus, weekRange, type EventRow } from '../src/lib/events.js'

function row(id: string, status: EventRow['status'], importance: EventRow['importance'] = 'routine'): EventRow {
  return {
    id, status, importance, date: '2026-12-04', category: 'macro', entity: 'BLS',
    titleZh: id, titleEn: id, summaryZh: id, summaryEn: id, importanceReason: '',
    firstSeenAt: '2026-12-01T00:00:00Z', revision: 1, isBackfilled: false, sources: [],
  }
}

describe('UTC event observation', () => {
  it('switches at UTC Monday across the year and is independent of local DST', () => {
    expect(weekRange(Date.parse('2027-01-03T23:59:59Z'), 0)).toEqual(['2026-12-28', '2027-01-04'])
    expect(weekRange(Date.parse('2027-01-03T19:00:00-05:00'), 0)).toEqual(['2027-01-04', '2027-01-11'])
    expect(weekRange(Date.parse('2027-01-04T08:00:00+08:00'), -1)).toEqual(['2026-12-28', '2027-01-04'])
    expect(weekRange(Date.parse('2026-11-01T19:00:00-05:00'), 0)).toEqual(['2026-11-02', '2026-11-09'])
    expect(weekRange(Date.parse('2026-03-08T20:00:00-04:00'), 0)).toEqual(['2026-03-09', '2026-03-16'])
  })

  it('counts one ID, excludes cancellations from upcoming, and marks overdue plans unconfirmed', () => {
    const cancelled = row('cancelled', 'cancelled')
    const plan = { ...row('plan', 'scheduled'), scheduledAt: '2026-12-04T13:30:00Z' }
    const completed = row('completed', 'occurred')
    const now = Date.parse('2026-12-04T13:29:59Z')
    const rows = [plan, cancelled, completed, { ...completed, revision: 2 }]
    expect(eventsInWeek(rows, now, 0)).toMatchObject({ total: 3, counts: { occurred: 1, scheduled: 1, cancelled: 1 } })
    expect(eventsInWeek(rows, now + 1000, 0).counts).toEqual({ occurred: 1, scheduled: 0, unconfirmed: 1, postponed: 0, cancelled: 1 })
    expect(eventStatus(plan, now + 1000)).toBe('unconfirmed')
    expect(eventStatus(cancelled, now)).toBe('cancelled')
    expect(eventStatus({ ...plan, status: 'postponed' }, now)).toBe('postponed')
  })

  it('preserves an occurrence and a plan when higher-ranked cancellations fill the initial list', () => {
    const rows = [row('a', 'cancelled', 'major'), row('b', 'cancelled', 'major'), row('past', 'occurred'), row('next', 'scheduled')]
    expect(chooseHighlights(rows, Date.parse('2026-12-02'), 2).map((event) => event.id).sort()).toEqual(['next', 'past'])
  })

  it('distinguishes a healthy empty week from failed or stale coverage', () => {
    const now = Date.parse('2026-12-02T11:00:00Z')
    const healthy = { checkedAt: '2026-12-02T10:00:00Z', checks: [], rows: [] }
    expect(coverageProblem(healthy, now)).toEqual([])
    expect(coverageProblem(healthy, now + 3 * 86_400_000)).toEqual(['UTC'])
    expect(coverageProblem({ ...healthy, checks: [{ id: 'bls', label: 'BLS', status: 'unavailable' }] }, now)).toEqual(['BLS'])
    expect(coverageProblem(null, now)).toHaveLength(1)
  })
})
