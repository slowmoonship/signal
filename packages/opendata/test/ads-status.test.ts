import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { AHR999_VERSION, interpretAny, piCrossDay } from '@slowmoonship/metrics'
import { expect, it } from 'vitest'

import { DAY, mergeAdsRows } from '../src/ads.js'
import { parseCsv } from '../src/encode.js'
import { exportBtcMetricStatus } from '../src/export-metric-status.js'

it('用现有状态规则，保留显式空值和真实上穿日，屏蔽拟合窗口与受限指标', () => {
  const root = mkdtempSync(join(tmpdir(), 'signal-ads-status-'))
  try {
    const dataDir = join(root, 'source')
    mkdirSync(dataDir)
    const outRoot = join(root, 'datasets')
    const first = Date.parse('2017-12-29') / 1000
    const points = [0, 1, 2, 3, 4].map((day) => ({ ts: first + day * DAY, value: 200 + day }))
    const sources = [{ provider: 'Coin Metrics', metric: 'PriceUSD', license: { url: 'https://creativecommons.org/licenses/by-nc/4.0/', name: 'CC BY-NC 4.0' } }]
    const ahr = points.map((point, i) => ({ ...point, value: [null, 0.4, 0.5, 1.2, 1.4][i] ?? null }))
    const pi = points.map((point, i) => ({ ...point, value: [1.1, 1.2, 0.9, 1.1, 1.2][i] ?? null }))
    const write = (id: string, value: unknown) => writeFileSync(join(dataDir, `${id}.json`), JSON.stringify(value))
    write('price', { points, sources })
    write('ahr999', { points: ahr, sources })
    write('pi-cycle-top', { points: pi, sources })
    write('rainbow-zone', { points: points.map((point) => ({ ...point, value: 4 })), sources })
    write('pool-concentration', { points, sources: [{ provider: 'mempool.space' }] })
    exportBtcMetricStatus({ dataDir, outRoot, generatedAt: '2026-11-30T10:30:00Z', releaseDate: '2026-11-30', inputBatchId: 'test' })
    const { rows } = parseCsv(readFileSync(join(outRoot, 'btc/ads_btc_metric_status_daily/full.csv'), 'utf8'), ['dt', 'record_id'])
    expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length)
    const get = (id: string, dt: string) => rows.find((row) => row.dt === dt && row.cells['metric_id'] === id)?.cells
    expect(rows.some((row) => row.cells['metric_id'] === 'pool-concentration')).toBe(false)
    expect(get('rainbow-zone', '2017-12-31')?.['missing_reason']).toBe('fit-window-incomplete')
    expect(get('rainbow-zone', '2017-12-31')?.['value']).toBeNull()
    expect(get('ahr999', '2017-12-29')?.['status_code']).toBeNull()
    expect(get('ahr999', '2017-12-29')?.['value']).toBeNull()
    const reading = interpretAny('ahr999', { features: {}, series: { ahr999: ahr.slice(0, 2) } })
    expect(get('ahr999', '2017-12-30')?.['basis_zh']).toBe(reading.basis.zh)
    expect(get('ahr999', '2018-01-02')?.['formula_version']).toBe(AHR999_VERSION)
    expect(get('pi-cycle-top', '2017-12-30')?.['event_date']).toBeNull()
    expect(get('pi-cycle-top', '2018-01-02')?.['event_date']).toBe('2018-01-01')
    expect(piCrossDay(pi)).toBe(Date.parse('2018-01-01') / 1000 / DAY)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it('同日成本规则升级只修订变动的历史判定，真实生产观测保留原证据', () => {
  const at = Date.parse('2026-12-02') / 1000
  const reading = interpretAny('btc-realized-price', { features: {}, series: {
    'btc-realized-price': [{ ts: at, value: 100 }],
    price: [{ ts: at, value: 120 }, { ts: at + DAY, value: 100 }],
  } })
  expect(reading).toMatchObject({ ruleId: 'realized-price-v2', ruleVersion: 'home-read-v2', asOf: at })
  const old = { dt: '2026-12-02', key: 'cost', cells: {
    record_id: 'cost', calculation_mode: 'retrospective', revision: '1', status_rule_id: 'realized-price-v1',
    status_rule_version: 'home-read-v1', basis_zh: reading.basis.zh,
  } }
  const upgraded = { ...old, cells: { ...old.cells, status_rule_id: reading.ruleId, status_rule_version: reading.ruleVersion } }
  expect(mergeAdsRows([old], [upgraded], 'record_id')).toEqual([old])
  const changed = { ...old, cells: { ...old.cells, basis_zh: '错误的跨日比较' } }
  expect(mergeAdsRows([changed], [upgraded], 'record_id')).toEqual([
    { ...upgraded, cells: { ...upgraded.cells, revision: '2' } },
  ])
  const observed = { ...changed, cells: { ...changed.cells, calculation_mode: 'observed' } }
  expect(mergeAdsRows([observed], [{ ...upgraded, cells: { ...upgraded.cells, calculation_mode: 'observed' } }], 'record_id'))
    .toEqual([observed])
})
