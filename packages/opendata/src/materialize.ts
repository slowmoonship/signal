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
  parquetCodec?: 'SNAPPY'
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
  deltas: readonly { path: string; sha256?: string; parquet?: { path: string; bytes: number } | null; bytes?: number }[]
}

export function recoverDatasetDir(datasetDir: string): void {
  const backup = `${datasetDir}.prev`
  if (!existsSync(datasetDir) && existsSync(join(backup, 'manifest.json'))) renameSync(backup, datasetDir)
}

export function readStoredManifest(datasetDir: string): StoredManifest | null {
  recoverDatasetDir(datasetDir)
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
    const bytes = readFileSync(join(datasetDir, delta.path))
    if (delta.sha256 && sha256(bytes) !== delta.sha256) throw new Error(`${delta.path} 校验失败`)
    const packed = unzip(bytes)
    const text = packed.get('rows.csv')?.toString('utf8')
    if (text === undefined) throw new Error(`${delta.path} 缺少 rows.csv`)
    const change = parseDeltaCsv(text, primaryKey)
    const revisions = packed.get('revisions.json')?.toString('utf8')
    const keys = revisions ? JSON.parse(revisions) as { key?: string; dt?: string; op?: string }[] : []
    const hasKeys = keys.some((entry) => entry.key !== undefined)
    if (!hasKeys) return change
    if (keys.length !== change.rows.length) throw new Error(`${delta.path} 增量与主键记录数量不一致`)
    const rows = change.rows.map((row, index) => {
      const operation = keys[index]
      if (!operation?.key || operation.dt !== row.dt || operation.op !== row.op
        || (row.op === 'upsert' && row.key !== operation.key)) throw new Error(`${delta.path} 增量操作记录无效`)
      return { ...row, key: operation.key }
    })
    return { ...change, rows }
  })
  const rows = applyDeltas(parsed.rows, deltas.map((delta) => delta.rows))
  const columns = deltas.at(-1)?.columns ?? parsed.columns
  const csv = toCsv(columns, rows)
  const parquet = toParquet(columns, rows, storageFor(datasetDir, columns), manifest.parquetCodec)
  return { csv, parquet, rows }
}

/** 全量是缓存。先验证不可变输入与重建哈希，再修复缺失或损坏的缓存。 */
export function ensureGeneratedFull(datasetDir: string): void {
  const manifest = readStoredManifest(datasetDir)
  if (!manifest) throw new Error(`${datasetDir} 没有清单，无法生成全量`)
  const csvTarget = join(datasetDir, manifest.latest.files.csv.path)
  const parquetTarget = join(datasetDir, manifest.latest.files.parquet.path)
  const csvOk = existsSync(csvTarget) && sha256(readFileSync(csvTarget)) === manifest.latest.files.csv.sha256
  const parquetOk = existsSync(parquetTarget) && sha256(readFileSync(parquetTarget)) === manifest.latest.files.parquet.sha256
  if (csvOk && parquetOk) return
  const built = reconstructTable(datasetDir, manifest)
  if (sha256(built.csv) !== manifest.latest.files.csv.sha256 || sha256(built.parquet) !== manifest.latest.files.parquet.sha256) {
    throw new Error('基线与增量重建的全量与清单哈希不一致')
  }
  if (!csvOk) writeAtomic(csvTarget, built.csv)
  if (!parquetOk) writeAtomic(parquetTarget, built.parquet)
}

export function loadCurrentRows(datasetDir: string, primaryKey: readonly string[]): TableRow[] {
  const manifest = readStoredManifest(datasetDir)
  if (!manifest) return []
  ensureGeneratedFull(datasetDir)
  return parseCsv(readFileSync(join(datasetDir, manifest.latest.files.csv.path), 'utf8'), primaryKey).rows
}

export function materializeTree(outRoot: string): number {
  const btc = join(outRoot, 'btc')
  if (!existsSync(btc)) return 0
  let count = 0
  const names = new Set(readdirSync(btc).filter((name) => /^[a-z0-9_]+(?:\.prev)?$/.test(name)).map((name) => name.replace(/\.prev$/, '')))
  for (const name of names) {
    const dir = join(btc, name)
    if (!readStoredManifest(dir)) continue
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

/** 基线输入批次随基线冻结，只有明确重建候选基线时更新。 */
export function rootInputBatch(
  previous: { inputBatch?: { id: string; noteZh: string } | null } | null,
  nextId: string | null | undefined,
  establishBaseline: boolean,
): { id: string; noteZh: string } | null {
  if (previous && !establishBaseline) return previous.inputBatch ?? null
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
  baselinePublishedAt?: string
  publicationEvidence?: string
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
    ...(input.baselinePublishedAt ? { baselinePublishedAt: input.baselinePublishedAt } : {}),
    ...(input.publicationEvidence ? { publicationEvidence: input.publicationEvidence } : {}),
    history: input.isBackfill ? 'backfill' : 'incremental',
    inputBatch: input.inputBatchId,
    upstreamStale: input.upstreamStale,
    dependsOnDatasets: [],
    pointInTimeZh: input.pointInTimeZh,
    notesZh: input.notesZh,
  })
}
