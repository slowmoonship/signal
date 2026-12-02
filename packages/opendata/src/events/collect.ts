import { readFileSync } from 'node:fs'

import { easternTime, validDate, validateEvent, type InputEvent, type EventType } from './model.js'

const FED = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'
const BEA = 'https://www.bea.gov/news/schedule/full'
const BLS = 'https://www.bls.gov/schedule/news_release/bls.ics'
const months = 'January February March April May June July August September October November December'.split(' ')
const two = (n: number) => String(n).padStart(2, '0')
const monthNumber = (name: string) => months.indexOf(name.trim()) + 1
const localDay = (year: number, month: number, day: number) => `${year}-${two(month)}-${two(day)}`
const text = (html: string) => html.replace(/<[^>]*>/g, '').replaceAll('&nbsp;', ' ').trim()

export function fedEvents(html: string, now: string): InputEvent[] {
  const result: InputEvent[] = []
  const sections = html.split(/<a id="\d+">(\d{4}) FOMC Meetings<\/a>/)
  for (let index = 1; index < sections.length; index += 2) {
    const year = Number(sections[index])
    const section = sections[index + 1] ?? ''
    for (const row of section.split(/<div class="[^"]*\brow fomc-meeting"/).slice(1)) {
      const monthName = text(/class="[^"]*fomc-meeting__month[^"]*">([\s\S]*?)<\/div>/.exec(row)?.[1] ?? '')
      const dayText = text(/class="[^"]*fomc-meeting__date[^"]*">([\s\S]*?)<\/div>/.exec(row)?.[1] ?? '')
      const match = /^(\d{1,2})\s*[-–]\s*(\d{1,2})\*?$/.exec(dayText)
      if (!match) continue
      const month = monthNumber(monthName.split(/[/–-]/).at(-1) ?? '')
      const statement = /href="(\/newsevents\/pressreleases\/monetary(\d{4})(\d{2})(\d{2})a\.htm)"/.exec(row)
      const day = statement
        ? `${statement[2]}-${statement[3]}-${statement[4]}`
        : localDay(year, month, Number(match[2]))
      if (!month || !validDate(day)) continue
      const occurred = Boolean(statement) && day <= now.slice(0, 10)
      const identity = day.slice(0, 7)
      result.push({
        type: 'fomc-decision', identity, date: day, country: 'US', entity: 'FOMC',
        titleZh: 'FOMC 货币政策决议', titleEn: 'FOMC monetary policy decision',
        summaryZh: occurred ? '美联储会议目录已链接本次政策声明。' : '美联储会议日历列出的会议结束日。',
        summaryEn: occurred ? 'The Federal Reserve calendar links the policy statement.' : 'Final meeting day listed on the Federal Reserve calendar.',
        status: occurred ? 'occurred' : 'scheduled',
        evidence: [{ source: 'fed', url: occurred && statement?.[1] ? new URL(statement[1], FED).href : FED, upstreamId: identity }],
      })
    }
  }
  return result
}

export function beaEvents(html: string, year: number, now: string): InputEvent[] {
  const result: InputEvent[] = []
  for (const match of html.matchAll(/<tr class="scheduled-releases-type-press">([\s\S]*?)<\/tr>/g)) {
    const row = match[1] ?? ''
    const subject = text(/class="release-title[^"]*"[^>]*>([\s\S]*?)<\/td>/.exec(row)?.[1] ?? '')
    const pce = /^Personal Income and Outlays, (\w+) (\d{4})$/.exec(subject)
    const gdp = /^GDP \((Advance|Second|Third) Estimate\)[^]*?,\s*([1-4])(?:st|nd|rd|th) Quarter (\d{4})/.exec(subject)
    const type = pce ? 'us-pce' : gdp ? 'us-gdp' : null
    if (!type) continue
    const calendar = /class="release-date">(\w+) (\d+)<\/div>\s*<small[^>]*>(\d+):(\d+)\s*(AM|PM)/.exec(row)
    if (!calendar) continue
    const archive = /href="(\/news\/(\d{4})\/[^"]+)"/.exec(row)
    const day = localDay(archive ? Number(archive[2]) : year, monthNumber(calendar[1] ?? ''), Number(calendar[2]))
    if (!validDate(day)) continue
    const period = pce ? `${pce[2]}-${two(monthNumber(pce[1] ?? ''))}` : `${gdp?.[3]}-q${gdp?.[2]}`
    const identity = pce ? period : `${period}.${gdp?.[1]?.toLowerCase()}`
    const scheduledAt = easternTime(day, Number(calendar[3]) % 12 + (calendar[5] === 'PM' ? 12 : 0), Number(calendar[4]))
    const occurred = Boolean(archive) && scheduledAt <= now
    const titleZh = pce ? `美国个人收入与支出（PCE） · ${period}` : `美国 GDP · ${period} · ${{ Advance: '初值', Second: '第二次估计', Third: '第三次估计' }[gdp?.[1] ?? '']}`
    result.push({
      type, identity, period, date: day, country: 'US', entity: 'BEA', titleZh, titleEn: subject,
      summaryZh: occurred ? 'BEA 日历已链接本期新闻稿。日历时间为计划时间。' : 'BEA 日历列出的预定发布。',
      summaryEn: occurred ? 'The BEA schedule links the release. Calendar time is the scheduled time.' : 'Release scheduled by the BEA.',
      status: occurred ? 'occurred' : 'scheduled', scheduledAt,
      evidence: [{ source: 'bea', url: occurred && archive?.[1] ? new URL(archive[1], BEA).href : BEA, upstreamId: identity }],
    })
  }
  return result
}

export function blsEvents(ical: string): InputEvent[] {
  const result: InputEvent[] = []
  for (const entry of ical.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1)) {
    const summary = /^SUMMARY(?:;[^:]*)?:(.*)$/m.exec(entry)?.[1]?.replaceAll('\\,', ',').trim() ?? ''
    const subject = /^(Consumer Price Index|Employment Situation) for (\w+) (\d{4})/i.exec(summary)
    if (!subject) continue
    const type = subject[1]?.toLowerCase() === 'consumer price index' ? 'us-cpi' : 'us-payrolls'
    const period = `${subject[3]}-${two(monthNumber(subject[2] ?? ''))}`
    const start = /^DTSTART(?:(;TZID=America\/New_York))?:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?\s*$/m.exec(entry)
    if (!start || !start[1] && !start[8]) continue
    const day = `${start[2]}-${start[3]}-${start[4]}`
    const scheduledAt = start[8] ? `${day}T${start[5]}:${start[6]}:${start[7]}Z` : easternTime(day, Number(start[5]), Number(start[6]))
    result.push({
      type, identity: period, period, date: scheduledAt.slice(0, 10), country: 'US', entity: 'BLS',
      titleZh: `${type === 'us-cpi' ? '美国 CPI' : '美国就业报告'} · ${period}`, titleEn: summary,
      summaryZh: 'BLS 日历列出的预定发布。', summaryEn: 'Release scheduled by the BLS.',
      status: /^STATUS:CANCELLED\s*$/m.test(entry) ? 'cancelled' : 'scheduled', scheduledAt,
      evidence: [{ source: 'bls', url: BLS, upstreamId: /^UID:(.+)$/m.exec(entry)?.[1]?.trim() || period }],
    })
  }
  return result
}

export function strategyEvents(path: string): { events: InputEvent[]; stale: boolean; merged: number } {
  const data = JSON.parse(readFileSync(path, 'utf8')) as {
    stale?: boolean; disclosures?: { accession?: string; filedOn?: string; sourceUrl?: string; holdings?: number; holdingsAsOf?: string; btcDelta?: number }[]
  }
  const events = new Map<string, InputEvent>()
  let merged = 0
  for (const item of data.disclosures ?? []) {
    if (!item.accession || !validDate(item.filedOn) || !item.sourceUrl || typeof item.holdings !== 'number' || item.holdings < 0
      || !/^\d{10}-\d{2}-\d{6}$/.test(item.accession) || !item.sourceUrl.includes('/edgar/data/1050446/')) continue
    const values: NonNullable<InputEvent['values']> = [{ key: 'btc-holdings', value: item.holdings, unit: 'BTC', vintage: 'reported' }]
    if (typeof item.btcDelta === 'number') values.push({ key: 'btc-change', value: item.btcDelta, unit: 'BTC', vintage: 'reported' })
    const existing = events.get(item.accession)
    if (existing) {
      merged += 1
      if ((existing.period ?? '') >= (item.holdingsAsOf ?? '')) continue
    }
    events.set(item.accession, {
      type: 'strategy-disclosure', identity: item.accession, date: item.filedOn, country: 'US', entity: 'Strategy',
      titleZh: 'Strategy BTC 持仓披露', titleEn: 'Strategy BTC holdings disclosure',
      summaryZh: '公司向 SEC 申报了 BTC 持仓。事件日期为申报日。',
      summaryEn: 'The issuer reported BTC holdings in an SEC filing. The event is dated to the filing day.',
      status: 'occurred', ...(validDate(item.holdingsAsOf) ? { period: item.holdingsAsOf } : {}), values,
      evidence: [{ source: 'sec', url: item.sourceUrl, upstreamId: item.accession }],
    })
  }
  return { events: [...events.values()], stale: data.stale === true, merged }
}

export type SourceCheck = {
  id: string; label: string; status: 'ok' | 'unavailable' | 'stale'; rows: number; merged?: number; detail: string | null
  httpStatus?: number | null; through?: string | null; throughOccurred?: string | null
}
function checked(id: string, label: string, events: InputEvent[], stale = false, merged = 0) {
  if (!events.length) throw new Error('No recognized event records')
  events.forEach(validateEvent)
  if (new Set(events.map((event) => `${event.type}:${event.identity}`)).size !== events.length) {
    throw new Error('Ambiguous upstream event identities')
  }
  const check: SourceCheck = { id, label, status: stale ? 'stale' : 'ok', rows: events.length, merged, detail: null }
  return { events, check }
}

export async function collectEvents(dataDir: string, now: string, read?: (url: string) => Promise<string>) {
  const statuses = new Map<string, number>()
  const request = read ?? (async (url: string) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(12_000) })
    statuses.set(url, response.status)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response.text()
  })
  const year = Number(now.slice(0, 4))
  const jobs: { id: string; label: string; url?: string; types: EventType[]; run: () => Promise<{ events: InputEvent[]; stale?: boolean; merged?: number }> }[] = [
    { id: 'fed', label: 'FOMC', url: FED, types: ['fomc-decision'], run: async () => ({ events: fedEvents(await request(FED), now) }) },
    { id: 'bea', label: 'BEA', url: BEA, types: ['us-pce','us-gdp'], run: async () => ({ events: beaEvents(await request(BEA), year, now) }) },
    { id: 'bls', label: 'BLS', url: BLS, types: ['us-cpi','us-payrolls'], run: async () => ({ events: blsEvents(await request(BLS)) }) },
    { id: 'sec', label: 'Strategy / EDGAR', types: ['strategy-disclosure'], run: () => Promise.resolve(strategyEvents(`${dataDir}/strategy-btc-holdings.json`)) },
  ]
  return Promise.all(jobs.map(async ({ id, label, url, types, run }) => {
    try {
      const { events, stale, merged } = await run()
      if (types.some((type) => !events.some((e) => e.type === type))) throw new Error('Feed omitted a supported event type')
      const result = checked(id, label, events, stale, merged)
      result.check.httpStatus = url ? statuses.get(url) ?? null : null
      result.check.through = events.map((event) => event.date).sort().at(-1) ?? null
      result.check.throughOccurred = events.filter((event) => event.status === 'occurred').map((event) => event.date).sort().at(-1) ?? null
      return result
    } catch (error) {
      const check: SourceCheck = { id, label, status: 'unavailable', rows: 0, httpStatus: url ? statuses.get(url) ?? null : null,
        through: null, throughOccurred: null, detail: error instanceof Error ? error.message : 'Unknown error' }
      return { events: [], check }
    }
  }))
}
