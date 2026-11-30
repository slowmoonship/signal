/**
 * 全量文件可以删掉再重建。尚未确认的四张表不能写 publishedAt。
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it } from 'vitest'

import { exportBtcIndicatorsDaily } from '../src/export-indicators.js'
import { exportBtcSnapshotDaily } from '../src/export-snapshot.js'
import { sha256 } from '../src/hash.js'
import { ensureGeneratedFull } from '../src/materialize.js'

const REPO = fileURLToPath(new URL('../../../', import.meta.url))
const TABLES = [
  'dwd_btc_daily',
  'dwd_btc_snapshot_daily',
  'dws_btc_indicators_daily',
  'dws_btc_market_features_daily',
] as const

const roots: string[] = []

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

describe('开放数据存储', () => {
  it('最新全量不入库，基线 Parquet 入库', () => {
    const ignored = execFileSync('git', ['check-ignore', 'datasets/btc/dwd_btc_daily/full.csv'], {
      cwd: REPO,
      encoding: 'utf8',
    })
    expect(ignored).toContain('full.csv')
    expect(() =>
      execFileSync('git', ['check-ignore', 'datasets/btc/dwd_btc_daily/baseline/full.parquet'], { cwd: REPO }),
    ).toThrow()
  })

  it('四张表都能由基线加增量重建出与清单一致的全量，重复执行不改字节', () => {
    for (const name of TABLES) {
      const dir = join(REPO, 'datasets/btc', name)
      const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as {
        deltas: unknown[]
        latest: { files: { csv: { sha256: string }; parquet: { sha256: string } } }
      }
      ensureGeneratedFull(dir)
      const csv = readFileSync(join(dir, 'full.csv'))
      const parquet = readFileSync(join(dir, 'full.parquet'))
      expect(sha256(csv)).toBe(manifest.latest.files.csv.sha256)
      expect(sha256(parquet)).toBe(manifest.latest.files.parquet.sha256)
      // 还没有增量时，全量必须就是基线。有了真实增量之后，全量是基线加上这些增量。
      if (manifest.deltas.length === 0) {
        expect(csv.equals(readFileSync(join(dir, 'baseline/full.csv')))).toBe(true)
        expect(parquet.equals(readFileSync(join(dir, 'baseline/full.parquet')))).toBe(true)
      }
      ensureGeneratedFull(dir)
      expect(readFileSync(join(dir, 'full.csv')).equals(csv)).toBe(true)
      expect(readFileSync(join(dir, 'full.parquet')).equals(parquet)).toBe(true)
    }
  })

  it('缺少部署证据时拒绝写入 publishedAt', () => {
    const root = mkdtempSync(join(tmpdir(), 'signal-open-confirm-'))
    roots.push(root)
    for (const name of TABLES) {
      const dir = join(root, 'btc', name)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ inputBatch: null, baseline: { publishedAt: null } }))
    }
    let stderr = ''
    try {
      execFileSync('npx', ['tsx', 'packages/opendata/src/cli.ts', 'confirm-publication', '--out', root], {
        cwd: REPO,
        encoding: 'utf8',
      })
    } catch (error) {
      stderr = String((error as { stderr?: string }).stderr ?? '')
    }
    expect(stderr).toContain('UTC 发布时间')
  })

  it('一张表失败不改已经写好的另一张表', () => {
    const root = mkdtempSync(join(tmpdir(), 'signal-open-fail-'))
    roots.push(root)
    const data = join(root, 'data')
    mkdirSync(data)
    writeFileSync(
      join(data, 'difficulty.json'),
      JSON.stringify({
        points: [{ ts: 1_762_000_000, value: 1 }],
        sourceTime: '2026-11-25T00:00:00.000Z',
        ingestedAt: '2026-11-25T00:00:01.000Z',
        stale: false,
      }),
    )
    const out = join(root, 'out')
    exportBtcSnapshotDaily({
      dataDir: data,
      outRoot: out,
      releaseDate: '2026-11-25',
      generatedAt: '2026-11-25T00:00:00.000Z',
      publishedAt: null,
    })
    const marker = readFileSync(join(out, 'btc/dwd_btc_snapshot_daily/manifest.json'))
    expect(() =>
      exportBtcIndicatorsDaily({
        dataDir: data,
        outRoot: out,
        releaseDate: '2026-11-25',
        generatedAt: '2026-11-25T00:00:00.000Z',
        publishedAt: null,
      }),
    ).toThrow(/price\.json/)
    expect(readFileSync(join(out, 'btc/dwd_btc_snapshot_daily/manifest.json')).equals(marker)).toBe(true)
    expect(readFileSync(join(out, 'btc/dwd_btc_snapshot_daily/manifest.json'), 'utf8')).toContain('"publishedAt": null')
  })
})
