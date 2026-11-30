import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { parseCsv } from '../src/encode.js'
import { exportBtcSnapshotDaily } from '../src/export-snapshot.js'

const roots: string[] = []

afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
  roots.length = 0
})

function temp(): string {
  const root = mkdtempSync(join(tmpdir(), 'signal-snapshot-'))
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

describe('每日时点采样', () => {
  it('时间不一致就标 split，高度只在时间戳对上时填写，费率和哈希不进表', () => {
    const root = temp()
    const data = join(root, 'data')
    const out = join(root, 'out')
    const difficultyTs = Date.UTC(2026, 9, 21, 4, 30, 0) / 1000
    const weightTs = difficultyTs + 96
    const alignedTs = Date.UTC(2026, 9, 22, 4, 30, 0) / 1000
    writeSeries(join(data, 'difficulty.json'), [
      { ts: difficultyTs, value: 10 },
      { ts: alignedTs, value: 11 },
    ])
    writeSeries(join(data, 'block-weight.json'), [
      { ts: weightTs, value: 20 },
      { ts: alignedTs, value: 21 },
    ])
    writeSeries(join(data, 'block-tx-count.json'), [
      { ts: weightTs, value: 100 },
      { ts: alignedTs, value: 101 },
    ])
    writeSeries(join(data, 'recommended-fee-rate.json'), [{ ts: alignedTs, value: 3 }])
    const cache = join(root, 'blocks.json')
    writeFileSync(cache, JSON.stringify({ blocks: [[800000, alignedTs, 0, 0, 'pool'], [1, difficultyTs, 0, 0, 'a'], [2, difficultyTs, 0, 0, 'b']] }))
    const result = exportBtcSnapshotDaily({
      dataDir: data,
      outRoot: out,
      cachePath: cache,
      releaseDate: '2026-11-25',
      generatedAt: '2026-11-25T00:00:00.000Z',
      publishedAt: null,
    })
    const csv = parseCsv(readFileSync(join(out, 'btc/dwd_btc_snapshot_daily/full.csv'), 'utf8'))
    expect(result.withheld).toEqual(['block_hash', 'recommended_hour_fee_sat_vb', 'mining_pool_hhi'])
    expect(csv.columns).not.toContain('recommended_hour_fee_sat_vb')
    expect(csv.columns).not.toContain('block_hash')
    const split = csv.rows.find((row) => row.dt === '2026-10-21')
    const aligned = csv.rows.find((row) => row.dt === '2026-10-22')
    expect(split?.cells['block_fields_aligned']).toBe('split')
    expect(split?.cells['block_weight_timestamp']).toBe(new Date(weightTs * 1000).toISOString())
    expect(split?.cells['block_height']).toBeNull()
    expect(aligned?.cells['block_fields_aligned']).toBe('aligned')
    expect(aligned?.cells['block_height']).toBe('800000')
    expect(aligned?.cells['block_weight_timestamp']).toBeNull()
    expect(aligned?.cells['scheduled_at']).toBe('2026-10-22T04:37:00.000Z')
    expect(readFileSync(join(out, 'btc/dwd_btc_snapshot_daily/dictionary.md'), 'utf8')).toContain('不要把三列读成同一个区块')
    expect(aligned?.cells['observed_at']).toBeNull()
  })

  it('缓存消失或窗口变短时保留已有高度和日期，明确的 null 才撤销', () => {
    const root = temp()
    const data = join(root, 'data')
    const out = join(root, 'out')
    const first = Date.UTC(2026, 9, 22, 4, 30, 0) / 1000
    const second = Date.UTC(2026, 9, 23, 4, 30, 0) / 1000
    writeSeries(join(data, 'difficulty.json'), [
      { ts: first, value: 11 },
      { ts: second, value: 12 },
    ])
    writeSeries(join(data, 'block-weight.json'), [
      { ts: first, value: 21 },
      { ts: second, value: 22 },
    ])
    const cache = join(root, 'blocks.json')
    writeFileSync(cache, JSON.stringify({ blocks: [[800000, first, 0, 0, 'pool']] }))
    const input = {
      dataDir: data,
      outRoot: out,
      cachePath: cache,
      releaseDate: '2026-11-25',
      generatedAt: '2026-11-25T00:00:00.000Z',
      publishedAt: null,
    }
    exportBtcSnapshotDaily(input)
    writeFileSync(cache, JSON.stringify({ blocks: [] }))
    writeSeries(join(data, 'difficulty.json'), [{ ts: second, value: null }])
    writeSeries(join(data, 'block-weight.json'), [{ ts: second, value: 23 }])
    const again = exportBtcSnapshotDaily({ ...input, generatedAt: '2026-11-26T00:00:00.000Z', releaseDate: '2026-11-26' })
    const csv = parseCsv(readFileSync(join(out, 'btc/dwd_btc_snapshot_daily/full.csv'), 'utf8'))
    const kept = csv.rows.find((row) => row.dt === '2026-10-22')
    const revised = csv.rows.find((row) => row.dt === '2026-10-23')
    expect(kept?.cells['block_height']).toBe('800000')
    expect(kept?.cells['difficulty']).toBe('11')
    expect(revised?.cells['difficulty']).toBeNull()
    expect(revised?.cells['block_weight_wu']).toBe('23')
    expect(again.status).toBe('revised')
    expect(csv.rows.map((row) => row.dt)).toEqual(['2026-10-22', '2026-10-23'])
  })
})
