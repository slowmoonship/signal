/**
 * 详情页的历史曲线。
 *
 * 为什么是手写 SVG 而不是 lightweight-charts：
 * - 页面是构建期静态生成的（ADR-004），交互式图表库带来的客户端 JS 没有用武之地；
 * - 只有一条折线、一组刻度，第三方库的重型能力用不上；
 * - 视觉红线要求纯灰阶、1px 线、无渐变无阴影，自绘最容易保证。
 *
 * 缺失值画成**断线**，而不是连线或填零：
 * 连起来等于声称"缺失那天也有这个数"，填零等于断言当天是零。
 */

import type { ReactNode } from 'react'

import {
  formatAxisTick,
  formatValue,
  logMajorTicks,
  type Locale,
  type MetricDefinition,
  type SeriesPoint,
} from '@slowmoonship/metrics'

import { getDictionary } from '@/i18n/dictionaries'
import { formatUtcDay } from '@/lib/format-time'

import { TimeAxis } from './TimeAxis'

const VIEW_W = 760
const VIEW_H = 220
const PAD = { top: 12, right: 56, bottom: 24, left: 8 }
const TIMELINE_LEFT = 60
const TIMELINE_RIGHT = 110

export function chartFraction(ts: number, first: number, last: number) {
  return (ts - first) / Math.max(1, last - first)
}

export function timelinePosition(fraction: number) {
  return (TIMELINE_LEFT + fraction * (VIEW_W - TIMELINE_LEFT - TIMELINE_RIGHT)) / VIEW_W
}

type Props = {
  readonly def: Pick<MetricDefinition, 'category' | 'format' | 'name'>
  readonly locale: Locale
  readonly points: readonly SeriesPoint[]
  readonly logarithmic?: boolean
  readonly timeline?: { first: number; last: number; markers: ReactNode; noData: string; windowLabel: string; latestLabel: string; scaleLabel: string }
}

export function MetricChart({ def, locale, points, logarithmic = false, timeline }: Props) {
  const t = getDictionary()
  const plottable = ({ value }: SeriesPoint) => value !== null && (!logarithmic || value > 0)
  const known = points.filter(plottable)

  if (known.length === 0 && !timeline) {
    return <p className="py-8 text-sm text-ink-muted">{t.chartNoData}</p>
  }

  if (known.length === 1 && !timeline) {
    const only = known[0]
    const value = only ? formatValue(only.value, def.format, locale) : null
    return (
      <div className="py-8">
        <p className="font-mono text-2xl tabular-nums">
          {value ?? '—'}
          <span className="ml-3 text-xs text-ink-subtle">
            {only ? formatUtcDay(only.ts) : ''}
          </span>
        </p>
        <p className="mt-3 max-w-prose text-sm text-ink-muted">{t.chartSinglePoint}</p>
      </div>
    )
  }

  const firstTs = timeline?.first ?? points[0]?.ts ?? 0
  const lastTs = timeline?.last ?? points[points.length - 1]?.ts ?? 1
  const axisValue = logarithmic ? Math.log10 : (value: number) => value
  const values = known.flatMap(({ value }) => value === null ? [] : [axisValue(value)])
  const rawMin = values.length ? Math.min(...values) : 0
  const rawMax = values.length ? Math.max(...values) : 1
  // 常量序列（真实存在，例如连续多日净流入恰好为 0）不该被除零放大，
  // 也不该画成一条贴边的直线假装有波动：给它一个人造量程并在轴上体现。
  const flat = rawMax === rawMin
  const pad = flat ? Math.max(1, Math.abs(rawMax) * 0.1) : (rawMax - rawMin) * 0.08
  // 底部只在数据本身有负值时才留白。
  //
  // 价格从 0.086 涨到 134,000 时，8% 的下边距就是 −10,720 美元——
  // 轴上于是出现一个 "-11K" 的刻度，等于宣称比特币有过负的价格。
  // 非负序列的下界就取它自己的最小值：既不撒谎，也不把曲线压扁
  // （像"出块数"这种 132–144 的窄区间序列，把下界钉到 0 就没得看了）。
  const min = logarithmic || rawMin >= 0 ? rawMin : rawMin - pad
  const max = rawMax + pad

  const left = timeline ? TIMELINE_LEFT : PAD.left
  const right = timeline ? TIMELINE_RIGHT : PAD.right
  const x = (ts: number): number => {
    const fraction = chartFraction(ts, firstTs, lastTs)
    return timeline ? timelinePosition(fraction) * VIEW_W : left + fraction * (VIEW_W - left - PAD.right)
  }
  const y = (v: number): number =>
    PAD.top + (1 - (v - min) / (max - min || 1)) * (VIEW_H - PAD.top - PAD.bottom)

  // 日频序列超过 1.5 天就是缺口，中间不能连成“那天也有这个数”。
  // Strategy 的数字按周或按简报到来，7 到 21 天是下一笔披露，不是丢了一天。
  // 再长的空洞仍然断开，避免把几个月没披露画成一条直线。
  const gapSeconds = def.category === 'strategy' ? 86_400 * 22 : 86_400 * 1.5
  const segments: string[] = []
  const singles: SeriesPoint[] = []
  let current: string[] = []
  let previous: SeriesPoint | null = null
  const flush = (): void => {
    if (current.length > 1) segments.push(current.join(' '))
    else if (timeline && current.length === 1 && previous) singles.push(previous)
    current = []
  }
  for (const p of points) {
    if (p.value === null || !plottable(p)) {
      flush()
      previous = null
      continue
    }
    if (previous && p.ts - previous.ts > gapSeconds) flush()
    current.push(`${x(p.ts).toFixed(1)},${y(axisValue(p.value)).toFixed(1)}`)
    previous = p
  }
  flush()

  const linearTicks = [min, min + (max - min) / 2, max]
  const ticks = !known.length ? [] : logarithmic ? logMajorTicks(10 ** min, 10 ** max).map(Math.log10) : linearTicks
  const axisLabel = (tick: number) => formatAxisTick(logarithmic ? 10 ** tick : tick, locale)
  const last = latestKnownPoint(known)
  const windowLabel = timeline?.windowLabel ?? t.chartWindow
  const latestLabel = timeline?.latestLabel ?? t.chartLatest
  const firstDate = formatUtcDay(firstTs)
  const lastDate = formatUtcDay(lastTs)

  return (
    <figure className="mt-2 bg-surface">
      <div className="relative">
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="w-full"
          role="img"
          aria-label={`${def.name[locale]} — ${windowLabel} ${firstDate} – ${lastDate}${timeline ? ` · ${timeline.scaleLabel}` : ''}`}
        >
          {/* 网格线最弱、数据线最重：同一张图里两者用同一套语义 token，
              明暗两态只切换取值，不切换层级关系。 */}
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={left}
                x2={VIEW_W - right}
                y1={y(tick)}
                y2={y(tick)}
                className="stroke-rule"
                strokeWidth="1"
                strokeDasharray="2 4"
              />
              {!timeline ? <text
                x={VIEW_W - PAD.right + 6}
                y={y(tick) + 3}
                className="fill-ink-subtle font-mono text-[10px]"
              >
                {axisLabel(tick)}
              </text> : null}
            </g>
          ))}

          {segments.map((seg, i) => (
            <polyline
              key={i}
              data-chart-line=""
              points={seg}
              fill="none"
              className="stroke-ink"
              strokeWidth="1"
              strokeLinejoin="round"
            />
          ))}

          {singles.filter((point) => point.ts !== last?.ts).map((point) =>
            <circle key={point.ts} cx={x(point.ts)} cy={y(axisValue(point.value ?? 0))} r="2" className="fill-ink" />,
          )}
          {last ? <circle cx={x(last.ts)} cy={y(axisValue(last.value ?? 0))} r="2" className="fill-ink" /> : null}
        </svg>
        {timeline ? ticks.map((tick) => (
          <span key={tick} className="absolute -translate-y-1/2 pl-1 font-mono text-[10px] text-ink-subtle"
            style={{ left: `${timelinePosition(1) * 100}%`, top: `${y(tick) / VIEW_H * 100}%` }}>
            {axisLabel(tick)}
          </span>
        )) : null}
      </div>
      {timeline?.markers}
      <TimeAxis firstTs={firstTs} lastTs={lastTs} inset={timeline ? [timelinePosition(0), 1 - timelinePosition(1)] : undefined} />
      {timeline && !known.length ? <p className="mt-2 text-xs text-ink-muted">{timeline.noData}</p> : null}
      <figcaption className="mt-2 flex flex-wrap justify-between gap-x-4 text-xs text-ink-muted">
        <span>
          {windowLabel} · {firstDate} – {lastDate}
        </span>
        <span className="font-mono">
          {latestLabel} ·{' '}
          {last ? (formatValue(last.value, def.format, locale) ?? '—') : '—'} @{' '}
          {last ? formatUtcDay(last.ts) : '—'}
        </span>
      </figcaption>
    </figure>
  )
}

function latestKnownPoint(points: readonly SeriesPoint[]): SeriesPoint | null {
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const p = points[i]
    if (p !== undefined && p.value !== null) return p
  }
  return null
}
