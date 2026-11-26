/**
 * 从已经发布的 JSON 读取序列，并保留数值原文。
 *
 * JSON.parse 会把数字收成双精度。原文里的十进制要原样进 CSV，
 * 不能先解析再按默认格式打印，否则末位会换一套写法。
 */

import { readFileSync } from 'node:fs'

import { UNITS, type MetricContract, type SourceRef, type Unit } from '@slowmoonship/metrics'

const TOKEN =
  /"ts"\s*:\s*(-?\d+)\s*,\s*"value"\s*:\s*(null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/g

export type LoadedPoint = Readonly<{
  dt: string
  ts: number
  raw: string | null
  value: number | null
}>

export type LoadedSeries = Readonly<{
  id: string
  byDay: ReadonlyMap<string, LoadedPoint>
  sourceTime: string | null
  ingestedAt: string | null
  stale: boolean
  warnings: readonly string[]
  sources: readonly SourceRef[]
  contract: MetricContract | null
}>

const DAY_SECONDS = 86_400

export function utcDate(ts: number): string {
  const day = Math.floor(ts / DAY_SECONDS)
  return new Date(day * DAY_SECONDS * 1000).toISOString().slice(0, 10)
}

const AGGREGATIONS = ['sum', 'mean', 'last', 'none'] as const
const WINDOWS = ['calendar-day-utc', 'rolling-24h', 'block-144', 'point', 'us-equity-close'] as const

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  if (typeof value !== 'string') return null
  for (const item of allowed) {
    if (item === value) return item
  }
  return null
}

function asContract(value: unknown): MetricContract | null {
  if (typeof value !== 'object' || value === null) return null
  const row = value as Record<string, unknown>
  const unit: Unit | null = oneOf(row['unit'], UNITS)
  const aggregation = oneOf(row['aggregation'], AGGREGATIONS)
  const window = oneOf(row['window'], WINDOWS)
  if (unit === null || aggregation === null || window === null || typeof row['scale'] !== 'number') return null
  const label = row['labelSemantics']
  return {
    unit,
    scale: row['scale'],
    aggregation,
    window,
    labelSemantics: typeof label === 'string' ? label : 'n/a',
  }
}

function asSources(value: unknown): SourceRef[] {
  if (!Array.isArray(value)) return []
  const sources: SourceRef[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue
    const row = item as Record<string, unknown>
    if (typeof row['provider'] !== 'string') continue
    const licenseRaw = row['license']
    let license: SourceRef['license']
    if (typeof licenseRaw === 'object' && licenseRaw !== null) {
      const licenseRow = licenseRaw as Record<string, unknown>
      if (typeof licenseRow['name'] === 'string' && typeof licenseRow['url'] === 'string') {
        license = { name: licenseRow['name'], url: licenseRow['url'] }
      }
    }
    sources.push({
      provider: row['provider'],
      ...(typeof row['metric'] === 'string' ? { metric: row['metric'] } : {}),
      ...(typeof row['endpoint'] === 'string' ? { endpoint: row['endpoint'] } : {}),
      auth: row['auth'] === 'apiKey' ? 'apiKey' : 'none',
      labelConfidence:
        row['labelConfidence'] === 'heuristic' || row['labelConfidence'] === 'unknown'
          ? row['labelConfidence']
          : 'verified',
      ...(license ? { license } : {}),
    })
  }
  return sources
}

/** 读取一份指标或父序列。点数、时间戳和原文对不上就拒绝，避免静默少行。 */
export function loadSeries(file: string, id: string): LoadedSeries {
  const text = readFileSync(file, 'utf8')
  const parsed: unknown = JSON.parse(text)
  if (typeof parsed !== 'object' || parsed === null || !Array.isArray((parsed as { points?: unknown }).points)) {
    throw new Error(`${file} 没有 points 数组`)
  }
  const record = parsed as Record<string, unknown>
  const jsonPoints = record['points'] as unknown[]
  const tokens = [...text.matchAll(TOKEN)]
  if (tokens.length !== jsonPoints.length) {
    throw new Error(`${file} 的数值原文有 ${tokens.length} 处，JSON 点数是 ${jsonPoints.length}`)
  }
  const byDay = new Map<string, LoadedPoint>()
  for (let i = 0; i < jsonPoints.length; i += 1) {
    const point = jsonPoints[i]
    const token = tokens[i]
    if (typeof point !== 'object' || point === null || !token) {
      throw new Error(`${file} 第 ${i} 个点无法读取`)
    }
    const row = point as Record<string, unknown>
    const ts = row['ts']
    const value = row['value']
    const tokenTs = token[1]
    const tokenRaw = token[2]
    if (typeof ts !== 'number' || tokenTs === undefined || tokenRaw === undefined) {
      throw new Error(`${file} 第 ${i} 个点缺少时间或取值`)
    }
    if (Number(tokenTs) !== ts) {
      throw new Error(`${file} 第 ${i} 个点的时间原文与 JSON 不一致`)
    }
    const raw = tokenRaw === 'null' ? null : tokenRaw
    if (raw === null) {
      if (value !== null) throw new Error(`${file} ${utcDate(ts)} 的原文是 null，JSON 却不是`)
    } else if (typeof value !== 'number' || !Object.is(Number(raw), value)) {
      throw new Error(`${file} ${utcDate(ts)} 的原文 ${raw} 与 JSON 数值不一致`)
    }
    const dt = utcDate(ts)
    if (byDay.has(dt)) throw new Error(`${file} 在 ${dt} 有多于一个点`)
    byDay.set(dt, { dt, ts, raw, value: raw === null ? null : value })
  }
  return {
    id,
    byDay,
    sourceTime: typeof record['sourceTime'] === 'string' ? record['sourceTime'] : null,
    ingestedAt: typeof record['ingestedAt'] === 'string' ? record['ingestedAt'] : null,
    stale: record['stale'] === true,
    warnings: Array.isArray(record['warnings'])
      ? record['warnings'].filter((item): item is string => typeof item === 'string')
      : [],
    sources: asSources(record['sources']),
    contract: asContract(record['contract']),
  }
}
