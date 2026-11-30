import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  FEATURE_SPECS,
  computeAllFeatures,
  computeFeature,
  realizedVol,
  realizedVolSeries,
  type SeriesPoint,
} from '@slowmoonship/metrics'
import { afterAll, describe, expect, it } from 'vitest'

import { parseCsv } from '../src/encode.js'
import { ensureGeneratedFull } from '../src/materialize.js'
import { exportBtcMarketFeaturesDaily } from '../src/export-features.js'
import { exportBtcIndicatorsDaily } from '../src/export-indicators.js'

const REPO = fileURLToPath(new URL('../../../', import.meta.url))
const roots: string[] = []

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function temp(): string {
  const root = mkdtempSync(join(tmpdir(), 'signal-open-'))
  roots.push(root)
  return root
}

function writeSeries(file: string, points: readonly { ts: number; value: number | null }[]): void {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(
    file,
    JSON.stringify({
      points,
      sourceTime: '2026-11-25T00:00:00.000Z',
      ingestedAt: '2026-11-25T00:00:01.000Z',
      stale: false,
    }),
  )
}

describe('公式边界', () => {
  it('波动率序列与按前缀调用原函数一致，非正价格会断开对数收益', () => {
    const points: SeriesPoint[] = []
    for (let i = 0; i < 40; i += 1) points.push({ ts: i * 86_400, value: i === 10 ? 0 : 100 + i })
    const series = realizedVolSeries(points, 30)
    for (let i = 0; i < points.length; i += 1) {
      expect(series[i]?.value ?? null).toBe(realizedVol(points.slice(0, i + 1), 30))
    }
  })
})

describe('估值与周期', () => {
  it('拟合窗口内标出未来信息，窗口外不标，缺日不产生交叉', () => {
    const root = temp()
    const data = join(root, 'data')
    const early = Date.UTC(2016, 5, 1) / 1000
    const later = Date.UTC(2018, 5, 1) / 1000
    const afterGap = later + 2 * 86_400
    writeSeries(join(data, 'price.json'), [
      { ts: early, value: 100 },
      { ts: later, value: 200 },
      { ts: afterGap, value: 210 },
    ])
    const result = exportBtcIndicatorsDaily({
      dataDir: data,
      outRoot: join(root, 'out'),
      releaseDate: '2026-11-25',
      generatedAt: '2026-11-25T00:00:00.000Z',
      publishedAt: null,
    })
    const csv = parseCsv(readFileSync(join(root, 'out/btc/dws_btc_indicators_daily/full.csv'), 'utf8'))
    const byDay = new Map(csv.rows.map((row) => [row.dt, row]))
    expect(byDay.get('2016-06-01')?.cells['rainbow_uses_later_prices']).toBe('1')
    expect(byDay.get('2018-06-01')?.cells['rainbow_uses_later_prices']).toBe('0')
    const quality = JSON.parse(readFileSync(join(root, 'out/btc/dws_btc_indicators_daily/quality.json'), 'utf8')) as {
      findings: { noteZh: string }[]
    }
    expect(quality.findings.some((item) => item.noteZh.includes('不能当成当时已经知道的结果'))).toBe(true)
    expect(byDay.get('2018-06-03')?.cells['pi_cycle_cross']).toBeNull()
    expect(byDay.get('2016-06-01')?.cells['ahr999']).toBeNull()
    expect(result.mismatches).toEqual([])
    expect(readFileSync(join(root, 'out/btc/dws_btc_indicators_daily/dictionary.md'), 'utf8')).toContain('调和平均')
    expect(readFileSync(join(root, 'out/btc/dws_btc_indicators_daily/LICENSE.md'), 'utf8')).not.toMatch(/许可：\s*MIT|License:\s*MIT/)
  })

  it('父序列标记为 stale 时，质量报告标待更新', () => {
    const root = temp()
    const data = join(root, 'data')
    writeSeries(join(data, 'price.json'), [{ ts: Date.UTC(2018, 0, 1) / 1000, value: 100 }])
    const price = JSON.parse(readFileSync(join(data, 'price.json'), 'utf8')) as { stale: boolean }
    price.stale = true
    writeFileSync(join(data, 'price.json'), JSON.stringify(price))
    exportBtcIndicatorsDaily({
      dataDir: data,
      outRoot: join(root, 'out'),
      releaseDate: '2026-11-25',
      generatedAt: '2026-11-25T00:00:00.000Z',
      publishedAt: null,
    })
    const quality = JSON.parse(readFileSync(join(root, 'out/btc/dws_btc_indicators_daily/quality.json'), 'utf8')) as {
      fields: { stale: boolean }[]
    }
    expect(quality.fields.every((field) => field.stale)).toBe(true)
  })

  it('与已发布指标逐日对账，并经 DuckDB 比较 CSV 和 Parquet', () => {
    const root = temp()
    const result = exportBtcIndicatorsDaily({
      dataDir: join(REPO, 'public/data'),
      outRoot: join(root, 'out'),
      releaseDate: '2026-11-25',
      generatedAt: '2026-11-25T00:00:00.000Z',
      publishedAt: null,
    })
    // 已发布的 7 日变化来自另一次 PriceUSD 拉取。和价格文件差一截时保留价格公式，并写进质量报告。
    // 末位相同的格子仍用已发布原文。这里只接受远小于一个百分点的差额。
    for (const mismatch of result.mismatches) {
      expect(mismatch.column).toBe('return_7d_pct')
      const published = Number(mismatch.published)
      const computed = Number(mismatch.computed)
      expect(Number.isFinite(published) && Number.isFinite(computed)).toBe(true)
      expect(Math.abs(published - computed)).toBeLessThan(0.01)
    }
    if (result.mismatches.length > 0) {
      const quality = readFileSync(join(root, 'out/btc/dws_btc_indicators_daily/quality.json'), 'utf8')
      expect(quality).toContain('与已发布指标不一致')
    }
    const dataset = join(root, 'out/btc/dws_btc_indicators_daily')
    const csv = parseCsv(readFileSync(join(dataset, 'full.csv'), 'utf8'))
    const byDay = new Map(csv.rows.map((row) => [row.dt, row]))
    expect(byDay.get('2017-12-31')?.cells['rainbow_uses_later_prices']).toBe('1')
    expect(byDay.get('2018-01-01')?.cells['rainbow_uses_later_prices']).toBe('0')
    for (const row of csv.rows) {
      const cross = row.cells['pi_cycle_cross']
      if (cross !== '0' && cross !== '1') continue
      const previous = new Date(Date.parse(`${row.dt}T00:00:00.000Z`) - 86_400_000).toISOString().slice(0, 10)
      expect(byDay.get(previous)?.cells['pi_cycle_ratio']).not.toBeNull()
      expect(row.cells['pi_cycle_ratio']).not.toBeNull()
    }
    const duck = existsSync('/home/alex/.local/bin/duckdb') ? '/home/alex/.local/bin/duckdb' : 'duckdb'
    let version = ''
    try {
      version = execFileSync(duck, ['-no-agent', '-c', 'SELECT 1'], { encoding: 'utf8' })
    } catch {
      version = ''
    }
    // 正式验收在有 DuckDB 的机器上做。CI 镜像没有这个命令时，不把缺命令当成数据错误。
    if (!version.includes('1')) return
    const types = ['dt:VARCHAR', ...result.columns.map((name) => `${name}:DOUBLE`)]
      .map((item) => `'${item.split(':')[0]}':'${item.split(':')[1]}'`)
      .join(', ')
    const compared = result.columns.map((name) => `c.${name} IS DISTINCT FROM p.${name}`).join(' OR ')
    const sql = `
      SELECT
        (SELECT COUNT(*) FROM read_csv('${dataset}/full.csv', header=true, types={${types}})) AS csv_rows,
        (SELECT COUNT(*) FROM read_parquet('${dataset}/full.parquet')) AS parquet_rows,
        (SELECT COUNT(*) FROM (
          SELECT c.dt FROM read_csv('${dataset}/full.csv', header=true, types={${types}}) c
          JOIN read_parquet('${dataset}/full.parquet') p USING (dt)
          WHERE ${compared}
        )) AS field_mismatch
    `
    const report = execFileSync(duck, ['-no-agent', '-json', '-c', sql], { encoding: 'utf8' })
    const row = JSON.parse(report)[0] as { csv_rows: number; parquet_rows: number; field_mismatch: number }
    expect(row.csv_rows).toBe(result.rows)
    expect(row.parquet_rows).toBe(result.rows)
    expect(row.field_mismatch).toBe(0)
  }, 180_000)
})

describe('市场特征', () => {
  it('历史分位只用当天以前的序列，失败不写成 mid，未授权的数值留空', () => {
    const root = temp()
    const data = join(root, 'data')
    const origin = Date.UTC(2014, 0, 1) / 1000
    const price = Array.from({ length: 420 }, (_, index) => ({
      ts: origin + index * 86_400,
      value: index === 419 ? 1_000_000 : 100 + index,
    }))
    writeSeries(join(data, 'price.json'), price)
    writeSeries(join(data, 'recommended-fee-rate.json'), price.slice(0, 30).map((point) => ({ ts: point.ts, value: 5 })))
    const result = exportBtcMarketFeaturesDaily({
      dataDir: data,
      outRoot: join(root, 'out'),
      releaseDate: '2026-11-25',
      generatedAt: '2026-11-25T00:00:00.000Z',
      publishedAt: null,
    })
    expect(result.featureCount).toBe(FEATURE_SPECS.length)
    expect(result.rows).toBe(420 * FEATURE_SPECS.length)
    const csv = parseCsv(readFileSync(join(root, 'out/btc/dws_btc_market_features_daily/full.csv'), 'utf8'), ['dt', 'feature_id'])
    const keys = new Set(csv.rows.map((row) => row.key))
    expect(keys.size).toBe(csv.rows.length)
    const early = csv.rows.find((row) => row.dt === '2014-01-01' && row.cells['feature_id'] === 'price.level365')
    expect(early?.cells['quality_status']).toBe('insufficient-history')
    expect(early?.cells['observed_value']).toBeNull()
    expect(early?.cells['band']).toBeNull()
    const fee = csv.rows.find((row) => row.cells['feature_id'] === 'fees.rate7')
    expect(fee?.cells['quality_status']).toBe('withheld-license')
    expect(fee?.cells['observed_value']).toBeNull()
    const day = '2015-01-20'
    const until = Date.parse(`${day}T00:00:00.000Z`) / 1000 + 86_400
    const prefix = price.filter((point) => point.ts < until)
    const spec = FEATURE_SPECS.find((item) => item.id === 'price.level365')
    if (!spec) throw new Error('缺少 price.level365')
    const expected = computeFeature(spec, {
      series: { price: prefix },
      stale: {},
      referenceTs: prefix[prefix.length - 1]?.ts ?? 0,
    })
    const actual = csv.rows.find((row) => row.dt === day && row.cells['feature_id'] === 'price.level365')
    expect(expected.ok).toBe(true)
    if (!expected.ok) return
    expect(Number(actual?.cells['observed_value'])).toBe(expected.value.observed)
    expect(actual?.cells['calculation_mode']).toBe('retrospective')
    expect(actual?.cells['available_at']).toBeNull()
    const latest = computeAllFeatures({
      series: { price, 'recommended-fee-rate': price.slice(0, 30).map((point) => ({ ts: point.ts, value: 5 })) },
      stale: {},
      referenceTs: price[price.length - 1]?.ts ?? 0,
    })
    const latestRow = csv.rows.find((row) => row.dt === '2015-02-24' && row.cells['feature_id'] === 'price.level365')
    expect(latest['price.level365'].ok).toBe(true)
    if (latest['price.level365'].ok) {
      expect(Number(latestRow?.cells['observed_value'])).toBe(latest['price.level365'].value.observed)
    }
  }, 180_000)

  it('已生成的长表主键唯一，最新日与特征函数一致，未授权数值为空', () => {
    const dataset = join(REPO, 'datasets/btc/dws_btc_market_features_daily')
    ensureGeneratedFull(dataset)
    const file = join(dataset, 'full.csv')
    const csv = parseCsv(readFileSync(file, 'utf8'), ['dt', 'feature_id'])
    const keys = new Set(csv.rows.map((row) => row.key))
    expect(keys.size).toBe(csv.rows.length)
    for (const id of ['fees.rate7', 'mining.pool30']) {
      const leaked = csv.rows.filter((row) => row.cells['feature_id'] === id && (
        row.cells['observed_value'] !== null
        || row.cells['percentile'] !== null
        || row.cells['band'] !== null
        || row.cells['direction'] !== null
        || row.cells['previous_direction'] !== null
      ))
      expect(leaked).toHaveLength(0)
    }
    expect(csv.rows.some((row) => row.cells['available_at'] !== null)).toBe(false)
    expect(csv.rows.every((row) => row.cells['calculation_mode'] === 'retrospective')).toBe(true)
    expect(csv.rows.some((row) => row.cells['quality_status'] !== 'ok' && row.cells['band'] !== null)).toBe(false)
    const lastDt = csv.rows.reduce((max, row) => (row.dt > max ? row.dt : max), '')
    const dataDir = join(REPO, 'public/data')
    const series: Record<string, SeriesPoint[]> = {}
    const stale: Record<string, boolean> = {}
    let referenceTs = 0
    const next = Date.parse(`${lastDt}T00:00:00.000Z`) / 1000 + 86_400
    for (const spec of FEATURE_SPECS) {
      const metricFile = join(dataDir, `${spec.metricId}.json`)
      if (!existsSync(metricFile) || series[spec.metricId]) continue
      const parsed = JSON.parse(readFileSync(metricFile, 'utf8')) as {
        points: SeriesPoint[]
        stale?: boolean
      }
      const points = parsed.points.filter((point) => point.ts < next).sort((a, b) => a.ts - b.ts)
      series[spec.metricId] = points
      if (parsed.stale === true) stale[spec.metricId] = true
      for (const point of points) {
        if (point.value !== null && point.ts > referenceTs) referenceTs = point.ts
      }
    }
    const priceFile = join(dataDir, 'price.json')
    if (existsSync(priceFile) && !series['price']) {
      const parsed = JSON.parse(readFileSync(priceFile, 'utf8')) as { points: SeriesPoint[] }
      series['price'] = parsed.points.filter((point) => point.ts < next)
    }
    const table = computeAllFeatures({ series, stale, referenceTs })
    for (const spec of FEATURE_SPECS) {
      if (spec.id === 'fees.rate7' || spec.id === 'mining.pool30') continue
      const row = csv.rows.find((item) => item.dt === lastDt && item.cells['feature_id'] === spec.id)
      const result = table[spec.id]
      expect(row?.cells['calculation_mode']).toBe('retrospective')
      if (!result.ok) {
        expect(row?.cells['quality_status']).toBe(result.reason.reason)
        expect(row?.cells['observed_value']).toBeNull()
        continue
      }
      expect(Number(row?.cells['observed_value'])).toBe(result.value.observed)
      expect(row?.cells['band']).toBe(result.value.band)
    }
  }, 60_000)
})
