/**
 * 把差值指标的父序列落成 JSON。
 *
 * 净流入是流入减流出。只保存差，事后无法再分成两条真实序列，
 * 用差去反推会造出上游没有发布过的流入和流出。
 * 所以在已经取到父序列的同一次请求里把它写下来，不再为开放数据另打一轮。
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  ASSETS,
  type Asset,
  type MetricContract,
  type PublishedSourceSeries,
  type SeriesPoint,
  type SourceRef,
} from '@slowmoonship/metrics'

import { CoinMetricsAdapter } from '../sources/coin-metrics.js'
import type { FetchContext, SourceAdapter } from '../sources/types.js'
import { publishJson } from './atomic.js'
import { collapseToDailySamples, mergePublishedPoints } from './merge.js'

export const SOURCE_SERIES_DIR = 'sources'

const EXCHANGE_FLOW_SERIES = ['FlowInExNtv', 'FlowOutExNtv'] as const

export function sourceSeriesFile(publishDir: string, seriesId: string): string {
  return join(publishDir, SOURCE_SERIES_DIR, `${seriesId}.json`)
}

function laterIso(incoming: string, previous: string | undefined): string {
  if (!previous) return incoming
  const nextMs = Date.parse(incoming)
  const prevMs = Date.parse(previous)
  if (!Number.isFinite(prevMs)) return incoming
  if (!Number.isFinite(nextMs)) return previous
  return nextMs >= prevMs ? incoming : previous
}

function readPrevious(file: string): PublishedSourceSeries | null {
  if (!existsSync(file)) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`父序列 ${file} 无法解析，拒绝覆盖：${String(error)}`, { cause: error })
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`父序列 ${file} 不是对象，拒绝覆盖`)
  }
  const record = parsed as Record<string, unknown>
  if (typeof record['seriesId'] !== 'string' || !Array.isArray(record['points'])) {
    throw new Error(`父序列 ${file} 缺少 seriesId 或 points，拒绝覆盖`)
  }
  const points: SeriesPoint[] = []
  for (const point of record['points']) {
    if (typeof point !== 'object' || point === null) {
      throw new Error(`父序列 ${file} 含有无法读取的点，拒绝覆盖`)
    }
    const row = point as Record<string, unknown>
    if (typeof row['ts'] !== 'number' || !Number.isFinite(row['ts'])) {
      throw new Error(`父序列 ${file} 的时间戳无效，拒绝覆盖`)
    }
    if (row['value'] !== null && typeof row['value'] !== 'number') {
      throw new Error(`父序列 ${file} 的取值既不是数也不是 null，拒绝覆盖`)
    }
    points.push({ ts: row['ts'], value: row['value'] })
  }
  const sources = Array.isArray(record['sources']) ? (record['sources'] as SourceRef[]) : []
  const usedBy = Array.isArray(record['usedBy'])
    ? record['usedBy'].filter((item): item is string => typeof item === 'string')
    : []
  const asset = record['asset']
  if (typeof asset !== 'string' || !(ASSETS as readonly string[]).includes(asset)) {
    throw new Error(`父序列 ${file} 的资产无效，拒绝覆盖`)
  }
  if (typeof record['contract'] !== 'object' || record['contract'] === null) {
    throw new Error(`父序列 ${file} 缺少口径，拒绝覆盖`)
  }
  return {
    seriesId: record['seriesId'],
    asset: asset as Asset,
    contract: record['contract'] as MetricContract,
    points,
    sourceTime: typeof record['sourceTime'] === 'string' ? record['sourceTime'] : '',
    ingestedAt: typeof record['ingestedAt'] === 'string' ? record['ingestedAt'] : '',
    stale: record['stale'] === true,
    sources,
    warnings: Array.isArray(record['warnings'])
      ? record['warnings'].filter((item): item is string => typeof item === 'string')
      : [],
    usedBy,
  }
}

/**
 * 合并后原子写入。新值为 null 时保留旧值，旧日期不因这次抓取变短。
 * 一次都没有有效点则不创建文件。
 */
export function publishSourceSeries(input: {
  publishDir: string
  seriesId: string
  asset: Asset
  contract: MetricContract
  points: readonly SeriesPoint[]
  sourceTime: string
  ingestedAt: string
  source: SourceRef
  warnings: readonly string[]
  usedBy: readonly string[]
}): PublishedSourceSeries {
  const file = sourceSeriesFile(input.publishDir, input.seriesId)
  const previous = readPrevious(file)
  const points = collapseToDailySamples(mergePublishedPoints(previous?.points ?? null, input.points))
  if (!points.some((point) => point.value !== null)) {
    if (previous) return previous
    throw new Error(`父序列 ${input.seriesId} 没有任何有效点，拒绝发布`)
  }
  const usedBy = [...new Set([...(previous?.usedBy ?? []), ...input.usedBy])]
  const next: PublishedSourceSeries = {
    seriesId: input.seriesId,
    asset: input.asset,
    contract: input.contract,
    points,
    sourceTime: laterIso(input.sourceTime, previous?.sourceTime),
    ingestedAt: input.ingestedAt,
    stale: false,
    sources: [input.source],
    warnings: input.warnings,
    usedBy,
  }
  publishJson(join(input.publishDir, SOURCE_SERIES_DIR), `${input.seriesId}.json`, next)
  return next
}

/** 只取交易所流入和流出。给首次回填用；日更走净流入那一次请求，不重复打。 */
export async function publishExchangeFlowParents(opts: {
  publishDir: string
  dryRun: boolean
  ctx: FetchContext
  adapter?: SourceAdapter
  ingestedAt?: string
}): Promise<{ seriesId: string; points: number; written: boolean }[]> {
  const adapter = opts.adapter ?? new CoinMetricsAdapter()
  const ingestedAt = opts.ingestedAt ?? new Date(opts.ctx.now()).toISOString()
  const results: { seriesId: string; points: number; written: boolean }[] = []
  for (const seriesId of EXCHANGE_FLOW_SERIES) {
    const req = { metricId: 'exchange-netflow', asset: 'btc' as const, metric: seriesId }
    if (!adapter.supports(req)) {
      throw new Error(`没有适配器能取 ${seriesId}`)
    }
    const raw = await adapter.fetch(req, opts.ctx)
    const source = adapter.sourceRef(req)
    if (opts.dryRun) {
      results.push({ seriesId, points: raw.points.length, written: false })
      continue
    }
    const written = publishSourceSeries({
      publishDir: opts.publishDir,
      seriesId,
      asset: 'btc',
      contract: raw.contract,
      points: raw.points,
      sourceTime: raw.sourceTime,
      ingestedAt,
      source,
      warnings: raw.warnings,
      usedBy: ['exchange-netflow'],
    })
    results.push({ seriesId, points: written.points.length, written: true })
  }
  return results
}
