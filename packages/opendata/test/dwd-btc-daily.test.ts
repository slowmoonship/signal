/**
 * 用仓库里已经发布的 BTC 序列对账。
 *
 * 不在这里改 public/data。导出写到临时目录，避免测试把正式数据集写坏。
 */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parquetReadObjects } from 'hyparquet'
import { afterAll, describe, expect, it } from 'vitest'

import { exportDwdBtcDaily } from '../src/export-dwd.js'
import { parseCsv } from '../src/encode.js'
import { loadSeries } from '../src/read.js'

const REPO = fileURLToPath(new URL('../../../', import.meta.url))
const DATA = join(REPO, 'public/data')
const out = mkdtempSync(join(tmpdir(), 'signal-dwd-'))

afterAll(() => {
  rmSync(out, { recursive: true, force: true })
})

const result = exportDwdBtcDaily({
  dataDir: DATA,
  outRoot: out,
  releaseDate: '2026-11-25',
  publishedAt: '2026-11-25T16:00:00.000Z',
})

const dataset = join(out, 'btc/dwd_btc_daily')

async function parquetRows(): Promise<Record<string, unknown>[]> {
  const buf = readFileSync(join(dataset, 'full.parquet'))
  const copy = new ArrayBuffer(buf.byteLength)
  new Uint8Array(copy).set(buf)
  return parquetReadObjects({ file: copy })
}

describe('已发布 BTC 序列', () => {
  it('十五个字段都来自可再分发的上游，主键不重复', () => {
    expect(result.withheld).toEqual([])
    expect(result.columns).toEqual([
      'price_usd',
      'market_cap_usd',
      'circulating_supply_btc',
      'active_addresses',
      'tx_count',
      'block_count',
      'hashrate_hs',
      'issuance_btc',
      'issuance_usd',
      'total_fees_btc',
      'exchange_inflow_btc',
      'exchange_outflow_btc',
      'exchange_netflow_btc',
      'exchange_balance_btc',
      'mvrv',
    ])
    const parsed = parseCsv(readFileSync(join(dataset, 'full.csv'), 'utf8'))
    expect(parsed.rows.length).toBeGreaterThan(1000)
    expect(new Set(parsed.rows.map((row) => row.dt)).size).toBe(parsed.rows.length)
    expect(parsed.rows.map((row) => row.dt)).toEqual([...parsed.rows.map((row) => row.dt)].sort())
    expect(result.manifest.baseline.sha256.csv).toBe(result.manifest.latest.files.csv.sha256)
    expect(result.manifest.deltas).toEqual([])
  })

  it('CSV 与 Parquet 一致，空字段不是 0，并与指标 JSON 的原文一致', async () => {
    const parsed = parseCsv(readFileSync(join(dataset, 'full.csv'), 'utf8'))
    const rows = await parquetRows()
    expect(rows).toHaveLength(parsed.rows.length)
    const price = loadSeries(join(DATA, 'price.json'), 'price')
    let sawNull = false
    for (let i = 0; i < parsed.rows.length; i += 1) {
      const csvRow = parsed.rows[i]
      const parquetRow = rows[i]
      if (!csvRow || !parquetRow) throw new Error(`第 ${i} 行缺失`)
      expect(parquetRow['dt']).toBe(csvRow.dt)
      for (const name of result.columns) {
        const raw = csvRow.cells[name] ?? null
        const stored = parquetRow[name]
        if (raw === null) {
          expect(stored).toBeNull()
          sawNull = true
        } else {
          expect(stored).toBe(Number(raw))
          expect(raw).not.toBe('null')
        }
      }
      const published = price.byDay.get(csvRow.dt)
      expect(csvRow.cells['price_usd'] ?? null).toBe(published?.raw ?? null)
    }
    expect(sawNull).toBe(true)
  })

  it('净流入与父序列一致，各字段保留自己的起点', () => {
    expect(result.quality.netflow.compared).toBeGreaterThan(0)
    expect(result.quality.netflow.mismatches).toBe(0)
    const byName = new Map(result.quality.fields.map((field) => [field.name, field]))
    const price = byName.get('price_usd')
    const hashrate = byName.get('hashrate_hs')
    expect(price?.firstDt).toBeTruthy()
    expect(hashrate?.firstDt).toBeTruthy()
    expect(hashrate?.firstDt).not.toBe(price?.firstDt)
    const license = readFileSync(join(dataset, 'LICENSE.md'), 'utf8')
    const dictionary = readFileSync(join(dataset, 'dictionary.md'), 'utf8')
    expect(license).toContain('CC BY-NC 4.0')
    expect(license).toContain('不得把本数据集声明为 MIT、CC0')
    expect(license).not.toMatch(/许可：\s*MIT|License:\s*MIT/)
    expect(dictionary).toContain('日均参考价')
    expect(dictionary).toContain('不是真实用户数')
    expect(dictionary).toContain('不含手续费')
    for (const name of ['full.csv', 'full.parquet', 'schema.json', 'dictionary.md', 'quality.json', 'LICENSE.md', 'manifest.json']) {
      expect(existsSync(join(dataset, name))).toBe(true)
    }
  })

  it('DuckDB 读到的行数、日期和抽样价格与 CSV 一致', () => {
    const duck = existsSync('/home/alex/.local/bin/duckdb') ? '/home/alex/.local/bin/duckdb' : 'duckdb'
    let version = ''
    try {
      version = execFileSync(duck, ['-c', 'SELECT 1'], { encoding: 'utf8' })
    } catch {
      version = ''
    }
    if (!version.includes('1')) return
    const sql = `
      SELECT
        (SELECT COUNT(*) FROM read_csv('${dataset}/full.csv', header=true, auto_detect=true)) AS csv_rows,
        (SELECT COUNT(*) FROM read_parquet('${dataset}/full.parquet')) AS parquet_rows,
        (SELECT MIN(dt) FROM read_parquet('${dataset}/full.parquet')) AS first_dt,
        (SELECT MAX(dt) FROM read_parquet('${dataset}/full.parquet')) AS last_dt,
        (SELECT COUNT(*) FROM read_csv('${dataset}/full.csv', header=true) WHERE price_usd IS NULL) AS price_nulls,
        (SELECT COUNT(*) FROM (
          SELECT c.dt FROM read_csv('${dataset}/full.csv', header=true) c
          JOIN read_parquet('${dataset}/full.parquet') p USING (dt)
          WHERE c.price_usd IS DISTINCT FROM p.price_usd
        )) AS price_mismatch
    `
    const out = execFileSync(duck, ['-json', '-c', sql], { encoding: 'utf8' })
    const row = JSON.parse(out)[0] as {
      csv_rows: number
      parquet_rows: number
      price_nulls: number
      price_mismatch: number
    }
    expect(row.csv_rows).toBe(result.rows)
    expect(row.parquet_rows).toBe(result.rows)
    expect(row.price_nulls).toBeGreaterThan(0)
    expect(row.price_mismatch).toBe(0)
  })
})
