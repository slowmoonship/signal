import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, it } from 'vitest'

import { parseCsv } from '../src/encode.js'
import { exportBtcMarketAnalysis } from '../src/export-market-analysis.js'
import { ensureGeneratedFull } from '../src/materialize.js'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

it('回放缺价、许可隔离、引号重建与生产快照幂等', () => {
  const root = mkdtempSync(join(tmpdir(), 'signal-ads-market-'))
  roots.push(root)
  const dataDir = join(root, 'data')
  mkdirSync(dataDir)
  const outRoot = join(root, 'datasets')
  const dataset = join(outRoot, 'btc', 'ads_btc_market_analysis_daily')
  const generatedAt = '2026-11-30T12:30:00Z'
  const base = { dataDir, outRoot, releaseDate: '2026-11-30', generatedAt, inputBatchId: 'sample-only' }
  const ts = Date.parse('2026-07-01T00:00:00Z') / 1000
  const points = Array.from({ length: 152 }, (_, i) => ({ ts: ts + i * 86400, value: i === 140 ? null : 100 + i }))
  const source = { provider: 'Coin Metrics', metric: 'PriceUSD', auth: 'none', license: { name: 'CC BY-NC 4.0', url: 'https://creativecommons.org/licenses/by-nc/4.0/' } }
  const publish = (id: string, body: unknown) => writeFileSync(join(dataDir, `${id}.json`), JSON.stringify(body))
  publish('price', { points, sources: [source], ingestedAt: '2026-11-30T11:31:00Z' })
  publish('recommended-fee-rate', { points, sources: [{ provider: 'mempool.space' }] })
  exportBtcMarketAnalysis(base)
  const full = join(dataset, 'full.csv')
  const read = () => parseCsv(readFileSync(full, 'utf8'), ['dt', 'analysis_id']).rows
  const baseline = read()
  expect(baseline).toHaveLength(points.length)
  expect(baseline[140]?.cells['market_regime']).toBeNull()
  expect(baseline.at(-1)?.cells['data_issues_json']).toContain('"fees.rate7":"withheld-license-or-source"')
  expect(baseline.every((row) => row.cells['available_at'] === null)).toBe(true)
  const observed = { ...base, inputBatchId: 'first-production', production: { id: '900', startedAt: '2026-11-30T11:30:00Z' } }
  expect(() => exportBtcMarketAnalysis({ ...observed, production: { ...observed.production, startedAt: generatedAt } }))
    .toThrow('缺少本轮真实观测')
  exportBtcMarketAnalysis(observed)
  const manifest = JSON.parse(readFileSync(join(dataset, 'manifest.json'), 'utf8'))
  expect(manifest.deltas).toEqual([])
  expect(manifest.baseline.publishedAt).toBeNull()
  expect(manifest.inputBatch.id).toBe('first-production')
  expect(read().every((row) => row.cells['input_batch'] === 'first-production')).toBe(true)
  const firstBaseline = readFileSync(join(dataset, 'baseline/full.csv'))
  const first = read().find((row) => row.cells['calculation_mode'] === 'observed')
  expect(first?.cells['production_run_id']).toBe('900')
  expect(first?.cells['published_at']).toBeNull()
  expect(first?.cells['available_at']).toBe(first?.cells['calculated_at'])
  expect(first?.cells['available_at']).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  publish('price', {
    points: [...points, { ts: ts + 152 * 86400, value: 254 }],
    sources: [source], ingestedAt: '2026-11-30T11:31:00Z',
  })
  exportBtcMarketAnalysis({ ...observed, inputBatchId: 'different-on-retry' })
  expect(readFileSync(join(dataset, 'baseline/full.csv'))).toEqual(firstBaseline)
  const cached = readFileSync(full)
  rmSync(full)
  rmSync(join(dataset, 'full.parquet'))
  ensureGeneratedFull(dataset)
  expect(readFileSync(full).equals(cached)).toBe(true)
  expect(read().filter((row) => row.cells['calculation_mode'] === 'observed')).toEqual([first])
})
