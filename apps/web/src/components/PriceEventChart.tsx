'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { formatValue, type MetricDefinition, type SeriesPoint } from '@slowmoonship/metrics'

import { BASE_PATH } from '@/lib/base-path'
import { DAY_MS, EVENT_TABLE, eventCategories, eventImportance, utcDay } from '@/lib/events'
import { clusterEvents, daySeconds, type ChartEvent, type ChartEvidence, type EventCluster } from '@/lib/price-events'

import { chartFraction, MetricChart, timelinePosition } from './MetricChart'

const INDEX_ROOT = `${BASE_PATH}/datasets/btc/${EVENT_TABLE}/chart-events`
const DAY = DAY_MS / 1000
const ranges = ['all', 'year', '90', 'event'] as const
type Range = typeof ranges[number]
type PriceDef = Pick<MetricDefinition, 'id' | 'category' | 'format' | 'name'>

const copy = [{
  importance: '重要程度', category: '事件分类', all: '全部事件', categories: '全部分类',
  range: '时间范围', ranges: ['全部历史', '最近一年', '最近 90 日', '事件前后 30 日'],
  scale: '价格坐标', linear: '线性', log: '对数',
  loading: '正在加载历史事件…', detailLoading: '正在加载事件证据…',
  failed: '历史价格或事件索引加载失败。', detailFailed: '事件证据加载失败。', retry: '重试',
  chartWindow: 'UTC 区间', chartLatest: '区间末次价格', noPrice: '该区间无有效日均参考价',
  empty: '当前范围没有符合筛选条件的事件。', count: (n: number) => `${n} 条事件`,
  note: '精选事件按发生日（UTC）标记。完整日均参考价可能包含事件之后的行情，仅用于对照时间。',
  unavailable: '未核实', priceMissing: '缺失', eventDate: '事件发生日（UTC）',
  occurred: '发生时刻', announced: '公告时刻', available: '信息可得时刻',
  price: '同期完整日均参考价', close: '关闭事件详情', evidence: '官方来源',
  limitation: '可得时刻以官方证据为限。缺值表示尚无可核实的时刻。',
}, {
  importance: 'Importance', category: 'Event category', all: 'All events', categories: 'All categories',
  range: 'Date range', ranges: ['All history', 'Last year', 'Last 90 days', '30 days around event'],
  scale: 'Price scale', linear: 'Linear', log: 'Logarithmic',
  loading: 'Loading historical events…', detailLoading: 'Loading event evidence…',
  failed: 'Unable to load historical prices or the event index.', detailFailed: 'Unable to load event evidence.', retry: 'Retry',
  chartWindow: 'UTC range', chartLatest: 'Last price in range', noPrice: 'No daily reference price in this range',
  empty: 'No matching events in this range.', count: (n: number) => `${n} event${n === 1 ? '' : 's'}`,
  note: 'Selected events are placed on their occurrence dates (UTC). The full-day average can include prices after the event. The chart shows timing only.',
  unavailable: 'Unverified', priceMissing: 'Unavailable', eventDate: 'Occurrence date (UTC)',
  occurred: 'Occurrence time', announced: 'Announcement time', available: 'Information available at',
  price: 'Full-day reference price', close: 'Close event details', evidence: 'Official sources',
  limitation: 'Availability times depend on official evidence. An unverified time is left blank in the dataset.',
}] as const

type Copy = typeof copy[number]

async function readJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const result = await fetch(url, { signal })
  if (!result.ok) throw new Error(`HTTP ${result.status}`)
  return await result.json() as T
}

type ChartData = { points: SeriesPoint[]; events: ChartEvent[] }
type Load<T> = { data: T } | { failed: true } | null

function useChartData(metricId: string, attempt: number) {
  const [load, setLoad] = useState<Load<ChartData>>(null)
  useEffect(() => {
    const controller = new AbortController()
    void Promise.all([
      readJson<{ points: SeriesPoint[] }>(`${BASE_PATH}/data/${metricId}.json`, controller.signal),
      readJson<ChartEvent[]>(`${INDEX_ROOT}/index.json`, controller.signal),
    ]).then(([price, events]) => {
      if (controller.signal.aborted) return
      setLoad({ data: {
        points: price.points,
        events: events.filter((event) => event.date <= utcDay(Date.now())).sort((a, b) => a.date.localeCompare(b.date)),
      } })
    }).catch(() => {
      if (!controller.signal.aborted) setLoad({ failed: true })
    })
    return () => controller.abort()
  }, [metricId, attempt])
  return load
}

export function PriceEventChart({ def, initialEvent, english, setEnglish, defaultChart }: {
  def: PriceDef; initialEvent: string | null; english: boolean; setEnglish: (english: boolean) => void; defaultChart: ReactNode
}) {
  const [attempt, setAttempt] = useState(0)
  const load = useChartData(def.id, attempt)
  const t = copy[english ? 1 : 0]

  if (!load || 'failed' in load) return <>
    <p role="status" className="text-sm text-ink-muted">{load ? t.failed : t.loading}</p>
    {load ? <button type="button" className="text-sm underline" onClick={() => setAttempt(attempt + 1)}>{t.retry}</button> : null}
    {defaultChart}
  </>

  return <Chart def={def} data={load.data} initialEvent={initialEvent} english={english} setEnglish={setEnglish} />
}

function Chart({ def, data, initialEvent, english, setEnglish }: {
  def: PriceDef; data: ChartData; initialEvent: string | null; english: boolean; setEnglish: (english: boolean) => void
}) {
  const focused = data.events.find(({ id }) => id === initialEvent)
  const locale = english ? 1 : 0
  const t = copy[locale]
  const [range, setRange] = useState<Range>(focused ? 'event' : 'all')
  const [importance, setImportance] = useState<string>(focused?.importance ?? 'major')
  const [category, setCategory] = useState('')
  const [log, setLog] = useState(true)
  const [selected, setSelected] = useState<EventCluster | null>(null)
  const [width, setWidth] = useState(300)
  const figure = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    const element = figure.current
    if (!element) return
    const measure = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width)
    })
    measure.observe(element)
    return () => measure.disconnect()
  }, [])

  const earliestPrice = data.points.find((p) => p.value !== null)?.ts
  const lastPrice = data.points.findLast((p) => p.value !== null)?.ts
  const earliestEvent = daySeconds(data.events[0]?.date ?? '')
  const latestEvent = daySeconds(data.events.at(-1)?.date ?? '')
  const historyStart = Math.min(earliestPrice ?? Infinity, Number.isFinite(earliestEvent) ? earliestEvent : Infinity)
  const historyEnd = Math.max(lastPrice ?? 0, Number.isFinite(latestEvent) ? latestEvent : 0)
  const focus = focused ? daySeconds(focused.date) : historyEnd
  const first = range === 'event' ? focus - 30 * DAY : range === 'all' ? historyStart : Math.max(historyStart, historyEnd - (range === 'year' ? 365 : 90) * DAY)
  const last = range === 'event' ? focus + 30 * DAY : historyEnd
  const from = utcDay(first * 1000)
  const through = utcDay(last * 1000)
  const points = useMemo(() => data.points.filter(({ ts }) => ts >= first && ts <= last), [data.points, first, last])
  const visible = data.events.filter((event) => event.date >= from && event.date <= through
    && (!category || event.category === category) && (!importance || event.importance === importance))
  const position = (day: string) => timelinePosition(chartFraction(daySeconds(day), first, last))
  const clusters = clusterEvents(visible, (day) => width * position(day))

  function clearSelection() {
    setSelected(null)
    trigger.current?.focus()
  }

  return (
    <div ref={figure} data-price-event-chart className="pb-3">
      <div className="flex flex-wrap gap-x-4 gap-y-2 border-y border-rule py-2">
        <Filter label={t.range} value={range} onChange={(value) => { setRange(value as Range); setSelected(null) }}
          options={ranges.flatMap((key, index) => key === 'event' && !focused ? [] : [[key, t.ranges[index] ?? key] as const])} />
        <Filter label={t.importance} value={importance} onChange={(value) => { setImportance(value); setSelected(null) }}
          options={[...Object.entries(eventImportance).map(([key, labels]) => [key, labels[locale]] as const), ['', t.all]]} />
        <Filter label={t.category} value={category} onChange={(value) => { setCategory(value); setSelected(null) }}
          options={[['', t.categories], ...Object.entries(eventCategories).map(([key, labels]) => [key, labels[locale]] as const)]} />
        <Filter label={t.scale} value={log ? 'log' : 'linear'} onChange={(value) => setLog(value === 'log')}
          options={[['linear', t.linear], ['log', t.log]]} />
        <button type="button" lang={english ? 'zh' : 'en'} className="self-end text-xs underline" onClick={() => setEnglish(!english)}>
          {english ? '中文' : 'English'}
        </button>
      </div>
      {focused && range === 'event' ? (
        <p className="mt-2 text-xs text-ink-muted">
          <time dateTime={focused.date} className="font-mono">{focused.date} UTC</time>{' · '}
          {english ? focused.titleEn : focused.titleZh}
        </p>
      ) : null}
      <MetricChart def={def} locale={english ? 'en' : 'zh'} points={points} logarithmic={log} timeline={{
        first, last, noData: t.noPrice, windowLabel: t.chartWindow, latestLabel: t.chartLatest, scaleLabel: log ? t.log : t.linear,
        markers: <div className="relative h-10 border-b border-rule" aria-label={english ? 'Event markers' : '事件标记'}>
          {clusters.map((cluster) => {
            const { first, last, events } = cluster
            const title = events.length === 1 && events[0]
              ? `${first} · ${english ? events[0].titleEn : events[0].titleZh}`
              : `${clusterLabel(cluster)} · ${t.count(events.length)}`
            const located = range === 'event' && events.some((event) => event.id === focused?.id)
            return <div key={first}>
              {last !== first ? <span aria-hidden="true" className="absolute bottom-0 border-b-2 border-rule-strong"
                style={{ left: `${position(first) * 100}%`, width: `${(position(last) - position(first)) * 100}%` }} /> : null}
              <button
                type="button" title={title} aria-label={title} aria-expanded={selected?.first === first} aria-controls={selected?.first === first ? "price-event-details" : undefined}
                data-price-event-marker data-first={first} data-last={last} data-count={events.length} data-located={located || undefined}
                className="absolute inset-y-0 flex w-10 -translate-x-1/2 items-center justify-center gap-0.5 font-mono text-[10px] text-ink-muted hover:text-ink aria-expanded:text-ink data-[located=true]:font-semibold data-[located=true]:text-ink"
                style={{ left: `${position(first) * 100}%` }}
                onClick={(e) => { trigger.current = e.currentTarget; setSelected(cluster) }}
              >
                <svg aria-hidden="true" viewBox="0 0 10 10" className={located ? 'size-2.5' : 'size-1.5'}>
                  <circle cx="5" cy="5" r="5" className="fill-current" />
                </svg>
                {events.length > 1 ? events.length : null}
              </button>
            </div>
          })}
        </div>,
      }} />
      <p aria-live="polite" data-visible-events={visible.length} className="mt-2 text-xs text-ink-muted">
        {visible.length ? t.count(visible.length) : t.empty} · {t.note}
      </p>
      {selected ? <SelectedEvents key={selected.first} cluster={selected} price={data.points} def={def} locale={locale} close={clearSelection} /> : null}
    </div>
  )
}

function Filter({ label, value, options, onChange }: {
  label: string; value: string; options: readonly (readonly [string, string])[]; onChange: (value: string) => void
}) {
  return <label className="flex min-w-0 items-center gap-2 text-xs text-ink-muted">
    {label}
    <select value={value} onChange={(e) => onChange(e.target.value)} className="min-w-0 border border-rule bg-surface p-1 text-ink">
      {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  </label>
}

function clusterLabel({ first, last }: EventCluster) {
  return first === last ? first : `${first} – ${last}`
}

function SelectedEvents({ cluster, price, def, locale, close }: {
  cluster: EventCluster; price: SeriesPoint[]; def: PriceDef; locale: 0 | 1; close: () => void
}) {
  const t = copy[locale]
  const closeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => closeButton.current?.focus(), [])

  return <section id="price-event-details" className="mt-3 border border-rule p-3" aria-label={clusterLabel(cluster)}
    onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-mono text-sm font-medium">{clusterLabel(cluster)} UTC · {t.count(cluster.events.length)}</h2>
      <button type="button" className="min-h-8 text-xs underline" ref={closeButton} onClick={close}>{t.close}</button>
    </div>
    <ul className="divide-y divide-rule">
      {cluster.events.map((event) => {
        const detail = <Evidence event={event} t={t} locale={locale} daily={price.find(({ ts }) => ts === daySeconds(event.date))?.value ?? null} def={def} />
        const title = locale ? event.titleEn : event.titleZh
        return <li key={event.id} data-price-event-id={event.id} className="py-2">
          {cluster.events.length === 1 ? <><h3 className="break-words text-sm font-medium">{title}</h3>{detail}</>
            : <details><summary className="cursor-pointer break-words text-sm">{event.date} · {title}</summary>{detail}</details>}
        </li>
      })}
    </ul>
  </section>
}

function Evidence({ event, t, locale, daily, def }: {
  event: ChartEvent; t: Copy; locale: 0 | 1; daily: number | null; def: PriceDef
}) {
  const [load, setLoad] = useState<Load<ChartEvidence>>(null)
  const [attempt, setAttempt] = useState(0)
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const details = host.current?.closest('details')
    const controller = new AbortController()
    let requested = false
    function fetchEvidence() {
      if (details && !details.open || requested) return
      requested = true
      void readJson<ChartEvidence[]>(`${INDEX_ROOT}/${event.date.slice(0, 4)}.json`, controller.signal)
        .then((rows) => {
          if (controller.signal.aborted) return
          const data = rows.find((row) => row.id === event.id)
          setLoad(data ? { data } : { failed: true })
        })
        .catch(() => { if (!controller.signal.aborted) setLoad({ failed: true }) })
    }
    fetchEvidence()
    details?.addEventListener('toggle', fetchEvidence)
    return () => {
      controller.abort()
      details?.removeEventListener('toggle', fetchEvidence)
    }
  }, [event.date, event.id, attempt])

  const data = load && 'data' in load ? load.data : null
  return <div ref={host} className="mt-2 space-y-2 break-words text-xs text-ink-muted">
    <p>{eventCategories[event.category][locale]} · {eventImportance[event.importance][locale]}</p>
    <dl className="grid gap-1 sm:grid-cols-2">
      <Datum label={t.eventDate} value={event.date} />
      <Datum label={t.price} value={formatValue(daily, def.format, locale ? 'en' : 'zh') ?? t.priceMissing} />
      {data ? <>
        <Datum label={t.occurred} value={data.occurredAt ?? t.unavailable} />
        <Datum label={t.announced} value={data.announcedAt ?? t.unavailable} />
        <Datum label={t.available} value={data.availableAt ?? t.unavailable} />
      </> : null}
    </dl>
    {data ? <>
      <p>{locale ? data.summaryEn : data.summaryZh}</p>
      <p>{t.limitation}</p>
      <ul aria-label={t.evidence} className="space-y-1">{data.sources.map((source) => <li key={source.url}>
        <a href={source.url} className="underline">{source.name}</a>{' · '}{source.license}
      </li>)}</ul>
    </> : <p role="status">{load ? t.detailFailed : t.detailLoading}
      {load ? <> <button type="button" className="underline" onClick={() => { setLoad(null); setAttempt(attempt + 1) }}>{t.retry}</button></> : null}
    </p>}
  </div>
}

function Datum({ label, value }: { label: string; value: string }) {
  return <div><dt className="inline">{label}</dt>{' '}<dd className="inline font-mono text-ink">{value}</dd></div>
}
