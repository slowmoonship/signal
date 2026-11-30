/**
 * 最新全量不入库。
 *
 * 仓库里留下的是不可变基线，以及上线之后才会出现的增量。
 * 构建和下一轮导出都从基线 CSV 加上增量 ZIP 重建全量 CSV 与全量 Parquet。
 * 增量 ZIP 仍是 signal-opendata-delta-v1 的重建载荷。旁边的 delta.parquet 给下载。
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import {
  applyDeltas,
  parseCsv,
  parseDeltaCsv,
  toCsv,
  toParquet,
  unzip,
  type TableRow,
} from './encode.js'
import { pretty, sha256 } from './hash.js'

type FileRef = Readonly<{ path: string; sha256: string; bytes?: number }>

export type StoredManifest = {
  dataset?: string
  primaryKey?: readonly string[]
  baseline: {
    publishedAt?: string | null
    files: { csv: FileRef; parquet: FileRef }
    sha256: { csv: string; parquet: string }
  }
  latest: {
    publishedAt?: string | null
    files: { csv: FileRef; parquet: FileRef }
  }
  deltas: readonly { path: string; parquet?: { path: string; bytes: number } | null; bytes?: number }[]
}

export function readStoredManifest(datasetDir: string): StoredManifest | null {
  const file = join(datasetDir, 'manifest.json')
  if (!existsSync(file)) return null
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (typeof parsed !== 'object' || parsed === null) throw new Error(`${file} 无法读取`)
  const row = parsed as StoredManifest
  if (!row.baseline?.files?.csv || !row.latest?.files?.csv) {
    throw new Error(`${file} 缺少基线或最新全量的位置`)
  }
  return row
}

function writeAtomic(file: string, body: Buffer | string): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, body)
  renameSync(tmp, file)
}

function storageFor(datasetDir: string, columns: readonly string[]): Record<string, 'double' | 'string'> {
  const storage: Record<string, 'double' | 'string'> = {}
  const schemaPath = join(datasetDir, 'schema.json')
  if (existsSync(schemaPath)) {
    const schema: unknown = JSON.parse(readFileSync(schemaPath, 'utf8'))
    if (typeof schema === 'object' && schema !== null) {
      const row = schema as { fields?: unknown; jsonSchema?: { properties?: Record<string, { type?: unknown }> } }
      if (Array.isArray(row.fields)) {
        for (const field of row.fields) {
          if (typeof field !== 'object' || field === null) continue
          const item = field as { name?: unknown; logicalType?: unknown }
          if (typeof item.name !== 'string') continue
          storage[item.name] = item.logicalType === 'text' || item.logicalType === 'string' ? 'string' : 'double'
        }
      } else if (row.jsonSchema?.properties) {
        for (const [name, prop] of Object.entries(row.jsonSchema.properties)) {
          const types = Array.isArray(prop.type) ? prop.type : [prop.type]
          storage[name] = types.includes('string') && !types.includes('number') ? 'string' : 'double'
        }
      }
    }
  }
  for (const name of columns) if (!storage[name]) storage[name] = 'double'
  return storage
}

export function reconstructTable(datasetDir: string, manifest: StoredManifest): { csv: string; parquet: Buffer; rows: TableRow[] } {
  const baselineCsv = readFileSync(join(datasetDir, manifest.baseline.files.csv.path))
  const baselineParquet = readFileSync(join(datasetDir, manifest.baseline.files.parquet.path))
  if (sha256(baselineCsv) !== manifest.baseline.sha256.csv) throw new Error('基线 CSV 与清单不一致，拒绝重建')
  if (sha256(baselineParquet) !== manifest.baseline.sha256.parquet) throw new Error('基线 Parquet 与清单不一致，拒绝重建')
  if (manifest.deltas.length === 0) {
    const parsed = parseCsv(baselineCsv.toString('utf8'), manifest.primaryKey ?? ['dt'])
    return { csv: baselineCsv.toString('utf8'), parquet: baselineParquet, rows: parsed.rows }
  }
  const primaryKey = manifest.primaryKey ?? ['dt']
  const parsed = parseCsv(baselineCsv.toString('utf8'), primaryKey)
  const deltas = manifest.deltas.map((delta) => {
    if (!delta.path.endsWith('.zip')) throw new Error(`重建协议只读取增量 ZIP：${delta.path}`)
    const packed = unzip(readFileSync(join(datasetDir, delta.path)))
    const text = packed.get('rows.csv')?.toString('utf8')
    if (text === undefined) throw new Error(`${delta.path} 缺少 rows.csv`)
    return parseDeltaCsv(text, primaryKey).rows
  })
  const rows = applyDeltas(parsed.rows, deltas)
  const csv = toCsv(parsed.columns, rows)
  const parquet = toParquet(parsed.columns, rows, storageFor(datasetDir, parsed.columns))
  return { csv, parquet, rows }
}

/** 缺了全量就按清单重建。已经在、且哈希对得上，则不动。哈希对不上就拒绝覆盖。 */
export function ensureGeneratedFull(datasetDir: string): void {
  const manifest = readStoredManifest(datasetDir)
  if (!manifest) throw new Error(`${datasetDir} 没有清单，无法生成全量`)
  const csvTarget = join(datasetDir, manifest.latest.files.csv.path)
  const parquetTarget = join(datasetDir, manifest.latest.files.parquet.path)
  const csvOk = existsSync(csvTarget) && sha256(readFileSync(csvTarget)) === manifest.latest.files.csv.sha256
  const parquetOk = existsSync(parquetTarget) && sha256(readFileSync(parquetTarget)) === manifest.latest.files.parquet.sha256
  if (csvOk && parquetOk) return
  if (existsSync(csvTarget) && !csvOk) throw new Error('全量 CSV 与清单哈希不一致，拒绝覆盖失真文件')
  if (existsSync(parquetTarget) && !parquetOk) throw new Error('全量 Parquet 与清单哈希不一致，拒绝覆盖失真文件')
  const built = reconstructTable(datasetDir, manifest)
  if (!csvOk) {
    if (sha256(built.csv) !== manifest.latest.files.csv.sha256) {
      throw new Error('基线与增量重建出的 CSV 与清单哈希不一致')
    }
    writeAtomic(csvTarget, built.csv)
  }
  if (!parquetOk) {
    if (sha256(built.parquet) !== manifest.latest.files.parquet.sha256) {
      throw new Error('基线与增量重建出的 Parquet 与清单哈希不一致')
    }
    writeAtomic(parquetTarget, built.parquet)
  }
}

export function loadCurrentRows(datasetDir: string, primaryKey: readonly string[]): TableRow[] {
  if (!existsSync(join(datasetDir, 'manifest.json'))) return []
  ensureGeneratedFull(datasetDir)
  const manifest = readStoredManifest(datasetDir)
  if (!manifest) return []
  return parseCsv(readFileSync(join(datasetDir, manifest.latest.files.csv.path), 'utf8'), primaryKey).rows
}

export function materializeTree(outRoot: string): number {
  const btc = join(outRoot, 'btc')
  if (!existsSync(btc)) return 0
  let count = 0
  for (const name of readdirSync(btc)) {
    const dir = join(btc, name)
    if (!existsSync(join(dir, 'manifest.json'))) continue
    ensureGeneratedFull(dir)
    count += 1
  }
  return count
}

export function effectivePublishedAt(requested: string | null, alreadyPublished: boolean, confirmPublication: boolean): string | null {
  if (requested === null) return null
  if (confirmPublication || alreadyPublished) return requested
  return null
}

export function deltaDownload(delta: { path: string; bytes: number; parquet?: { path: string; bytes: number } | null }): {
  path: string
  bytes: number
} {
  if (delta.parquet) return { path: delta.parquet.path, bytes: delta.parquet.bytes }
  return { path: delta.path, bytes: delta.bytes }
}

export function dataCutoffOf(rows: readonly { dt: string }[]): { start: string | null; end: string | null; noteZh: string } {
  let start: string | null = null
  let end: string | null = null
  for (const row of rows) {
    if (start === null || row.dt < start) start = row.dt
    if (end === null || row.dt > end) end = row.dt
  }
  return {
    start,
    end,
    noteZh: '这是表内日期的最小和最大，不是发布日。各字段自己的最后观测在 quality.json。',
  }
}

export const STORAGE_LAYOUT = {
  baselineParquet: 'baseline/full.parquet',
  baselineCsv: 'baseline/full.csv',
  incrementalParquet: 'daily/*/delta.parquet',
  incrementalZip: 'daily/*/delta.zip',
  generated: ['full.csv', 'full.parquet'],
  noteZh: '最新全量 CSV 与最新全量 Parquet 由构建生成，不提交进 Git。基线写入后不改。增量 ZIP 仍用来重建；增量 Parquet 是每日下载。',
} as const

export const INPUT_BATCH_NOTE =
  '这个 id 是导出当时 public/data 里 JSON 字节的 SHA-256。四张表的 id 相同，才是同一次输入。'

export function inputBatchRecord(id: string | null | undefined): { id: string; noteZh: string } | null {
  if (!id) return null
  return { id, noteZh: INPUT_BATCH_NOTE }
}

/** 已经盖过 publishedAt 的基线冻结输入批次。未发布时，这一轮的 id 就是即将公开的批次。 */
export function rootInputBatch(
  previous: { baseline: { publishedAt?: string | null }; inputBatch?: { id: string; noteZh: string } | null } | null,
  nextId: string | null | undefined,
  establishBaseline: boolean,
): { id: string; noteZh: string } | null {
  const published = previous?.baseline.publishedAt != null && previous.baseline.publishedAt !== ''
  if (published && !establishBaseline) return previous?.inputBatch ?? null
  return inputBatchRecord(nextId) ?? previous?.inputBatch ?? null
}

export function patchLineage(datasetDir: string, patch: { publishedAt?: string | null; inputBatch?: string | null }): void {
  const file = join(datasetDir, 'lineage.json')
  if (!existsSync(file)) return
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (typeof parsed !== 'object' || parsed === null) return
  const row = parsed as { publishedAt?: string | null; inputBatch?: string | null }
  if ('publishedAt' in patch) row.publishedAt = patch.publishedAt ?? null
  if ('inputBatch' in patch) row.inputBatch = patch.inputBatch ?? null
  writeAtomic(file, pretty(row))
}

export function lineageText(input: {
  dataset: string
  generatedAt: string
  publishedAt: string | null
  isBackfill: boolean
  inputBatchId: string | null
  dataCutoff: { start: string | null; end: string | null }
  upstreamStale: boolean
  pointInTimeZh: string
  notesZh: readonly string[]
}): string {
  return pretty({
    dataset: input.dataset,
    dataCutoff: input.dataCutoff,
    generatedAt: input.generatedAt,
    publishedAt: input.publishedAt,
    history: input.isBackfill ? 'backfill' : 'incremental',
    inputBatch: input.inputBatchId,
    upstreamStale: input.upstreamStale,
    dependsOnDatasets: [],
    pointInTimeZh: input.pointInTimeZh,
    notesZh: input.notesZh,
  })
}
