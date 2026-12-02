export const EVENT_TABLE = 'dwd_btc_major_events'
export const DAY_MS = 86_400_000
export const eventCategories = {
  macro: ['宏观', 'Macro'], regulation: ['监管', 'Regulation'], etf: ['ETF', 'ETF'],
  corporate: ['企业', 'Corporate'], government: ['政府', 'Government'], protocol: ['协议', 'Protocol'],
  infrastructure: ['基础设施', 'Infrastructure'], security: ['安全', 'Security'],
} as const
export const eventStatuses = {
  scheduled: ['待发生', 'Scheduled'], occurred: ['已发生', 'Occurred'], postponed: ['延期', 'Postponed'],
  cancelled: ['已取消', 'Cancelled'], unconfirmed: ['待确认', 'Unconfirmed'],
} as const
export const eventImportance = { major: ['重大', 'Major'], high: ['重要', 'High'], routine: ['定期', 'Routine'] } as const
export type EventStatus = keyof typeof eventStatuses
export type EventLocale = 0 | 1
export type EventRow = {
  id: string; date: string; category: keyof typeof eventCategories; status: EventStatus
  titleZh: string; titleEn: string; summaryZh: string; summaryEn: string; entity: string
  importance: keyof typeof eventImportance; importanceReason: string
  scheduledAt?: string; occurredAt?: string; announcedAt?: string; availableAt?: string
  firstScheduledDate?: string; firstScheduledAt?: string; firstSeenAt: string; previousValue?: number; period?: string; curator?: string
  revision: number; isBackfilled: boolean
  values?: { key: string; value: number; unit: string; vintage: 'as-released' | 'revised' | 'reported' }[]
  sources: { name: string; url: string; license: string }[]
}
export type EventIndex = {
  checkedAt: string
  checks: { id: string; label: string; status: 'ok' | 'unavailable' | 'stale' }[]
  rows: EventRow[]
}

export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const eventDay = (day: string, offset: number) => utcDay(Date.parse(day) + offset * DAY_MS)

export function weekRange(now: number, offset: -1 | 0): readonly [string, string] {
  const day = utcDay(now)
  const monday = eventDay(day, -((new Date(now).getUTCDay() + 6) % 7) + offset * 7)
  return [monday, eventDay(monday, 7)]
}

export function upcoming(row: EventRow, now: number): boolean {
  return (row.status === 'scheduled' || row.status === 'postponed')
    && (row.scheduledAt ? Date.parse(row.scheduledAt) > now : row.date >= utcDay(now))
}

export function eventStatus(row: EventRow, now: number): EventStatus {
  return (row.status === 'scheduled' || row.status === 'postponed') && !upcoming(row, now) ? 'unconfirmed' : row.status
}

export function eventsInWeek(rows: readonly EventRow[], now: number, offset: -1 | 0) {
  const [from, to] = weekRange(now, offset)
  const chosen = new Map<string, EventRow>()
  for (const row of rows) {
    if (row.date >= from && row.date < to) chosen.set(row.id, row)
  }
  const events = [...chosen.values()]
  const counts: Record<EventStatus, number> = { occurred: 0, scheduled: 0, unconfirmed: 0, postponed: 0, cancelled: 0 }
  for (const row of events) counts[eventStatus(row, now)] += 1
  return { from, to, total: events.length, counts, events }
}

export function coverageProblem(index: EventIndex | null, now: number): string[] {
  if (!index) return ['—']
  const failed = index.checks.filter((check) => check.status !== 'ok').map((check) => check.label)
  if (!Number.isFinite(Date.parse(index.checkedAt)) || now - Date.parse(index.checkedAt) > 2 * DAY_MS) failed.push('UTC')
  return failed
}

export function eventTimestamp(row: EventRow): string {
  const time = row.status === 'occurred' ? row.occurredAt : row.scheduledAt
  return time ? `${time.slice(0, 19).replace('T', ' ')} UTC` : `${row.date} UTC`
}

export function chooseHighlights(rows: readonly EventRow[], now: number, limit: number): EventRow[] {
  const rank = { major: 0, high: 1, routine: 2 }
  const sorted = [...rows].sort((a, b) => rank[a.importance] - rank[b.importance]
    || Math.abs(Date.parse(a.date) - now) - Math.abs(Date.parse(b.date) - now))
  const selected = sorted.slice(0, limit)
  const reserved = new Set<EventRow>()
  for (const match of [(event: EventRow) => event.status === 'occurred', (event: EventRow) => upcoming(event, now)]) {
    const best = sorted.find(match)
    if (!best) continue
    const existing = selected.find(match)
    if (existing) {
      reserved.add(existing)
      continue
    }
    const slot = selected.findLastIndex((event) => !reserved.has(event))
    if (slot >= 0) {
      selected[slot] = best
      reserved.add(best)
    }
  }
  return selected.sort((a, b) => b.date.localeCompare(a.date))
}
