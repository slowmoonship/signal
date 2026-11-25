/**
 * 增量协议与 dwd_btc_daily 的小样本。
 *
 * 真实全量另有对账测试。这里把日期缩短、修订、重复执行和重建走完。
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { parquetReadObjects } from 'hyparquet'
import { afterEach, describe, expect, it } from 'vitest'

import { registry } from '@slowmoonship/metrics'

import { DWD_COLUMNS } from '../src/columns.js'
import { applyDeltas, parseCsv, parseDeltaCsv, unzip } from '../src/encode.js'
import { exportDwdBtcDaily } from '../src/export-dwd.js'

const DAY = 86_400
const BASE = Math.floor(Date.parse('2026-11-01T00:00:00Z') / 1000)
const day = (index: number): number => BASE + index * DAY

const LICENSE = {
  name: 'CC BY-NC 4.0',
  url: 'https://creativecommons.org/licenses/by-nc/4.0/',
}

let root = ''

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true })
})

function valuesFor(name: string, index: number): number | null {
  if (name === 'price_usd' && index === 1) return null
  if (name === 'exchange_inflow_btc') return [10, 5, 0][index] ?? null
  if (name === 'exchange_outflow_btc') return [4, 1, 0][index] ?? null
  if (name === 'exchange_netflow_btc') return [6, 4, 0][index] ?? null
  return [10, 1, 0][index] ?? null
}

function writeInputs(dataDir: string, mutate?: (name: string, points: { ts: number; value: number | null }[]) => { ts: number; value: number | null }[]): void {
  mkdirSync(join(dataDir, 'sources'), { recursive: true })
  for (const spec of DWD_COLUMNS) {
    const contract = spec.kind === 'metric'
      ? registry.get(spec.id).contract
      : {
          unit: 'btc' as const,
          scale: 1,
          aggregation: 'sum' as const,
          window: 'calendar-day-utc' as const,
          labelSemantics: 'provider exchange-address cluster labels',
        }
    let points = [0, 1, 2].map((index) => ({ ts: day(index), value: valuesFor(spec.name, index) }))
    if (mutate) points = mutate(spec.name, points)
    const body = {
      ...(spec.kind === 'metric' ? { metricId: spec.id } : { seriesId: spec.id, usedBy: ['exchange-netflow'] }),
      asset: 'btc',
      contract,
      points,
      sourceTime: '2026-11-03T00:00:00.000Z',
      ingestedAt: '2026-11-04T00:00:00.000Z',
      stale: false,
      sources: [
        {
          provider: 'Coin Metrics',
          metric: spec.kind === 'source' ? spec.id : registry.get(spec.id).sources[0]?.metric ?? spec.id,
          endpoint: 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics',
          auth: 'none',
          labelConfidence: spec.name.startsWith('exchange_') ? 'heuristic' : 'verified',
          license: LICENSE,
        },
      ],
      warnings: [],
    }
    const path = spec.kind === 'metric' ? join(dataDir, `${spec.id}.json`) : join(dataDir, 'sources', `${spec.id}.json`)
    writeFileSync(path, JSON.stringify(body, null, 2))
  }
}

async function parquetRows(file: string): Promise<Record<string, unknown>[]> {
  const buf = readFileSync(file)
  const copy = new ArrayBuffer(buf.byteLength)
  new Uint8Array(copy).set(buf)
  return parquetReadObjects({ file: copy })
}

describe('dwd_btc_daily 发布协议', () => {
  it('空值保持为空，零仍是零，净流入等于父序列之差', async () => {
    root = mkdtempSync(join(tmpdir(), 'signal-opendata-'))
    const dataDir = join(root, 'data')
    const outRoot = join(root, 'datasets')
    writeInputs(dataDir)
    const result = exportDwdBtcDaily({
      dataDir,
      outRoot,
      releaseDate: '2026-11-25',
      publishedAt: '2026-11-25T15:00:00.000Z',
    })
    expect(result.status).toBe('created')
    expect(result.columns).toHaveLength(15)
    expect(result.manifest.baseline.isBackfilled).toBe(true)
    expect(result.manifest.deltas).toHaveLength(0)
    const csv = readFileSync(join(outRoot, 'btc/dwd_btc_daily/full.csv'), 'utf8')
    expect(csv).not.toContain('null')
    const lines = csv.trim().split('\n')
    expect(lines).toHaveLength(4)
    const header = lines[0]?.split(',') ?? []
    const priceIndex = header.indexOf('price_usd')
    const second = lines[2]?.split(',') ?? []
    expect(second[priceIndex]).toBe('')
    const third = lines[3]?.split(',') ?? []
    expect(third[header.indexOf('exchange_inflow_btc')]).toBe('0')
    const rows = await parquetRows(join(outRoot, 'btc/dwd_btc_daily/full.parquet'))
    expect(rows).toHaveLength(3)
    expect(rows[1]?.['price_usd']).toBeNull()
    expect(rows[2]?.['exchange_inflow_btc']).toBe(0)
    expect(result.quality.netflow).toEqual({ compared: 3, mismatches: 0 })
    const dates = lines.slice(1).map((line) => line.split(',')[0])
    expect(new Set(dates).size).toBe(dates.length)
    expect(dates).toEqual([...dates].sort())
  })

  it('日更变短时保留旧日期，修订进入增量，重复执行不产生新行', async () => {
    root = mkdtempSync(join(tmpdir(), 'signal-opendata-'))
    const dataDir = join(root, 'data')
    const outRoot = join(root, 'datasets')
    writeInputs(dataDir)
    const first = exportDwdBtcDaily({
      dataDir,
      outRoot,
      releaseDate: '2026-11-25',
      publishedAt: '2026-11-25T15:00:00.000Z',
    })
    const baselineCsv = readFileSync(join(outRoot, 'btc/dwd_btc_daily/full.csv'), 'utf8')
    writeInputs(dataDir, (name, points) => {
      const rest = points.filter((point) => point.ts !== day(0))
      if (name === 'price_usd') {
        return rest.map((point) => (point.ts === day(2) ? { ...point, value: 3 } : point))
      }
      return rest
    })
    const second = exportDwdBtcDaily({
      dataDir,
      outRoot,
      releaseDate: '2026-11-26',
      publishedAt: '2026-11-26T04:37:00.000Z',
    })
    expect(second.status).toBe('revised')
    expect(second.rows).toBe(first.rows)
    expect(second.manifest.baseline.sha256.csv).toBe(first.manifest.baseline.sha256.csv)
    expect(second.manifest.deltas).toHaveLength(1)
    const latest = readFileSync(join(outRoot, 'btc/dwd_btc_daily/full.csv'), 'utf8')
    expect(latest.split('\n')[1]?.startsWith('2026-11-01')).toBe(true)
    expect(second.quality.retainedDates).toBe(1)
    const packed = unzip(readFileSync(join(outRoot, 'btc/dwd_btc_daily/daily/2026-11-26/delta.zip')))
    const delta = parseDeltaCsv(packed.get('rows.csv')?.toString('utf8') ?? '')
    expect(delta.rows.every((row) => row.op === 'upsert')).toBe(true)
    const revisions = JSON.parse(packed.get('revisions.json')?.toString('utf8') ?? '[]') as { dt: string; fields: { name: string; old: string | null; new: string | null }[] }[]
    const priceChange = revisions.find((row) => row.dt === '2026-11-03')?.fields.find((field) => field.name === 'price_usd')
    expect(priceChange).toEqual({ name: 'price_usd', old: '0', new: '3' })
    const again = exportDwdBtcDaily({
      dataDir,
      outRoot,
      releaseDate: '2026-11-26',
      publishedAt: '2026-11-26T05:00:00.000Z',
    })
    expect(again.status).toBe('unchanged')
    expect(again.manifest.deltas).toHaveLength(1)
    const rebuilt = applyDeltas(parseCsv(baselineCsv).rows, [delta.rows])
    expect(rebuilt.map((row) => row.dt)).toEqual(parseCsv(latest).rows.map((row) => row.dt))
    expect(rebuilt.map((row) => row.cells['price_usd'])).toEqual(parseCsv(latest).rows.map((row) => row.cells['price_usd']))
  })

  it('同一天的第二份修订不覆盖已经写好的增量包', () => {
    root = mkdtempSync(join(tmpdir(), 'signal-opendata-'))
    const dataDir = join(root, 'data')
    const outRoot = join(root, 'datasets')
    writeInputs(dataDir)
    exportDwdBtcDaily({ dataDir, outRoot, releaseDate: '2026-11-25', publishedAt: '2026-11-25T15:00:00.000Z' })
    writeInputs(dataDir, (name, points) => (
      name === 'price_usd' ? points.map((point) => (point.ts === day(2) ? { ...point, value: 4 } : point)) : points
    ))
    exportDwdBtcDaily({ dataDir, outRoot, releaseDate: '2026-11-26', publishedAt: '2026-11-26T04:37:00.000Z' })
    const firstZip = readFileSync(join(outRoot, 'btc/dwd_btc_daily/daily/2026-11-26/delta.zip'))
    writeInputs(dataDir, (name, points) => (
      name === 'price_usd' ? points.map((point) => (point.ts === day(2) ? { ...point, value: 8 } : point)) : points
    ))
    const third = exportDwdBtcDaily({ dataDir, outRoot, releaseDate: '2026-11-26', publishedAt: '2026-11-26T06:00:00.000Z' })
    expect(third.manifest.deltas.map((delta) => delta.revision)).toEqual([1, 2])
    expect(readFileSync(join(outRoot, 'btc/dwd_btc_daily/daily/2026-11-26/delta.zip')).equals(firstZip)).toBe(true)
    expect(existsSync(join(outRoot, 'btc/dwd_btc_daily/daily/2026-11-26/r2/delta.zip'))).toBe(true)
  })

  it('删除标记会从重建结果里拿掉该日', () => {
    const baseline = [{ dt: '2026-11-01', cells: { price_usd: '1' } }, { dt: '2026-11-02', cells: { price_usd: '2' } }]
    const next = applyDeltas(baseline, [[{ op: 'delete', dt: '2026-11-01', cells: { price_usd: null } }]])
    expect(next.map((row) => row.dt)).toEqual(['2026-11-02'])
  })

  it('许可无法确认的列不进入下载，其他列照常发布', () => {
    root = mkdtempSync(join(tmpdir(), 'signal-opendata-'))
    const dataDir = join(root, 'data')
    const outRoot = join(root, 'datasets')
    writeInputs(dataDir)
    const fees = join(dataDir, 'fees-total.json')
    const parsed = JSON.parse(readFileSync(fees, 'utf8')) as { sources: { license?: unknown }[] }
    const source = parsed.sources[0]
    if (!source) throw new Error('测试夹具缺少来源')
    delete source.license
    writeFileSync(fees, JSON.stringify(parsed, null, 2))
    const result = exportDwdBtcDaily({
      dataDir,
      outRoot,
      releaseDate: '2026-11-25',
      publishedAt: '2026-11-25T15:00:00.000Z',
    })
    expect(result.withheld.map((column) => column.name)).toContain('total_fees_btc')
    expect(result.columns).toContain('price_usd')
    expect(result.columns).not.toContain('total_fees_btc')
    const license = readFileSync(join(outRoot, 'btc/dwd_btc_daily/LICENSE.md'), 'utf8')
    expect(license).toContain('CC BY-NC 4.0')
    expect(license).toContain('不约束 Signal 仓库里的代码')
    expect(license).toContain('不得把本数据集声明为 MIT')
  })
})
