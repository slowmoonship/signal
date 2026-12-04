'use client'

import Link from 'next/link'
import { SPARKLINE_PRICE_METRIC_ID } from '@slowmoonship/metrics'
import { useEffect, useState } from 'react'

import { BASE_PATH } from '@/lib/base-path'
import {
  DAY_MS, EVENT_TABLE, chooseHighlights, coverageProblem, eventCategories, eventDay, eventImportance, eventStatus,
  eventStatuses, eventTimestamp, eventsInWeek, upcoming, utcDay, weekRange, type EventIndex, type EventLocale, type EventRow,
} from '@/lib/events'

const copy = [
  {
    title: 'BTC 大事件', today: '本周', last: '上周', occurred: '已发生', pending: '待发生',
    all: '查看全部事件', download: '数据集下载', description: '日更 · UTC · 精选收录',
    incomplete: '数据更新异常或覆盖有限', emptyWeek: '暂无已收录的重要事件',
    more: (n: number) => `另有 ${n} 条事件`, upcoming: '即将发生', history: '历史及待确认',
    recent: '最近 30 天', year: '最近一年', full: '全部历史', custom: '自定义日期',
    dates: '时间范围', from: '开始日期', through: '结束日期', category: '分类',
    importance: '重要程度', allOptions: '全部', status: '状态', search: '搜索标题或主体',
    empty: '当前筛选范围内暂无已收录事件', details: '证据与修订', source: '官方来源',
    scheduled: '当前计划', original: '原计划', happened: '实际发生', announced: '公告时间',
    available: '可得时间', period: '统计期间', curator: '人工整理', tracked: '首次记录',
    previous: '公告中的前值', revision: '修订', backfill: '历史回填', basis: '重要程度依据',
    load: '显示更多', dictionary: '数据字典', plans: '计划时间随来源修订', coverage: '历史为精选收录，覆盖有限。',
    vintage: { 'as-released': '初次公布', revised: '修订值', reported: '已披露' },
  }, {
    title: 'Bitcoin Major Events', today: 'This week', last: 'Last week', occurred: 'Occurred', pending: 'Upcoming',
    all: 'All events', download: 'Dataset downloads', description: 'Daily updates · UTC · Selected events',
    incomplete: 'Source updates are incomplete', emptyWeek: 'No selected events recorded',
    more: (n: number) => `${n} more events`, upcoming: 'Upcoming', history: 'History and unconfirmed',
    recent: 'Last 30 days', year: 'Last year', full: 'All history', custom: 'Custom dates',
    dates: 'Date range', from: 'Start date', through: 'End date', category: 'Category',
    importance: 'Importance', allOptions: 'All', status: 'Status', search: 'Search title or entity',
    empty: 'No recorded events match these filters', details: 'Evidence and revision', source: 'Official source',
    scheduled: 'Current schedule', original: 'Original schedule', happened: 'Occurrence', announced: 'Announced',
    available: 'Available', period: 'Reference period', curator: 'Curated by', tracked: 'First recorded',
    previous: 'Prior value in release', revision: 'Revision', backfill: 'Historical backfill', basis: 'Importance basis',
    load: 'Show more', dictionary: 'Data dictionary', plans: 'Schedules can change', coverage: 'Coverage is selective and incomplete.',
    vintage: { 'as-released': 'As released', revised: 'Revised', reported: 'Reported' },
  },
] as const

function useUtcClock(initial: number) {
  const [now, setNow] = useState(initial)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    function tick() {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      timer = setTimeout(tick, 60_000 - time % 60_000)
    }
    tick()
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return now
}

function Language({ locale, setLocale }: { locale: EventLocale; setLocale: (locale: EventLocale) => void }) {
  return <div className="flex gap-3 text-xs" role="group" aria-label="事件语言 / Event language">
    <button type="button" lang="zh" aria-pressed={locale === 0} onClick={() => setLocale(0)} className={locale === 0 ? 'underline' : 'text-ink-muted'}>中文</button>
    <button type="button" lang="en" aria-pressed={locale === 1} onClick={() => setLocale(1)} className={locale === 1 ? 'underline' : 'text-ink-muted'}>English</button>
  </div>
}

function hasSourceProblem(index: EventIndex | null, now: number): boolean {
  return coverageProblem(index, now).length > 0
}

function Coverage({ index, now, locale }: { index: EventIndex | null; now: number; locale: EventLocale }) {
  const failed = coverageProblem(index, now)
  const t = copy[locale]
  return <p className="mt-2 text-xs text-ink-muted" data-event-coverage={failed.length ? 'limited' : 'available'}>
    {failed.length ? `${t.incomplete} · ${failed.join('、')}` : t.coverage}
  </p>
}

function EventHeading({ event, locale, now }: { event: EventRow; locale: EventLocale; now: number }) {
  const status = eventStatus(event, now)
  return <div className="min-w-0">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
      <time className="font-mono" dateTime={event.status === 'occurred' ? event.occurredAt ?? event.date : event.scheduledAt ?? event.date}>{eventTimestamp(event)}</time>
      <span>{eventCategories[event.category][locale]}</span>
      <span data-event-status={status}>{eventStatuses[status][locale]}</span>
    </div>
    <p className="mt-1 break-words font-medium">{locale ? event.titleEn : event.titleZh}</p>
  </div>
}

export function WeeklyEvents({ index, initialNow }: { index: EventIndex | null; initialNow: number }) {
  const now = useUtcClock(initialNow)
  const [locale, setLocale] = useState<EventLocale>(0)
  const [week, setWeek] = useState<-1 | 0>(0)
  const current = eventsInWeek(index?.rows ?? [], now, 0)
  const prior = eventsInWeek(index?.rows ?? [], now, -1)
  const report = week === 0 ? current : prior
  const highlights = chooseHighlights(report.events, now, 4)
  const t = copy[locale]
  const limited = hasSourceProblem(index, now)
  const number = (n: number) => limited && n === 0 ? '—' : n
  return <section lang={locale ? 'en' : 'zh'} className="mt-10 border-y border-rule bg-surface px-4 py-5" aria-labelledby="weekly-events-heading" data-weekly-events>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="weekly-events-heading" className="text-lg font-semibold">{t.title}</h2>
      <Language locale={locale} setLocale={setLocale} />
    </header>
    <p className="mt-1 text-xs text-ink-muted">{t.description}</p>
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm" role="group" aria-label={t.dates}>
      <button type="button" aria-pressed={week === 0} className={week === 0 ? 'font-semibold underline' : 'text-ink-muted'} onClick={() => setWeek(0)}>{t.today} {number(current.total)}</button>
      <button type="button" aria-pressed={week === -1} className={week === -1 ? 'font-semibold underline' : 'text-ink-muted'} onClick={() => setWeek(-1)}>{t.last} {number(prior.total)}</button>
    </div>
    <p className="mt-2 font-mono text-xs text-ink-muted" data-event-week-start={report.from}>{report.from} – {eventDay(report.to, -1)} UTC</p>
    <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
      {(Object.keys(report.counts) as EventRow['status'][]).map((status) => <li key={status} data-event-count={status}>
        {eventStatuses[status][locale]} {number(report.counts[status])}
      </li>)}
    </ul>
    <Coverage index={index} now={now} locale={locale} />
    {highlights.length ? <ul className="mt-3 divide-y divide-rule">
      {highlights.map((event) => <li key={event.id} data-event-id={event.id} className="py-2">
        <EventHeading event={event} locale={locale} now={now} />
      </li>)}
    </ul> : !limited ? <p className="mt-3 text-sm text-ink-muted">{locale === 0 ? `${week === 0 ? '本周' : '上周'}${t.emptyWeek}` : t.emptyWeek}</p> : null}
    {report.total > highlights.length ? <p className="mt-1 text-xs text-ink-muted">{t.more(report.total - highlights.length)}</p> : null}
    <nav className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
      <Link href="/events/" className="underline">{t.all}</Link>
      <Link href={`/datasets/${EVENT_TABLE}/`} className="underline">{t.download}</Link>
    </nav>
  </section>
}

type Range = 'this' | 'last' | '30' | 'year' | 'all' | 'custom'
const PAGE = 20
function bounds(range: Range, now: number, start: string, end: string): readonly [string, string] {
  const today = utcDay(now)
  switch (range) {
    case 'this': return weekRange(now, 0)
    case 'last': return weekRange(now, -1)
    case '30': return [utcDay(now - 29 * DAY_MS), eventDay(today, 1)]
    case 'year': return [utcDay(now - 364 * DAY_MS), eventDay(today, 1)]
    case 'custom': return [start, end ? eventDay(end, 1) : '9999-12-31']
    case 'all': return ['', '9999-12-31']
  }
}

function Select({ label, value, setValue, options }: {
  label: string; value: string; setValue: (value: string) => void; options: ReadonlyArray<readonly [string,string]>
}) {
  return <label className="min-w-0 text-sm">
    {label}
    <select value={value} onChange={(e) => setValue(e.target.value)} className="mt-1 w-full min-w-0 border border-rule bg-surface px-2 py-1.5 text-ink">
      {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  </label>
}

export function EventDirectory({ index, initialNow }: { index: EventIndex | null; initialNow: number }) {
  const now = useUtcClock(initialNow)
  const [locale, setLocale] = useState<EventLocale>(0)
  const [range, setRange] = useState<Range>('all')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [category, setCategory] = useState('')
  const [importance, setImportance] = useState('')
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [more, setMore] = useState({ future: PAGE, history: PAGE })
  const t = copy[locale]
  const [lo, hi] = bounds(range, now, start, end)
  const q = search.trim().toLocaleLowerCase()
  const filtered = (index?.rows ?? []).filter((row) =>
    row.date >= lo && row.date < hi && (!category || row.category === category) && (!importance || row.importance === importance)
    && (!status || status === eventStatus(row, now)) && (!q || `${row.titleZh} ${row.titleEn} ${row.entity}`.toLocaleLowerCase().includes(q)))
  const future = filtered.filter((row) => upcoming(row, now)).sort((a, b) => a.date.localeCompare(b.date))
  const history = filtered.filter((row) => !upcoming(row, now)).sort((a, b) =>
    b.date.localeCompare(a.date) || (b.occurredAt ?? '').localeCompare(a.occurredAt ?? ''))
  const files = `${BASE_PATH}/datasets/btc/${EVENT_TABLE}`
  const price = `/metrics/${SPARKLINE_PRICE_METRIC_ID}/`
  const chartLink = (id?: string) => {
    const query = new URLSearchParams()
    if (id) query.set('event', id)
    if (locale) query.set('lang', 'en')
    return `${price}${query.size ? `?${query}` : ''}#price-events`
  }
  const reset = () => setMore({ future: PAGE, history: PAGE })
  const options = (pairs: Record<string, readonly string[]>): [string, string][] => [
    ['', t.allOptions], ...Object.entries(pairs).map(([id, labels]): [string, string] => [id, labels[locale] ?? id]),
  ]
  return <div lang={locale ? 'en' : 'zh'} data-event-directory>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
      <Language locale={locale} setLocale={setLocale} />
    </header>
    <p className="mt-2 text-sm text-ink-muted">{t.description}</p>
    <Coverage index={index} now={now} locale={locale} />
    <nav className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
      <Link href={chartLink()} prefetch={false} className="underline">{locale ? 'Price and events' : '价格与事件'}</Link>
      <Link href={`/datasets/${EVENT_TABLE}/`} className="underline">{t.download}</Link>
      <a href={`${files}/full.csv`} className="underline">CSV</a>
      <a href={`${files}/full.parquet`} className="underline">Parquet</a>
      <a href={`${files}/dictionary.md`} className="underline">{t.dictionary}</a>
    </nav>
    <div className="mt-6 grid gap-3 border-y border-rule py-4 sm:grid-cols-2 lg:grid-cols-4">
      <Select label={t.dates} value={range} setValue={(v) => { setRange(v as Range); reset() }} options={[
        ['this',t.today], ['last',t.last], ['30',t.recent], ['year',t.year], ['all',t.full], ['custom',t.custom],
      ]} />
      <Select label={t.category} value={category} setValue={(v) => { setCategory(v); reset() }} options={options(eventCategories)} />
      <Select label={t.importance} value={importance} setValue={(v) => { setImportance(v); reset() }} options={options(eventImportance)} />
      <Select label={t.status} value={status} setValue={(v) => { setStatus(v); reset() }} options={options(eventStatuses)} />
      {range === 'custom' ? <>
        <label className="min-w-0 text-sm">{t.from}<input type="date" max={end || undefined} value={start} onChange={(e) => { setStart(e.target.value); reset() }} className="mt-1 block w-full min-w-0 border border-rule bg-surface px-2 py-1.5" /></label>
        <label className="min-w-0 text-sm">{t.through}<input type="date" min={start || undefined} value={end} onChange={(e) => { setEnd(e.target.value); reset() }} className="mt-1 block w-full min-w-0 border border-rule bg-surface px-2 py-1.5" /></label>
      </> : null}
      <label className="min-w-0 text-sm sm:col-span-2">{t.search}<input type="search" value={search} onChange={(e) => { setSearch(e.target.value); reset() }} className="mt-1 block w-full min-w-0 border border-rule bg-surface px-2 py-1.5" /></label>
    </div>
    {!filtered.length && !hasSourceProblem(index, now) ? <p className="mt-4 text-sm text-ink-muted">{t.empty}</p> : null}
    {([['future',future,t.upcoming],['history',history,t.history]] as const).map(([group, rows, title]) =>
      rows.length > 0 ? <section key={group} data-event-group={group} className="mt-6 bg-surface">
        <h2 className="border-b border-rule pb-2 text-lg font-semibold">{title}</h2>
        <ul className="divide-y divide-rule">{rows.slice(0, more[group]).map((event) =>
          <li key={event.id} data-event-id={event.id} className="py-3">
            <EventHeading event={event} locale={locale} now={now} />
            <p className="mt-1 break-words text-sm text-ink-muted">{locale ? event.summaryEn : event.summaryZh}</p>
            <dl className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted">
              {event.values?.map((value) => <div key={value.key}>
                <dt className="inline font-mono">{value.key}</dt>{' '}
                <dd className="inline">{value.value} {value.unit} · {t.vintage[value.vintage]}</dd>
              </div>)}
              {event.previousValue !== undefined ? <div><dt className="inline">{t.previous}</dt>{' '}<dd className="inline">{event.previousValue} {event.values?.[0]?.unit}</dd></div> : null}
            </dl>
            <div className="mt-2 flex flex-wrap gap-x-3 text-xs text-ink-muted">
              {event.sources[0] ? <a href={event.sources[0].url} className="underline">{t.source} · {event.sources[0].name}</a> : null}
              <span>{t.revision} {event.revision}</span>
              {event.status === 'occurred' ? (
                <Link className="underline" prefetch={false} href={chartLink(event.id)}>
                  {locale ? 'View price around event' : '定位价格区间'}
                </Link>
              ) : null}
            </div>
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-ink-muted">{t.details}</summary>
              <EventDetails event={event} locale={locale} />
            </details>
          </li>,
        )}</ul>
        {more[group] < rows.length ? <button type="button" className="mt-3 border border-rule px-3 py-1 text-sm" onClick={() => setMore({ ...more, [group]: more[group] + PAGE })}>{t.load} · {rows.length - more[group]}</button> : null}
      </section> : null,
    )}
  </div>
}

function EventDetails({ event, locale }: { event: EventRow; locale: EventLocale }) {
  const t = copy[locale]
  const items = [
    [t.scheduled, event.scheduledAt ?? (event.status !== 'occurred' ? event.date : undefined)],
    [t.original, event.firstScheduledAt ?? event.firstScheduledDate], [t.happened, event.occurredAt ?? (event.status === 'occurred' ? event.date : undefined)],
    [t.announced, event.announcedAt], [t.available, event.availableAt], [t.period, event.period], [t.tracked, event.firstSeenAt],
    [t.basis, `${eventImportance[event.importance][locale]} · ${event.importanceReason}`], [t.curator, event.curator],
  ]
  return <div className="ml-4 mt-2">
    {event.isBackfilled ? <p className="text-xs text-ink-muted">{t.backfill}</p> : null}
    <dl className="my-2 grid gap-1 text-xs sm:grid-cols-2">{items.map(([label, value]) =>
      <div key={label} className="break-words"><dt className="inline text-ink-muted">{label}</dt>{' '}<dd className="inline font-mono">{value ?? '—'}</dd></div>,
    )}</dl>
    <ul className="space-y-1 text-xs">{event.sources.map((source) => <li key={source.url} className="break-words">
      <a href={source.url} className="underline">{source.name}</a>{' · '}{source.license}
    </li>)}</ul>
  </div>
}
