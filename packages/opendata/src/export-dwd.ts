/**
 * 导出 dwd_btc_daily。
 *
 * 工作树里只保留一份最新全量。每日增量一旦写进 `daily/` 就不再覆盖。
 * 同一批输入再跑一次不产生新的增量，也不改已有文件。
 * 上游少给了几天时，已发布的日期还留在全量里。
 */

import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { registry, type MetricContract } from '@slowmoonship/metrics'

import { DWD_COLUMNS, PLANNED_DATASETS, REDISTRIBUTABLE_LICENSES, type ColumnSpec } from './columns.js'
import {
  BACKFILL_NOTE_EN,
  BACKFILL_NOTE_ZH,
  dictionaryMarkdown,
  fieldQuality,
  licenseMarkdown,
  schemaDocument,
  type FieldQuality,
  type OpenField,
  type WithheldColumn,
} from './documents.js'
import {
  applyDeltas,
  parseCsv,
  parseDeltaCsv,
  toCsv,
  toDeltaCsv,
  toParquet,
  unzip,
  zip,
  type DeltaRow,
  type TableRow,
} from './encode.js'
import { pretty, sha256 } from './hash.js'
import { loadSeries, type LoadedSeries } from './read.js'

export { applyDeltas, parseCsv, parseDeltaCsv, unzip }

const DATASET = 'dwd_btc_daily'
const PROTOCOL = 'signal-opendata-delta-v1'

type FileRef = Readonly<{ path: string; sha256: string; bytes: number }>

type BaselineRef = Readonly<{
  releaseDate: string
  publishedAt: string
  revision: 1
  isBackfilled: true
  rowCount: number
  sha256: Readonly<{ csv: string; parquet: string }>
  noteZh: string
  noteEn: string
}>

type DeltaRef = Readonly<{
  releaseDate: string
  publishedAt: string
  revision: number
  isBackfilled: false
  path: string
  manifestPath: string
  sha256: string
  bytes: number
  upserts: number
  deletes: number
}>

export type DatasetManifest = Readonly<{
  protocol: typeof PROTOCOL
  dataset: typeof DATASET
  primaryKey: readonly ['dt']
  merge: 'upsert-full-row'
  baseline: BaselineRef
  latest: Readonly<{
    releaseDate: string
    publishedAt: string
    revision: number
    isBackfilled: boolean
    rowCount: number
    columnCount: number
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
}>

export type ExportResult = Readonly<{
  status: 'created' | 'unchanged' | 'revised'
  rows: number
  columns: readonly string[]
  withheld: readonly WithheldColumn[]
  manifest: DatasetManifest
  quality: QualityReport
}>

type QualityReport = Readonly<{
  dataset: typeof DATASET
  baselineNoteZh: string
  baselineNoteEn: string
  latestIsBackfill: boolean
  retainedDates: number
  retainedCells: number
  netflow: Readonly<{ compared: number; mismatches: number }>
  fields: readonly FieldQuality[]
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

function buildIncoming(fields: readonly OpenField[]): TableRow[] {
  const dates = new Set<string>()
  for (const field of fields) {
    for (const dt of field.series.byDay.keys()) dates.add(dt)
  }
  return [...dates].sort().map((dt) => {
    const cells: Record<string, string | null> = {}
    for (const field of fields) cells[field.spec.name] = field.series.byDay.get(dt)?.raw ?? null
    return { dt, cells }
  })
}

function mergeRows(
  previous: readonly TableRow[] | null,
  incoming: readonly TableRow[],
  columns: readonly string[],
): { rows: TableRow[]; retainedDates: number; retainedCells: number } {
  if (!previous) return { rows: [...incoming], retainedDates: 0, retainedCells: 0 }
  const prevByDay = new Map(previous.map((row) => [row.dt, row]))
  const nextByDay = new Map(incoming.map((row) => [row.dt, row]))
  const dates = [...new Set([...prevByDay.keys(), ...nextByDay.keys()])].sort()
  const rows: TableRow[] = []
  let retainedDates = 0
  let retainedCells = 0
  for (const dt of dates) {
    const prev = prevByDay.get(dt)
    const next = nextByDay.get(dt)
    if (!next && prev) {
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
      const oldValue = prev.cells[name] ?? null
      const newValue = next.cells[name] ?? null
      if (newValue === null && oldValue !== null) {
        cells[name] = oldValue
        retainedCells += 1
      } else cells[name] = newValue
    }
    rows.push({ dt, cells })
  }
  return { rows, retainedDates, retainedCells }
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

function netflowCheck(rows: readonly TableRow[]): { compared: number; mismatches: number } {
  let compared = 0
  let mismatches = 0
  for (const row of rows) {
    const inflow = row.cells['exchange_inflow_btc'] ?? null
    const outflow = row.cells['exchange_outflow_btc'] ?? null
    const netflow = row.cells['exchange_netflow_btc'] ?? null
    if (inflow === null || outflow === null || netflow === null) continue
    compared += 1
    if (Math.abs(Number(inflow) - Number(outflow) - Number(netflow)) > 1e-6) mismatches += 1
  }
  return { compared, mismatches }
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

function deltaPaths(releaseDate: string, revision: number): { zipPath: string; manifestPath: string } {
  const dir = revision === 1 ? `daily/${releaseDate}` : `daily/${releaseDate}/r${revision}`
  return { zipPath: `${dir}/delta.zip`, manifestPath: `${dir}/manifest.json` }
}

function replaceDatasetDir(dest: string, files: ReadonlyMap<string, Buffer>): void {
  const staging = `${dest}.staging`
  const prev = `${dest}.prev`
  if (existsSync(dest) && existsSync(prev)) rmSync(prev, { recursive: true, force: true })
  if (!existsSync(dest) && existsSync(prev)) renameSync(prev, dest)
  rmSync(staging, { recursive: true, force: true })
  try {
    if (existsSync(join(dest, 'daily'))) cpSync(join(dest, 'daily'), join(staging, 'daily'), { recursive: true })
    for (const [rel, body] of files) {
      if (rel.startsWith('daily/') && existsSync(join(dest, rel))) {
        const current = readFileSync(join(dest, rel))
        if (!current.equals(body)) throw new Error(`拒绝覆盖已发布的增量 ${rel}`)
        continue
      }
      const target = join(staging, rel)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, body)
    }
    if (existsSync(dest)) renameSync(dest, prev)
    renameSync(staging, dest)
    rmSync(prev, { recursive: true, force: true })
  } catch (error) {
    rmSync(staging, { recursive: true, force: true })
    if (!existsSync(dest) && existsSync(prev)) renameSync(prev, dest)
    throw error
  }
}

function writeCatalog(outRoot: string, manifest: DatasetManifest, quality: QualityReport, withheld: readonly WithheldColumn[]): void {
  const latestDelta = manifest.deltas[manifest.deltas.length - 1] ?? null
  const csv = manifest.latest.files.csv
  const parquet = manifest.latest.files.parquet
  const starts = quality.fields.map((field) => field.firstDt).filter((dt): dt is string => dt !== null).sort()
  const ends = quality.fields.map((field) => field.lastDt).filter((dt): dt is string => dt !== null).sort()
  const catalog = {
    version: 'V0.2.0',
    datasets: [
      {
        id: DATASET,
        status: 'published',
        version: 'V0.2.0',
        nameZh: 'BTC 日频基础数据',
        nameEn: 'BTC daily fundamentals',
        table: DATASET,
        summaryZh: 'BTC 主网的 UTC 日频基础数据。下载后可以直接分析，不必再请求上游接口。',
        grainZh: 'BTC 网络 × UTC 自然日',
        coverage: { start: starts[0] ?? null, end: ends[ends.length - 1] ?? null },
        rows: manifest.latest.rowCount,
        fields: manifest.latest.columnCount,
        updatedAt: manifest.latest.publishedAt,
        frequencyZh: '每日。计划时刻为北京时间 12:37，实际发布时间见 manifest 的 publishedAt。',
        bytes: { csv: csv.bytes, parquet: parquet.bytes, latestDelta: latestDelta?.bytes ?? null },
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
          latestDelta: latestDelta?.path ? `btc/${DATASET}/${latestDelta.path}` : null,
          deltas: manifest.deltas.map((delta) => ({
            releaseDate: delta.releaseDate,
            revision: delta.revision,
            path: `btc/${DATASET}/${delta.path}`,
          })),
        },
      },
      ...PLANNED_DATASETS.map((item) => ({
        id: item.version,
        status: 'planned',
        version: item.version,
        nameZh: item.nameZh,
        summaryZh: item.summaryZh,
      })),
    ],
  }
  const target = join(outRoot, 'catalog.json')
  mkdirSync(outRoot, { recursive: true })
  const tmp = `${target}.${process.pid}.tmp`
  writeFileSync(tmp, pretty(catalog))
  renameSync(tmp, target)
}

export function exportDwdBtcDaily(input: {
  dataDir: string
  outRoot: string
  releaseDate: string
  publishedAt: string
}): ExportResult {
  const opened = DWD_COLUMNS.map((spec) => openColumn(input.dataDir, spec))
  const fields = opened.flatMap((item) => ('field' in item ? [item.field] : []))
  const withheld = opened.flatMap((item) => ('withheld' in item ? [item.withheld] : []))
  if (fields.length === 0) throw new Error('没有可开放的字段，拒绝发布空数据集')
  const columns = fields.map((field) => field.spec.name)
  const incoming = buildIncoming(fields)
  if (incoming.length === 0) throw new Error('开放字段没有任何日期，拒绝发布')

  const datasetDir = join(input.outRoot, 'btc', DATASET)
  const manifestPath = join(datasetDir, 'manifest.json')
  const previousManifest = readManifest(manifestPath)
  let previousRows: TableRow[] | null = null
  let previousColumns: string[] | null = null
  if (previousManifest) {
    const csvPath = join(datasetDir, previousManifest.latest.files.csv.path)
    if (!existsSync(csvPath)) throw new Error('清单指向的全量 CSV 不在，拒绝继续')
    const csvText = readFileSync(csvPath, 'utf8')
    if (sha256(csvText) !== previousManifest.latest.files.csv.sha256) {
      throw new Error('全量 CSV 与清单哈希不一致，拒绝在失真的基线上继续')
    }
    const parsed = parseCsv(csvText)
    previousRows = parsed.rows
    previousColumns = parsed.columns
  }

  const merged = mergeRows(previousRows, incoming, columns)
  const rows = merged.rows
  const qualities = fields.map((field) => fieldQuality(field, rows))
  const netflow = netflowCheck(rows)
  const issues = [
    ...qualities.filter((field) => field.stale).map((field) => `${field.name} 的来源快照标记为 stale，本列保留上一份有效值`),
    ...qualities.filter((field) => field.ingestedAt === null).map((field) => `${field.name} 没有可恢复的 ingestedAt`),
    ...(netflow.mismatches > 0 ? [`交易所净流入与父序列有 ${netflow.mismatches} 天不一致`] : []),
    ...(merged.retainedDates > 0 ? [`有 ${merged.retainedDates} 个日期只存在于上一份全量，已保留`] : []),
  ]
  const quality: QualityReport = {
    dataset: DATASET,
    baselineNoteZh: BACKFILL_NOTE_ZH,
    baselineNoteEn: BACKFILL_NOTE_EN,
    latestIsBackfill: previousManifest === null,
    retainedDates: merged.retainedDates,
    retainedCells: merged.retainedCells,
    netflow,
    fields: qualities,
    withheld,
    issues,
  }
  const qualityText = pretty(quality)
  const csvText = toCsv(columns, rows)
  const csvHash = sha256(csvText)
  if (
    previousManifest &&
    previousManifest.latest.files.csv.sha256 === csvHash &&
    existsSync(join(datasetDir, 'quality.json')) &&
    readFileSync(join(datasetDir, 'quality.json'), 'utf8') === qualityText
  ) {
    writeCatalog(input.outRoot, previousManifest, quality, withheld)
    return { status: 'unchanged', rows: rows.length, columns, withheld, manifest: previousManifest, quality }
  }

  const parquet = toParquet(columns, rows)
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

  const shapeChanged =
    previousColumns !== null &&
    (previousColumns.length !== columns.length || previousColumns.some((name, index) => name !== columns[index]))
  // 列集合变了就必须把整行放进增量，否则只靠旧基线补不出新列。
  const touched = !previousManifest ? [] : shapeChanged ? rows : changedRows(previousRows, rows, columns)
  const deltas = [...(previousManifest?.deltas ?? [])]
  if (previousManifest && touched.length > 0) {
    const revision = deltas.filter((delta) => delta.releaseDate === input.releaseDate).reduce((max, delta) => Math.max(max, delta.revision), 0) + 1
    const paths = deltaPaths(input.releaseDate, revision)
    const deltaRows: DeltaRow[] = touched.map((row) => ({ op: 'upsert', dt: row.dt, cells: row.cells }))
    const revisions = revisionLog(previousRows, touched, columns)
    const payload = zip([
      { name: 'rows.csv', data: Buffer.from(toDeltaCsv(columns, deltaRows)) },
      { name: 'revisions.json', data: Buffer.from(pretty(revisions)) },
    ])
    const deltaManifest = {
      dataset: DATASET,
      protocol: PROTOCOL,
      releaseDate: input.releaseDate,
      publishedAt: input.publishedAt,
      revision,
      isBackfilled: false,
      op: 'upsert-full-row',
      primaryKey: ['dt'],
      upserts: deltaRows.length,
      deletes: 0,
      sha256: sha256(payload),
    }
    put(paths.zipPath, payload)
    put(paths.manifestPath, pretty(deltaManifest))
    deltas.push({
      releaseDate: input.releaseDate,
      publishedAt: input.publishedAt,
      revision,
      isBackfilled: false,
      path: paths.zipPath,
      manifestPath: paths.manifestPath,
      sha256: sha256(payload),
      bytes: payload.length,
      upserts: deltaRows.length,
      deletes: 0,
    })
  }

  const baseline: BaselineRef = previousManifest?.baseline ?? {
    releaseDate: input.releaseDate,
    publishedAt: input.publishedAt,
    revision: 1,
    isBackfilled: true,
    rowCount: rows.length,
    sha256: { csv: csvHash, parquet: sha256(parquet) },
    noteZh: BACKFILL_NOTE_ZH,
    noteEn: BACKFILL_NOTE_EN,
  }
  const manifest: DatasetManifest = {
    protocol: PROTOCOL,
    dataset: DATASET,
    primaryKey: ['dt'],
    merge: 'upsert-full-row',
    baseline,
    latest: {
      releaseDate: previousManifest && touched.length === 0 ? previousManifest.latest.releaseDate : input.releaseDate,
      publishedAt: previousManifest && touched.length === 0 ? previousManifest.latest.publishedAt : input.publishedAt,
      revision: deltas.length === 0 ? 1 : (deltas[deltas.length - 1]?.revision ?? 1),
      isBackfilled: deltas.length === 0,
      rowCount: rows.length,
      columnCount: columns.length,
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
  }
  put('manifest.json', pretty(manifest))
  replaceDatasetDir(datasetDir, files)
  writeCatalog(input.outRoot, manifest, quality, withheld)
  return {
    status: previousManifest ? 'revised' : 'created',
    rows: rows.length,
    columns,
    withheld,
    manifest,
    quality,
  }
}

export function loadSeriesForTest(file: string, id: string): LoadedSeries {
  return loadSeries(file, id)
}
