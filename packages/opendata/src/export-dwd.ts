/**
 * 导出 dwd_btc_daily。
 *
 * `baseline/` 是首次发布的全量，写入后字节不再改。
 * `full.csv` / `full.parquet` 是当前最新全量。
 * `daily/` 里的增量包一旦写好就不再覆盖。
 * 日期从文件里消失，或抓取窗口变短，都只当暂时缺失，保留上一行。
 * 只有新鲜快照里仍然带着这个时间戳、并且值明确写成 null，才撤销该格。
 */

import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { registry, type MetricContract } from '@slowmoonship/metrics'

import { DWD_COLUMNS, REDISTRIBUTABLE_LICENSES, type ColumnSpec } from './columns.js'
import {
  BACKFILL_NOTE_EN,
  BACKFILL_NOTE_ZH,
  classifyField,
  dictionaryMarkdown,
  fieldQuality,
  licenseMarkdown,
  schemaDocument,
  type FieldQuality,
  type OpenField,
  type QualityFinding,
  type WithheldColumn,
} from './documents.js'
import {
  applyDeltas,
  deltaLocation,
  parseCsv,
  parseDeltaCsv,
  toCsv,
  toDeltaCsv,
  toDeltaParquet,
  toParquet,
  unzip,
  zip,
  type DeltaRow,
  type TableRow,
} from './encode.js'
import { pretty, sha256 } from './hash.js'
import {
  STORAGE_LAYOUT,
  dataCutoffOf,
  deltaDownload,
  effectivePublishedAt,
  ensureGeneratedFull,
  lineageText,
  patchLineage,
  rootInputBatch,
  recoverDatasetDir,
} from './materialize.js'
import { mergedCatalogBody } from './publish.js'
import { loadSeries, type LoadedSeries } from './read.js'

export { applyDeltas, parseCsv, parseDeltaCsv, unzip }

const DATASET = 'dwd_btc_daily'
const PROTOCOL = 'signal-opendata-delta-v1'

type FileRef = Readonly<{ path: string; sha256: string; bytes: number }>

type BaselineRef = Readonly<{
  batchId: 'baseline'
  releaseDate: string
  generatedAt: string
  publishedAt: string | null
  revision: 1
  isBackfilled: true
  rowCount: number
  columnCount: number
  businessFieldCount: number
  files: Readonly<{ csv: FileRef; parquet: FileRef }>
  sha256: Readonly<{ csv: string; parquet: string }>
  noteZh: string
  noteEn: string
}>

type DeltaRef = Readonly<{
  batchId: string
  releaseDate: string
  generatedAt: string
  publishedAt: string | null
  revision: number
  isBackfilled: false
  path: string
  manifestPath: string
  sha256: string
  bytes: number
  inputBatchId?: string | null
  changes?: { start: string | null; end: string | null; inserts: number; updates: number }
  upserts: number
  deletes: number
  parquet?: { path: string; sha256: string; bytes: number } | null
}>

export type DatasetManifest = Readonly<{
  protocol: typeof PROTOCOL
  dataset: typeof DATASET
  primaryKey: readonly ['dt']
  merge: 'upsert-full-row'
  baseline: BaselineRef
  latest: Readonly<{
    batchId: string
    releaseDate: string
    generatedAt: string
    publishedAt: string | null
    revision: number
    isBackfilled: boolean
    rowCount: number
    columnCount: number
    businessFieldCount: number
    files: Readonly<{
      csv: FileRef
      parquet: FileRef
      schema: FileRef
      dictionary: FileRef
      quality: FileRef
      license: FileRef
    }>
  }>
  deltas: readonly DeltaRef[]
  storage?: typeof STORAGE_LAYOUT
  inputBatch?: { id: string; noteZh: string } | null
  latestInputBatchId?: string | null
  dataCutoff?: { start: string | null; end: string | null; noteZh: string }
}>

export type ExportResult = Readonly<{
  status: 'created' | 'unchanged' | 'revised' | 'published'
  rows: number
  columns: readonly string[]
  withheld: readonly WithheldColumn[]
  manifest: DatasetManifest
  quality: QualityReport
  transition: Readonly<{
    retainedDates: number
    retainedCells: number
    revokedCells: number
    deletedDates: number
  }>
}>

type QualityReport = Readonly<{
  dataset: typeof DATASET
  summaryZh: string
  summaryEn: string
  completeness: 'partial' | 'aligned'
  baselineNoteZh: string
  baselineNoteEn: string
  latestIsBackfill: boolean
  netflow: Readonly<{ compared: number; mismatches: number; filledFromParents: number; omittedDespiteParents: number }>
  fields: readonly FieldQuality[]
  findings: readonly QualityFinding[]
  withheld: readonly WithheldColumn[]
  issues: readonly string[]
}>

function fileOf(path: string, body: Buffer | string): FileRef {
  const bytes = Buffer.byteLength(body)
  return { path, sha256: sha256(body), bytes }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readManifest(file: string): DatasetManifest | null {
  if (!existsSync(file)) return null
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(parsed) || parsed['protocol'] !== PROTOCOL || !isRecord(parsed['baseline']) || !isRecord(parsed['latest'])) {
    throw new Error(`${file} 不是可识别的开放数据清单，拒绝另起一份基线盖住它`)
  }
  const baseline = parsed['baseline']
  if (!isRecord(baseline) || !isRecord(baseline['files'])) {
    throw new Error(`${file} 没有不可变基线文件，拒绝在这份旧清单上继续`)
  }
  return parsed as DatasetManifest
}

function seriesPath(dataDir: string, spec: ColumnSpec): string {
  return spec.kind === 'metric'
    ? join(dataDir, `${spec.id}.json`)
    : join(dataDir, 'sources', `${spec.id}.json`)
}

function contractsMatch(file: MetricContract, expected: MetricContract): boolean {
  return (
    file.unit === expected.unit &&
    file.scale === expected.scale &&
    file.aggregation === expected.aggregation &&
    file.window === expected.window
  )
}

function openColumn(dataDir: string, spec: ColumnSpec): { field: OpenField } | { withheld: WithheldColumn } {
  const file = seriesPath(dataDir, spec)
  if (!existsSync(file)) {
    const reasonZh =
      spec.kind === 'source'
        ? '父序列还没有落盘。不能从净流入反推流入或流出。'
        : '发布文件不存在，本列不开放。'
    const reasonEn =
      spec.kind === 'source'
        ? 'The parent series is not stored. Inflow and outflow are not inferred from netflow.'
        : 'No published file, so this column is not released.'
    return { withheld: { name: spec.name, id: spec.id, reasonZh, reasonEn } }
  }
  const series = loadSeries(file, spec.id)
  if (spec.kind === 'metric') {
    const definition = registry.get(spec.id)
    if (!series.contract || !contractsMatch(series.contract, definition.contract)) {
      return {
        withheld: {
          name: spec.name,
          id: spec.id,
          reasonZh: '发布文件的单位、聚合或窗口与注册表不一致。',
          reasonEn: 'The published contract does not match the metric registry.',
        },
      }
    }
  } else if (
    series.contract?.unit !== 'btc' ||
    series.contract.aggregation !== 'sum' ||
    series.contract.window !== 'calendar-day-utc'
  ) {
    return {
      withheld: {
        name: spec.name,
        id: spec.id,
        reasonZh: '父序列口径不是 UTC 自然日的 BTC 合计。',
        reasonEn: 'The parent series is not a UTC-day BTC sum.',
      },
    }
  }
  if (series.sources.length === 0) {
    return {
      withheld: {
        name: spec.name,
        id: spec.id,
        reasonZh: '发布文件没有来源，不能确认再分发权限。',
        reasonEn: 'The file has no source, so redistribution is not confirmed.',
      },
    }
  }
  let licenseName: string | null = null
  for (const source of series.sources) {
    const name = source.license?.name
    const known = name ? REDISTRIBUTABLE_LICENSES[name] : undefined
    if (!name || !known || source.license?.url !== known.url) {
      return {
        withheld: {
          name: spec.name,
          id: spec.id,
          reasonZh: `${source.provider}${source.metric ? ` ${source.metric}` : ''} 的再分发许可未能确认。`,
          reasonEn: `Redistribution is not confirmed for ${source.provider}${source.metric ? ` ${source.metric}` : ''}.`,
        },
      }
    }
    if (licenseName !== null && licenseName !== name) {
      return {
        withheld: {
          name: spec.name,
          id: spec.id,
          reasonZh: '同一列混有不同许可。',
          reasonEn: 'This column mixes more than one license.',
        },
      }
    }
    licenseName = name
  }
  if (!licenseName) {
    return {
      withheld: {
        name: spec.name,
        id: spec.id,
        reasonZh: '没有可确认的许可。',
        reasonEn: 'No confirmed license.',
      },
    }
  }
  const known = REDISTRIBUTABLE_LICENSES[licenseName]
  if (!known) {
    return {
      withheld: {
        name: spec.name,
        id: spec.id,
        reasonZh: '许可不在已核对名单中。',
        reasonEn: 'The license is not on the checked list.',
      },
    }
  }
  return { field: { spec, series, licenseName, licenseUrl: known.url } }
}

function buildIncoming(fields: readonly OpenField[]): { rows: TableRow[]; filledFromParents: number } {
  const dates = new Set<string>()
  for (const field of fields) {
    for (const dt of field.series.byDay.keys()) dates.add(dt)
  }
  let filledFromParents = 0
  const rows = [...dates].sort().map((dt) => {
    const cells: Record<string, string | null> = {}
    for (const field of fields) cells[field.spec.name] = field.series.byDay.get(dt)?.raw ?? null
    // 净流入的口径就是流入减流出。网页快照还没写到这一天时，两个父序列都有效就按这个差计算。
    if ((cells['exchange_netflow_btc'] ?? null) === null) {
      const inflow = cells['exchange_inflow_btc'] ?? null
      const outflow = cells['exchange_outflow_btc'] ?? null
      if (inflow !== null && outflow !== null) {
        const value = Number(inflow) - Number(outflow)
        if (Number.isFinite(value)) {
          cells['exchange_netflow_btc'] = JSON.stringify(value)
          filledFromParents += 1
        }
      }
    }
    return { dt, cells }
  })
  return { rows, filledFromParents }
}

function mergeRows(
  previous: readonly TableRow[] | null,
  incoming: readonly TableRow[],
  fields: readonly OpenField[],
): { rows: TableRow[]; retainedDates: number; retainedCells: number; revokedCells: number; deleted: TableRow[] } {
  const columns = fields.map((field) => field.spec.name)
  if (!previous) return { rows: [...incoming], retainedDates: 0, retainedCells: 0, revokedCells: 0, deleted: [] }
  const byName = new Map(fields.map((field) => [field.spec.name, field]))
  const prevByDay = new Map(previous.map((row) => [row.dt, row]))
  const nextByDay = new Map(incoming.map((row) => [row.dt, row]))
  const dates = [...new Set([...prevByDay.keys(), ...nextByDay.keys()])].sort()
  const rows: TableRow[] = []
  const deleted: TableRow[] = []
  let retainedDates = 0
  let retainedCells = 0
  let revokedCells = 0
  for (const dt of dates) {
    const prev = prevByDay.get(dt)
    const next = nextByDay.get(dt)
    if (!next && prev) {
      // 整行消失通常是窗口缩短、分页失败或文件被截断，不是权威删除。
      retainedDates += 1
      const cells: Record<string, string | null> = {}
      for (const name of columns) cells[name] = prev.cells[name] ?? null
      rows.push({ dt, cells })
      continue
    }
    if (!prev || !next) {
      if (next) rows.push({ dt: next.dt, cells: { ...next.cells } })
      continue
    }
    const cells: Record<string, string | null> = {}
    for (const name of columns) {
      const field = byName.get(name)
      const oldValue = prev.cells[name] ?? null
      const incomingValue = next.cells[name] ?? null
      const point = field?.series.byDay.get(dt)
      const fresh = field ? !field.series.stale : true
      if (!fresh) {
        if (incomingValue === null && oldValue !== null) {
          cells[name] = oldValue
          retainedCells += 1
        } else cells[name] = incomingValue
        continue
      }
      if (incomingValue !== null) {
        cells[name] = incomingValue
        continue
      }
      // 时间戳还在、值明确是 null：这是修订。时间戳本身消失：先留着。
      if (oldValue !== null && point !== undefined && point.raw === null) {
        revokedCells += 1
        cells[name] = null
        continue
      }
      if (oldValue !== null && point === undefined) {
        cells[name] = oldValue
        retainedCells += 1
        continue
      }
      cells[name] = null
    }
    rows.push({ dt, cells })
  }
  return { rows, retainedDates, retainedCells, revokedCells, deleted }
}

function changedRows(previous: readonly TableRow[] | null, rows: readonly TableRow[], columns: readonly string[]): TableRow[] {
  const prevByDay = new Map((previous ?? []).map((row) => [row.dt, row]))
  return rows.filter((row) => {
    const prev = prevByDay.get(row.dt)
    if (!prev) return true
    return columns.some((name) => (prev.cells[name] ?? null) !== (row.cells[name] ?? null))
  })
}

function revisionLog(previous: readonly TableRow[] | null, touched: readonly TableRow[], columns: readonly string[]) {
  const prevByDay = new Map((previous ?? []).map((row) => [row.dt, row]))
  const revisions: { dt: string; fields: { name: string; old: string | null; new: string | null }[] }[] = []
  for (const row of touched) {
    const prev = prevByDay.get(row.dt)
    const fields = columns
      .filter((name) => (prev?.cells[name] ?? null) !== (row.cells[name] ?? null))
      .map((name) => ({ name, old: prev?.cells[name] ?? null, new: row.cells[name] ?? null }))
    if (fields.length > 0) revisions.push({ dt: row.dt, fields })
  }
  return revisions
}

function netflowCheck(rows: readonly TableRow[]): { compared: number; mismatches: number; omittedDespiteParents: number } {
  let compared = 0
  let mismatches = 0
  let omittedDespiteParents = 0
  for (const row of rows) {
    const inflow = row.cells['exchange_inflow_btc'] ?? null
    const outflow = row.cells['exchange_outflow_btc'] ?? null
    const netflow = row.cells['exchange_netflow_btc'] ?? null
    if (inflow === null || outflow === null) continue
    if (netflow === null) {
      omittedDespiteParents += 1
      continue
    }
    compared += 1
    if (Math.abs(Number(inflow) - Number(outflow) - Number(netflow)) > 1e-6) mismatches += 1
  }
  return { compared, mismatches, omittedDespiteParents }
}

function sampleRows(rows: readonly TableRow[], columns: readonly string[]): TableRow[] {
  const picked: TableRow[] = []
  const push = (row: TableRow | undefined) => {
    if (!row || picked.some((item) => item.dt === row.dt)) return
    picked.push(row)
  }
  push(rows[0])
  push(rows.find((row) => columns.some((name) => (row.cells[name] ?? null) === null)))
  push(rows.find((row) => columns.some((name) => {
    const cell = row.cells[name] ?? null
    return cell !== null && Number(cell) === 0
  })))
  push(rows[Math.floor(rows.length / 2)])
  push(rows[rows.length - 1])
  return picked
}

function replaceDatasetDir(
  dest: string,
  files: ReadonlyMap<string, Buffer>,
  catalog: { path: string; body: string } | null,
  options?: { replaceBaseline?: boolean },
): void {
  const staging = `${dest}.staging`
  const prev = `${dest}.prev`
  const catalogTmp = catalog ? `${catalog.path}.${process.pid}.tmp` : ''
  if (existsSync(dest) && existsSync(prev)) rmSync(prev, { recursive: true, force: true })
  if (!existsSync(dest) && existsSync(prev)) renameSync(prev, dest)
  rmSync(staging, { recursive: true, force: true })
  try {
    for (const keep of ['daily', 'baseline']) {
      if (existsSync(join(dest, keep))) cpSync(join(dest, keep), join(staging, keep), { recursive: true })
    }
    for (const [rel, body] of files) {
      if ((rel.startsWith('daily/') || rel.startsWith('baseline/')) && existsSync(join(dest, rel))) {
        const current = readFileSync(join(dest, rel))
        if (current.equals(body)) continue
        if (rel.startsWith('baseline/') && options?.replaceBaseline === true) {
          // 尚未公开、且没有增量的候选基线，允许整份换成正式首发基线。
        } else {
          throw new Error(`拒绝覆盖已发布的 ${rel}`)
        }
      }
      const target = join(staging, rel)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, body)
    }
    if (catalog) {
      mkdirSync(dirname(catalog.path), { recursive: true })
      writeFileSync(catalogTmp, catalog.body)
    }
    if (existsSync(dest)) renameSync(dest, prev)
    renameSync(staging, dest)
    if (catalog) {
      try {
        renameSync(catalogTmp, catalog.path)
      } catch (error) {
        rmSync(dest, { recursive: true, force: true })
        if (existsSync(prev)) renameSync(prev, dest)
        throw error
      }
    }
    rmSync(prev, { recursive: true, force: true })
  } catch (error) {
    rmSync(staging, { recursive: true, force: true })
    if (catalogTmp) rmSync(catalogTmp, { force: true })
    if (!existsSync(dest) && existsSync(prev)) renameSync(prev, dest)
    throw error
  }
}

function catalogDocument(outRoot: string, manifest: DatasetManifest, quality: QualityReport, withheld: readonly WithheldColumn[]): string {
  const latestDelta = manifest.deltas[manifest.deltas.length - 1] ?? null
  const latestDownload = latestDelta ? deltaDownload(latestDelta) : null
  const csv = manifest.latest.files.csv
  const parquet = manifest.latest.files.parquet
  const starts = quality.fields.map((field) => field.firstDt).filter((dt): dt is string => dt !== null).sort()
  const ends = quality.fields.map((field) => field.lastDt).filter((dt): dt is string => dt !== null).sort()
  return mergedCatalogBody(outRoot, {
    id: DATASET,
    status: 'published',
    version: 'V0.2.0',
    nameZh: 'BTC 日频基础数据',
    nameEn: 'BTC daily fundamentals',
    table: DATASET,
    summaryZh: 'BTC 主网的 UTC 日频基础数据。下载后可以直接分析，不必再请求上游接口。',
    grainZh: 'BTC 网络 × UTC 自然日',
    coverage: { start: starts[0] ?? null, end: ends[ends.length - 1] ?? null },
    primaryKey: manifest.primaryKey,
    baselinePublishedAt: manifest.baseline.publishedAt,
    rows: manifest.latest.rowCount,
    columns: manifest.latest.columnCount,
    businessFields: manifest.latest.businessFieldCount,
    publishedAt: manifest.latest.publishedAt,
    generatedAt: manifest.latest.generatedAt,
    frequencyZh: '每日。计划时刻为北京时间 12:37。实际发布时间是 publishedAt；generatedAt 只是导出程序的本地时间。',
    bytes: { csv: csv.bytes, parquet: parquet.bytes, latestDelta: latestDownload?.bytes ?? null },
    license: { name: 'CC BY-NC 4.0', url: 'https://creativecommons.org/licenses/by-nc/4.0/', summaryZh: '非商业使用，必须署名 Coin Metrics。代码许可另计。' },
    backfill: manifest.baseline.isBackfilled,
    withheld: withheld.map((column) => column.name),
    downloads: {
      csv: `btc/${DATASET}/full.csv`,
      parquet: `btc/${DATASET}/full.parquet`,
      dictionary: `btc/${DATASET}/dictionary.md`,
      quality: `btc/${DATASET}/quality.json`,
      license: `btc/${DATASET}/LICENSE.md`,
      schema: `btc/${DATASET}/schema.json`,
      manifest: `btc/${DATASET}/manifest.json`,
      lineage: `btc/${DATASET}/lineage.json`,
      latestDelta: latestDownload ? `btc/${DATASET}/${latestDownload.path}` : null,
      deltas: manifest.deltas.map((delta) => ({
        releaseDate: delta.releaseDate,
        revision: delta.revision,
        batchId: delta.batchId,
        path: `btc/${DATASET}/${deltaDownload(delta).path}`,
      })),
    },
  })
}

function writeCatalogFile(outRoot: string, body: string): void {
  const target = join(outRoot, 'catalog.json')
  mkdirSync(outRoot, { recursive: true })
  const tmp = `${target}.${process.pid}.tmp`
  writeFileSync(tmp, body)
  renameSync(tmp, target)
}

function stampPublishedAt(manifest: DatasetManifest, publishedAt: string | null): DatasetManifest | null {
  if (publishedAt === null || manifest.baseline.publishedAt !== null) return null
  return {
    ...manifest,
    baseline: { ...manifest.baseline, publishedAt },
    latest: { ...manifest.latest, publishedAt: manifest.latest.publishedAt ?? publishedAt },
  }
}

export function exportDwdBtcDaily(input: {
  dataDir: string
  outRoot: string
  releaseDate: string
  generatedAt: string
  publishedAt: string | null
  confirmPublication?: boolean
  establishBaseline?: boolean
  inputBatchId?: string | null
}): ExportResult {
  const opened = DWD_COLUMNS.map((spec) => openColumn(input.dataDir, spec))
  const fields = opened.flatMap((item) => ('field' in item ? [item.field] : []))
  const withheld = opened.flatMap((item) => ('withheld' in item ? [item.withheld] : []))
  if (fields.length === 0) throw new Error('没有可开放的字段，拒绝发布空数据集')
  const columns = fields.map((field) => field.spec.name)
  const columnCount = columns.length + 1
  const built = buildIncoming(fields)
  if (built.rows.length === 0) throw new Error('开放字段没有任何日期，拒绝发布')

  const datasetDir = join(input.outRoot, 'btc', DATASET)
  recoverDatasetDir(datasetDir)
  const manifestPath = join(datasetDir, 'manifest.json')
  const previousManifest = readManifest(manifestPath)
  if (
    input.establishBaseline &&
    previousManifest &&
    ((previousManifest.baseline.publishedAt != null && previousManifest.baseline.publishedAt !== '') || previousManifest.deltas.length > 0)
  ) {
    throw new Error('已发布或已有增量的基线不能重做。之后只追加增量。')
  }
  const replaceBaseline = input.establishBaseline === true && previousManifest != null
  let previousRows: TableRow[] | null = null
  let previousColumns: string[] | null = null
  if (previousManifest && !replaceBaseline) {
    ensureGeneratedFull(datasetDir)
    const csvPath = join(datasetDir, previousManifest.latest.files.csv.path)
    const csvText = readFileSync(csvPath, 'utf8')
    if (sha256(csvText) !== previousManifest.latest.files.csv.sha256) {
      throw new Error('全量 CSV 与清单哈希不一致，拒绝在失真的基线上继续')
    }
    const baselinePath = join(datasetDir, previousManifest.baseline.files.csv.path)
    if (!existsSync(baselinePath) || sha256(readFileSync(baselinePath, 'utf8')) !== previousManifest.baseline.sha256.csv) {
      throw new Error('基线 CSV 与清单不一致，拒绝继续')
    }
    const parsed = parseCsv(csvText)
    previousRows = parsed.rows
    previousColumns = parsed.columns
  }

  const merged = mergeRows(previousRows, built.rows, fields)
  const rows = merged.rows
  const shapeChanged =
    previousColumns !== null &&
    (previousColumns.length !== columns.length || previousColumns.some((name, index) => name !== columns[index]))
  const rowChanges = !previousManifest ? [] : shapeChanged ? rows : changedRows(previousRows, rows, columns)
  // 还没有任何增量、这一轮也没有改行时，最新全量仍是那份回填基线。
  const latestIsBackfill =
    previousManifest === null ||
    replaceBaseline ||
    (previousManifest.deltas.length === 0 && merged.deleted.length === 0 && rowChanges.length === 0 && !shapeChanged)
  const qualities = fields.map((field) => fieldQuality(field, rows))
  const checked = netflowCheck(rows)
  const netflow = { ...checked, filledFromParents: built.filledFromParents }
  const findings = [
    ...qualities.flatMap((field) => classifyField(field)),
    ...(netflow.mismatches > 0
      ? [{
          kind: 'source-anomaly' as const,
          field: 'exchange_netflow_btc',
          count: netflow.mismatches,
          noteZh: `有 ${netflow.mismatches} 天和流入减流出不一致。`,
          noteEn: `${netflow.mismatches} days disagree with inflow minus outflow.`,
        }]
      : []),
    ...(netflow.omittedDespiteParents > 0
      ? [{
          kind: 'source-anomaly' as const,
          field: 'exchange_netflow_btc',
          count: netflow.omittedDespiteParents,
          noteZh: `有 ${netflow.omittedDespiteParents} 天两个父序列都有效，净流入仍然是空。`,
          noteEn: `${netflow.omittedDespiteParents} days have both parents but no netflow.`,
        }]
      : []),
  ]
  const aligned = qualities.every((field) => field.coverageDays === 0 && field.internalMissing === 0 && field.lagDays === 0)
  const issues = [
    ...qualities.filter((field) => field.unverifiedZeros > 0).map((field) => `${field.name} 有 ${field.unverifiedZeros} 个对不上上游的 0`),
    ...(netflow.mismatches > 0 ? [`交易所净流入与父序列有 ${netflow.mismatches} 天不一致`] : []),
    ...(netflow.omittedDespiteParents > 0 ? [`有 ${netflow.omittedDespiteParents} 天父序列齐全但净流入为空`] : []),
  ]
  const quality: QualityReport = {
    dataset: DATASET,
    summaryZh: 'findings 按字段列出真实零值、覆盖不足、上游缺失、延迟和来源异常。issues 为空只表示没有对账失败，不表示每个字段都覆盖整张表。',
    summaryEn: 'findings list real zeros, coverage gaps, upstream gaps, delays, and source anomalies by field. An empty issues list means no reconciliation failure. It does not mean every field covers the whole table.',
    completeness: aligned ? 'aligned' : 'partial',
    baselineNoteZh: BACKFILL_NOTE_ZH,
    baselineNoteEn: BACKFILL_NOTE_EN,
    latestIsBackfill,
    netflow,
    fields: qualities,
    findings,
    withheld,
    issues,
  }
  const qualityText = pretty(quality)
  const transition = {
    retainedDates: merged.retainedDates,
    retainedCells: merged.retainedCells,
    revokedCells: merged.revokedCells,
    deletedDates: merged.deleted.length,
  }
  const csvText = toCsv(columns, rows)
  const csvHash = sha256(csvText)
  if (
    previousManifest &&
    !replaceBaseline &&
    previousManifest.latest.files.csv.sha256 === csvHash &&
    existsSync(join(datasetDir, 'quality.json')) &&
    readFileSync(join(datasetDir, 'quality.json'), 'utf8') === qualityText
  ) {
    const stamped = input.confirmPublication === true ? stampPublishedAt(previousManifest, input.publishedAt) : null
    const inputBatch = rootInputBatch(previousManifest, input.inputBatchId, false)
    const batchChanged = (previousManifest.inputBatch?.id ?? null) !== (inputBatch?.id ?? null)
    const manifest = {
      ...(stamped ?? previousManifest),
      inputBatch,
    }
    if (stamped || batchChanged) {
      const tmp = `${manifestPath}.${process.pid}.tmp`
      writeFileSync(tmp, pretty(manifest))
      renameSync(tmp, manifestPath)
      patchLineage(datasetDir, { publishedAt: manifest.latest.publishedAt, inputBatch: manifest.inputBatch?.id ?? null })
    }
    writeCatalogFile(input.outRoot, catalogDocument(input.outRoot, manifest, quality, withheld))
    return { status: stamped ? 'published' : batchChanged ? 'revised' : 'unchanged', rows: rows.length, columns, withheld, manifest, quality, transition }
  }

  const parquet = toParquet(columns, rows)
  const parquetHash = sha256(parquet)
  const schemaText = pretty(schemaDocument(fields, withheld))
  const dictionaryText = dictionaryMarkdown(fields, withheld)
  const licenseText = licenseMarkdown(fields, withheld)
  const sample = {
    rows: sampleRows(rows, columns).map((row) => ({
      dt: row.dt,
      values: Object.fromEntries(columns.map((name) => [name, row.cells[name] ?? null])),
    })),
  }
  const files = new Map<string, Buffer>()
  const put = (path: string, body: string | Buffer) => {
    files.set(path, typeof body === 'string' ? Buffer.from(body) : body)
  }
  put('full.csv', csvText)
  put('full.parquet', parquet)
  put('schema.json', schemaText)
  put('dictionary.md', dictionaryText)
  put('quality.json', qualityText)
  put('LICENSE.md', licenseText)
  put('sample.json', pretty(sample))
  if (!previousManifest || replaceBaseline) {
    put('baseline/full.csv', csvText)
    put('baseline/full.parquet', parquet)
  }

  const touched = rowChanges
  const deltas = replaceBaseline ? [] : [...(previousManifest?.deltas ?? [])]
  const deltaRows: DeltaRow[] = [
    ...merged.deleted.map((row) => ({ op: 'delete' as const, dt: row.dt, cells: row.cells })),
    ...touched.map((row) => ({ op: 'upsert' as const, dt: row.dt, cells: row.cells })),
  ]
  if (previousManifest && !replaceBaseline && deltaRows.length > 0) {
    const revision = deltas.filter((delta) => delta.releaseDate === input.releaseDate).reduce((max, delta) => Math.max(max, delta.revision), 0) + 1
    const batchId = `${input.releaseDate}.r${revision}`
    if (batchId === 'baseline' || deltas.some((delta) => delta.batchId === batchId)) {
      throw new Error(`发布批次 ${batchId} 已经存在`)
    }
    const paths = deltaLocation(input.releaseDate, revision)
    const deltaParquet = toDeltaParquet(columns, deltaRows)
    const revisions = [
      ...revisionLog(previousRows, touched, columns),
      ...merged.deleted.map((row) => ({
        dt: row.dt,
        op: 'delete',
        fields: columns
          .filter((name) => (row.cells[name] ?? null) !== null)
          .map((name) => ({ name, old: row.cells[name] ?? null, new: null })),
      })),
    ]
    const payload = zip([
      { name: 'rows.csv', data: Buffer.from(toDeltaCsv(columns, deltaRows)) },
      { name: 'revisions.json', data: Buffer.from(pretty(revisions)) },
    ])
    const prevDays = new Set(previousRows?.map((row) => row.dt) ?? [])
    const updates = touched.filter((row) => prevDays.has(row.dt)).length
    const cutoff = dataCutoffOf(deltaRows)
    const changes = { start: cutoff.start, end: cutoff.end, inserts: touched.length - updates, updates }
    const deltaManifest = {
      dataset: DATASET,
      protocol: PROTOCOL,
      batchId,
      releaseDate: input.releaseDate,
      generatedAt: input.generatedAt,
      publishedAt: effectivePublishedAt(input.publishedAt, previousManifest.baseline.publishedAt != null, input.confirmPublication === true),
      revision,
      isBackfilled: false,
      op: 'upsert-full-row',
      primaryKey: ['dt'],
      inputBatchId: input.inputBatchId ?? null,
      changes,
      upserts: touched.length,
      deletes: merged.deleted.length,
      sha256: sha256(payload),
      parquetSha256: sha256(deltaParquet),
      parquetBytes: deltaParquet.length,
    }
    put(paths.zipPath, payload)
    put(paths.parquetPath, deltaParquet)
    put(paths.manifestPath, pretty(deltaManifest))
    deltas.push({
      batchId,
      releaseDate: input.releaseDate,
      generatedAt: input.generatedAt,
      publishedAt: deltaManifest.publishedAt,
      revision,
      isBackfilled: false,
      path: paths.zipPath,
      manifestPath: paths.manifestPath,
      sha256: sha256(payload),
      bytes: payload.length,
      inputBatchId: input.inputBatchId ?? null,
      changes,
      upserts: touched.length,
      deletes: merged.deleted.length,
      parquet: { path: paths.parquetPath, sha256: sha256(deltaParquet), bytes: deltaParquet.length },
    })
  }

  const publishedAt = effectivePublishedAt(
    input.publishedAt,
    previousManifest?.baseline.publishedAt != null,
    input.confirmPublication === true,
  )
  const baseline: BaselineRef = previousManifest && !replaceBaseline
    ? { ...previousManifest.baseline, publishedAt: previousManifest.baseline.publishedAt ?? publishedAt }
    : {
        batchId: 'baseline',
        releaseDate: input.releaseDate,
        generatedAt: input.generatedAt,
        publishedAt,
        revision: 1,
        isBackfilled: true,
        rowCount: rows.length,
        columnCount,
        businessFieldCount: columns.length,
        files: {
          csv: fileOf('baseline/full.csv', csvText),
          parquet: fileOf('baseline/full.parquet', parquet),
        },
        sha256: { csv: csvHash, parquet: parquetHash },
        noteZh: BACKFILL_NOTE_ZH,
        noteEn: BACKFILL_NOTE_EN,
      }
  const changed = deltaRows.length > 0
  const latestBatch = deltas.length === 0 ? baseline.batchId : (deltas[deltas.length - 1]?.batchId ?? baseline.batchId)
  const manifest: DatasetManifest = {
    protocol: PROTOCOL,
    dataset: DATASET,
    primaryKey: ['dt'],
    merge: 'upsert-full-row',
    baseline,
    latest: {
      batchId: latestBatch,
      releaseDate: previousManifest && !changed ? previousManifest.latest.releaseDate : input.releaseDate,
      generatedAt: previousManifest && !changed ? previousManifest.latest.generatedAt : input.generatedAt,
      publishedAt: previousManifest && !changed ? (previousManifest.latest.publishedAt ?? publishedAt) : publishedAt,
      revision: deltas.length === 0 ? 1 : (deltas[deltas.length - 1]?.revision ?? 1),
      isBackfilled: deltas.length === 0,
      rowCount: rows.length,
      columnCount,
      businessFieldCount: columns.length,
      files: {
        csv: fileOf('full.csv', csvText),
        parquet: fileOf('full.parquet', parquet),
        schema: fileOf('schema.json', schemaText),
        dictionary: fileOf('dictionary.md', dictionaryText),
        quality: fileOf('quality.json', qualityText),
        license: fileOf('LICENSE.md', licenseText),
      },
    },
    deltas,
    storage: STORAGE_LAYOUT,
    latestInputBatchId: changed || !previousManifest ? input.inputBatchId ?? null : previousManifest.latestInputBatchId ?? null,
    inputBatch: rootInputBatch(previousManifest, input.inputBatchId, replaceBaseline),
    dataCutoff: dataCutoffOf(rows),
  }
  put('lineage.json', lineageText({
    dataset: DATASET,
    generatedAt: manifest.latest.generatedAt,
    publishedAt: manifest.latest.publishedAt,
    isBackfill: manifest.latest.isBackfilled,
    inputBatchId: manifest.inputBatch?.id ?? null,
    dataCutoff: manifest.dataCutoff ?? dataCutoffOf(rows),
    upstreamStale: qualities.some((field) => field.stale),
    pointInTimeZh: '这张表是历史回填。逐日采集时间没有保存过的保持为空。sourceTime 与 ingestedAt 是整段序列的，不是每一天的发布时间。',
    notesZh: [
      '下游表不读这张表的文件。本表导出失败时，其他表不会被标成已更新。',
      '某份来源快照是 stale 时，对应字段保留上一份有效值，质量报告标待更新。',
    ],
  }))
  put('manifest.json', pretty(manifest))
  replaceDatasetDir(datasetDir, files, {
    path: join(input.outRoot, 'catalog.json'),
    body: catalogDocument(input.outRoot, manifest, quality, withheld),
  }, { replaceBaseline })
  return {
    status: previousManifest ? 'revised' : 'created',
    rows: rows.length,
    columns,
    withheld,
    manifest,
    quality,
    transition,
  }
}

export function loadSeriesForTest(file: string, id: string): LoadedSeries {
  return loadSeries(file, id)
}
