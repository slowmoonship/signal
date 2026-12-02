/**
 * 四张开放数据表共用的发布写入。
 *
 * 基线目录一旦写好就不再改字节。full 是最新全量。
 * 日期从新快照里消失时保留旧行：窗口变短不是撤销。
 * 调用方只有在源文件仍包含该时间戳且值明确为 null 时，才把格子放进撤销集。
 */

import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { PLANNED_DATASETS } from './columns.js'
import {
  deltaLocation,
  parseCsv,
  rowKey,
  toCsv,
  toDeltaCsv,
  toDeltaParquet,
  toParquet,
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
  recoverDatasetDir,
  rootInputBatch,
} from './materialize.js'

const PROTOCOL = 'signal-opendata-delta-v1'

type FileRef = Readonly<{ path: string; sha256: string; bytes: number }>

export type ReleaseManifest = {
  protocol: typeof PROTOCOL
  dataset: string
  primaryKey: readonly string[]
  merge: 'upsert-full-row'
  baseline: {
    batchId: 'baseline'
    releaseDate: string
    generatedAt: string
    publishedAt: string | null
    publicationEvidence?: string
    revision: 1
    isBackfilled: true
    rowCount: number
    columnCount: number
    businessFieldCount: number
    files: { csv: FileRef; parquet: FileRef }
    sha256: { csv: string; parquet: string }
    noteZh: string
    noteEn: string
  }
  latest: {
    batchId: string
    releaseDate: string
    generatedAt: string
    publishedAt: string | null
    publicationEvidence?: string
    revision: number
    isBackfilled: boolean
    rowCount: number
    columnCount: number
    businessFieldCount: number
    files: {
      csv: FileRef
      parquet: FileRef
      schema: FileRef
      dictionary: FileRef
      quality: FileRef
      license: FileRef
    }
  }
  deltas: {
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
  }[]
  storage?: typeof STORAGE_LAYOUT
  inputBatch?: { id: string; noteZh: string } | null
  parquetCodec?: 'SNAPPY'
  latestInputBatchId?: string | null
  dataCutoff?: { start: string | null; end: string | null; noteZh: string }
}

export type ReleaseCard = Readonly<{
  id: string
  version: string
  nameZh: string
  nameEn: string
  summaryZh: string
  grainZh: string
  frequencyZh: string
  license: Readonly<{ name: string; url: string; summaryZh: string }>
  coverage: Readonly<{ start: string | null; end: string | null }>
  withheld: readonly string[]
}>

export type ReleaseStatus = 'created' | 'unchanged' | 'revised' | 'published'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function fileOf(path: string, body: Buffer | string): FileRef {
  return { path, sha256: sha256(body), bytes: Buffer.byteLength(body) }
}

export function readManifest(file: string): ReleaseManifest | null {
  if (!existsSync(file)) return null
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(parsed) || parsed['protocol'] !== PROTOCOL || !isRecord(parsed['baseline']) || !isRecord(parsed['latest'])) {
    throw new Error(`${file} 不是可识别的开放数据清单，拒绝另起一份基线盖住它`)
  }
  const baseline = parsed['baseline']
  if (!isRecord(baseline) || !isRecord(baseline['files'])) {
    throw new Error(`${file} 没有不可变基线文件，拒绝在这份旧清单上继续`)
  }
  return parsed as ReleaseManifest
}


export function replaceDatasetDir(
  dest: string,
  files: ReadonlyMap<string, Buffer>,
  catalog: { path: string; body: string } | null,
  options?: { replaceBaseline?: boolean; metadataOnly?: boolean },
): void {
  const staging = `${dest}.staging`
  const prev = `${dest}.prev`
  const catalogTmp = catalog ? `${catalog.path}.${process.pid}.tmp` : ''
  if (existsSync(dest) && existsSync(prev)) rmSync(prev, { recursive: true, force: true })
  if (!existsSync(dest) && existsSync(prev)) renameSync(prev, dest)
  rmSync(staging, { recursive: true, force: true })
  try {
    const retained = options?.metadataOnly ? ['.'] : ['daily', 'baseline']
    for (const keep of retained) {
      if (existsSync(join(dest, keep))) cpSync(join(dest, keep), join(staging, keep), { recursive: true })
    }
    for (const [rel, body] of files) {
      if ((rel.startsWith('daily/') || rel.startsWith('baseline/')) && existsSync(join(dest, rel))) {
        const current = readFileSync(join(dest, rel))
        if (current.equals(body)) continue
        if (options?.metadataOnly === true && /^daily\/[\d/r-]+manifest\.json$/.test(rel)) {
          // Deployment confirmation changes metadata without replacing a payload.
        } else if (rel.startsWith('baseline/') && options?.replaceBaseline === true) {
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

const TABLE_ORDER = [
  'dwd_btc_daily',
  'dwd_btc_snapshot_daily',
  'dwd_btc_major_events',
  'dws_btc_indicators_daily',
  'dws_btc_market_features_daily',
  'ads_btc_market_analysis_daily',
  'ads_btc_metric_status_daily',
  'ads_btc_dca_analysis_daily',
]

export function mergedCatalogBody(outRoot: string, card: Record<string, unknown>): string {
  const target = join(outRoot, 'catalog.json')
  const previous: Record<string, unknown>[] = []
  if (existsSync(target)) {
    const parsed: unknown = JSON.parse(readFileSync(target, 'utf8'))
    if (isRecord(parsed) && Array.isArray(parsed['datasets'])) {
      for (const item of parsed['datasets']) {
        if (isRecord(item) && (item['status'] === 'published' || item['status'] === 'candidate')) previous.push(item)
      }
    }
  }
  const published = [...previous.filter((item) => item['id'] !== card['id']), card]
  published.sort((a, b) => {
    const ai = TABLE_ORDER.indexOf(String(a['id']))
    const bi = TABLE_ORDER.indexOf(String(b['id']))
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi)
  })
  const versions = new Set(published.map((item) => item['version']))
  const planned = PLANNED_DATASETS.filter((item) => !versions.has(item.version)).map((item) => ({
    id: item.version,
    status: 'planned',
    version: item.version,
    nameZh: item.nameZh,
    summaryZh: item.summaryZh,
  }))
  return pretty({ version: 'V0.2.3', datasets: [...published, ...planned] })
}

function cardOf(manifest: ReleaseManifest, info: ReleaseCard): Record<string, unknown> {
  const latestDelta = manifest.deltas[manifest.deltas.length - 1] ?? null
  const latestDownload = latestDelta ? deltaDownload(latestDelta) : null
  return {
    id: info.id,
    status: (info.id.startsWith('ads_') || info.id === 'dwd_btc_major_events') && manifest.baseline.publishedAt === null ? 'candidate' : 'published',
    version: info.version,
    nameZh: info.nameZh,
    nameEn: info.nameEn,
    table: info.id,
    summaryZh: info.summaryZh,
    grainZh: info.grainZh,
    coverage: info.coverage,
    primaryKey: manifest.primaryKey,
    baselinePublishedAt: manifest.baseline.publishedAt,
    rows: manifest.latest.rowCount,
    columns: manifest.latest.columnCount,
    businessFields: manifest.latest.businessFieldCount,
    publishedAt: manifest.latest.publishedAt,
    generatedAt: manifest.latest.generatedAt,
    frequencyZh: info.frequencyZh,
    bytes: {
      csv: manifest.latest.files.csv.bytes,
      parquet: manifest.latest.files.parquet.bytes,
      latestDelta: latestDownload?.bytes ?? null,
    },
    license: info.license,
    backfill: manifest.baseline.isBackfilled,
    withheld: [...info.withheld],
    downloads: {
      csv: `btc/${info.id}/full.csv`,
      parquet: `btc/${info.id}/full.parquet`,
      dictionary: `btc/${info.id}/dictionary.md`,
      quality: `btc/${info.id}/quality.json`,
      license: `btc/${info.id}/LICENSE.md`,
      schema: `btc/${info.id}/schema.json`,
      manifest: `btc/${info.id}/manifest.json`,
      lineage: `btc/${info.id}/lineage.json`,
      latestDelta: latestDownload ? `btc/${info.id}/${latestDownload.path}` : null,
      deltas: manifest.deltas.map((delta) => ({
        releaseDate: delta.releaseDate,
        revision: delta.revision,
        batchId: delta.batchId,
        path: `btc/${info.id}/${deltaDownload(delta).path}`,
      })),
    },
  }
}

function writeCatalog(outRoot: string, body: string): void {
  const target = join(outRoot, 'catalog.json')
  mkdirSync(outRoot, { recursive: true })
  const tmp = `${target}.${process.pid}.tmp`
  writeFileSync(tmp, body)
  renameSync(tmp, target)
}

export function publishRelease(input: {
  outRoot: string
  dataset: string
  primaryKey: readonly string[]
  columns: readonly string[]
  storage: Readonly<Record<string, 'double' | 'string'>>
  rows: readonly TableRow[]
  deleted: readonly TableRow[]
  columnCount: number
  businessFieldCount: number
  schemaText: string
  dictionaryText: string
  qualityText: string
  licenseText: string
  sampleText: string
  card: ReleaseCard
  releaseDate: string
  generatedAt: string
  publishedAt: string | null
  confirmPublication?: boolean
  establishBaseline?: boolean
  inputBatchId?: string | null
  parquetCodec?: 'SNAPPY'
  upstreamStale?: boolean
  pointInTimeZh?: string
  lineageNotes?: readonly string[]
  noteZh: string
  noteEn: string
}): { status: ReleaseStatus; manifest: ReleaseManifest } {
  const datasetDir = join(input.outRoot, 'btc', input.dataset)
  recoverDatasetDir(datasetDir)
  const manifestPath = join(datasetDir, 'manifest.json')
  const previous = readManifest(manifestPath)
  if (
    input.establishBaseline &&
    previous &&
    ((previous.baseline.publishedAt != null && previous.baseline.publishedAt !== '') || previous.deltas.length > 0)
  ) {
    throw new Error('已发布或已有增量的基线不能重做。之后只追加增量。')
  }
  const replaceBaseline = input.establishBaseline === true && previous != null
  const csvText = toCsv(input.columns, input.rows)
  const csvHash = sha256(csvText)
  if (
    previous &&
    !replaceBaseline &&
    previous.latest.files.csv.sha256 === csvHash &&
    previous.latest.files.schema.sha256 === sha256(input.schemaText) &&
    previous.latest.files.dictionary.sha256 === sha256(input.dictionaryText) &&
    previous.latest.files.license.sha256 === sha256(input.licenseText) &&
    existsSync(join(datasetDir, 'quality.json')) &&
    readFileSync(join(datasetDir, 'quality.json'), 'utf8') === input.qualityText
  ) {
    const stamp = input.confirmPublication === true && input.publishedAt !== null && previous.baseline.publishedAt === null
    const inputBatch = rootInputBatch(previous, input.inputBatchId, false)
    const batchChanged = (previous.inputBatch?.id ?? null) !== (inputBatch?.id ?? null)
    const manifest: ReleaseManifest = {
      ...previous,
      baseline: stamp ? { ...previous.baseline, publishedAt: input.publishedAt } : previous.baseline,
      latest: stamp
        ? { ...previous.latest, publishedAt: previous.latest.publishedAt ?? input.publishedAt }
        : previous.latest,
      inputBatch,
    }
    if (stamp || batchChanged) {
      const tmp = `${manifestPath}.${process.pid}.tmp`
      writeFileSync(tmp, pretty(manifest))
      renameSync(tmp, manifestPath)
      patchLineage(datasetDir, { publishedAt: manifest.latest.publishedAt, inputBatch: manifest.inputBatch?.id ?? null })
    }
    writeCatalog(input.outRoot, mergedCatalogBody(input.outRoot, cardOf(manifest, input.card)))
    return { status: stamp ? 'published' : batchChanged ? 'revised' : 'unchanged', manifest }
  }

  let previousRows: TableRow[] = []
  let previousColumns: string[] = []
  if (previous && !replaceBaseline) {
    ensureGeneratedFull(datasetDir)
    const csvPath = join(datasetDir, previous.latest.files.csv.path)
    const previousCsv = readFileSync(csvPath, 'utf8')
    if (sha256(previousCsv) !== previous.latest.files.csv.sha256) {
      throw new Error('全量 CSV 与清单哈希不一致，拒绝在失真的基线上继续')
    }
    const baselinePath = join(datasetDir, previous.baseline.files.csv.path)
    if (!existsSync(baselinePath) || sha256(readFileSync(baselinePath, 'utf8')) !== previous.baseline.sha256.csv) {
      throw new Error('基线 CSV 与清单不一致，拒绝继续')
    }
    const parsed = parseCsv(previousCsv, previous.primaryKey)
    previousRows = parsed.rows
    previousColumns = parsed.columns
  }

  const parquet = toParquet(input.columns, input.rows, input.storage, input.parquetCodec)
  const parquetHash = sha256(parquet)
  const files = new Map<string, Buffer>()
  const put = (path: string, body: string | Buffer) => {
    files.set(path, typeof body === 'string' ? Buffer.from(body) : body)
  }
  put('full.csv', csvText)
  put('full.parquet', parquet)
  put('schema.json', input.schemaText)
  put('dictionary.md', input.dictionaryText)
  put('quality.json', input.qualityText)
  put('LICENSE.md', input.licenseText)
  put('sample.json', input.sampleText)
  if (!previous || replaceBaseline) {
    put('baseline/full.csv', csvText)
    put('baseline/full.parquet', parquet)
  }

  const prevByKey = new Map(previousRows.map((row) => [rowKey(row), row]))
  const columnsChanged = previousColumns.join(',') !== input.columns.join(',')
  const touched = previous
    ? input.rows.filter((row) => {
        const prev = prevByKey.get(rowKey(row))
        if (!prev || columnsChanged || prev.dt !== row.dt) return true
        return input.columns.some((name) => (prev.cells[name] ?? null) !== (row.cells[name] ?? null))
      })
    : []
  const deltas = replaceBaseline ? [] : [...(previous?.deltas ?? [])]
  const deltaRows: DeltaRow[] = [
    ...input.deleted.map((row) => ({ op: 'delete' as const, key: rowKey(row), dt: row.dt, cells: row.cells })),
    ...touched.map((row) => ({ op: 'upsert' as const, key: rowKey(row), dt: row.dt, cells: row.cells })),
  ]
  const publishedAt = effectivePublishedAt(
    input.publishedAt,
    previous?.baseline.publishedAt != null && previous.baseline.publishedAt !== '',
    input.confirmPublication === true,
  )
  if (previous && !replaceBaseline && deltaRows.length > 0) {
    const revision = deltas.filter((delta) => delta.releaseDate === input.releaseDate).reduce((max, delta) => Math.max(max, delta.revision), 0) + 1
    const batchId = `${input.releaseDate}.r${revision}`
    if (batchId === 'baseline' || deltas.some((delta) => delta.batchId === batchId)) {
      throw new Error(`发布批次 ${batchId} 已经存在`)
    }
    const paths = deltaLocation(input.releaseDate, revision)
    const deltaParquet = toDeltaParquet(input.columns, deltaRows, input.storage, input.parquetCodec)
    const payload = zip([
      { name: 'rows.csv', data: Buffer.from(toDeltaCsv(input.columns, deltaRows, input.primaryKey)) },
      {
        name: 'revisions.json',
        data: Buffer.from(pretty(deltaRows.map((row) => ({ op: row.op, dt: row.dt, key: row.key ?? row.dt })))),
      },
    ])
    const cutoff = dataCutoffOf(deltaRows)
    const updates = touched.filter((row) => prevByKey.has(rowKey(row))).length
    const changes = { start: cutoff.start, end: cutoff.end, inserts: touched.length - updates, updates }
    put(paths.zipPath, payload)
    put(paths.manifestPath, pretty({
      dataset: input.dataset,
      protocol: PROTOCOL,
      batchId,
      releaseDate: input.releaseDate,
      generatedAt: input.generatedAt,
      publishedAt,
      revision,
      isBackfilled: false,
      op: 'upsert-full-row',
      primaryKey: input.primaryKey,
      inputBatchId: input.inputBatchId ?? null,
      changes,
      upserts: touched.length,
      deletes: input.deleted.length,
      sha256: sha256(payload),
      parquetSha256: sha256(deltaParquet),
      parquetBytes: deltaParquet.length,
    }))
    put(paths.parquetPath, deltaParquet)
    deltas.push({
      batchId,
      releaseDate: input.releaseDate,
      generatedAt: input.generatedAt,
      publishedAt,
      revision,
      isBackfilled: false,
      path: paths.zipPath,
      manifestPath: paths.manifestPath,
      sha256: sha256(payload),
      bytes: payload.length,
      inputBatchId: input.inputBatchId ?? null,
      changes,
      upserts: touched.length,
      deletes: input.deleted.length,
      parquet: { path: paths.parquetPath, sha256: sha256(deltaParquet), bytes: deltaParquet.length },
    })
  }

  const baseline = previous && !replaceBaseline
    ? { ...previous.baseline, publishedAt: previous.baseline.publishedAt ?? publishedAt }
    : {
        batchId: 'baseline' as const,
        releaseDate: input.releaseDate,
        generatedAt: input.generatedAt,
        publishedAt,
        revision: 1 as const,
        isBackfilled: true as const,
        rowCount: input.rows.length,
        columnCount: input.columnCount,
        businessFieldCount: input.businessFieldCount,
        files: {
          csv: fileOf('baseline/full.csv', csvText),
          parquet: fileOf('baseline/full.parquet', parquet),
        },
        sha256: { csv: csvHash, parquet: parquetHash },
        noteZh: input.noteZh,
        noteEn: input.noteEn,
      }
  const changed = deltaRows.length > 0
  const manifest: ReleaseManifest = {
    protocol: PROTOCOL,
    dataset: input.dataset,
    primaryKey: input.primaryKey,
    merge: 'upsert-full-row',
    baseline,
    latest: {
      batchId: deltas.length === 0 ? baseline.batchId : (deltas[deltas.length - 1]?.batchId ?? baseline.batchId),
      releaseDate: previous && !changed ? previous.latest.releaseDate : input.releaseDate,
      generatedAt: previous && !changed ? previous.latest.generatedAt : input.generatedAt,
      publishedAt: previous && !changed ? (previous.latest.publishedAt ?? publishedAt) : publishedAt,
      ...(!changed && previous?.latest.publicationEvidence ? { publicationEvidence: previous.latest.publicationEvidence } : {}),
      revision: deltas.length === 0 ? 1 : (deltas[deltas.length - 1]?.revision ?? 1),
      isBackfilled: deltas.length === 0,
      rowCount: input.rows.length,
      columnCount: input.columnCount,
      businessFieldCount: input.businessFieldCount,
      files: {
        csv: fileOf('full.csv', csvText),
        parquet: fileOf('full.parquet', parquet),
        schema: fileOf('schema.json', input.schemaText),
        dictionary: fileOf('dictionary.md', input.dictionaryText),
        quality: fileOf('quality.json', input.qualityText),
        license: fileOf('LICENSE.md', input.licenseText),
      },
    },
    deltas,
    storage: STORAGE_LAYOUT,
    ...(input.parquetCodec ? { parquetCodec: input.parquetCodec } : {}),
    latestInputBatchId: changed || !previous ? input.inputBatchId ?? null : previous.latestInputBatchId ?? null,
    inputBatch: rootInputBatch(previous, input.inputBatchId, replaceBaseline),
    dataCutoff: dataCutoffOf(input.rows),
  }
  put('lineage.json', lineageText({
    dataset: input.dataset,
    generatedAt: manifest.latest.generatedAt,
    publishedAt: manifest.latest.publishedAt,
    ...(manifest.baseline.publishedAt ? { baselinePublishedAt: manifest.baseline.publishedAt } : {}),
    ...(manifest.latest.publicationEvidence ? { publicationEvidence: manifest.latest.publicationEvidence } : {}),
    isBackfill: manifest.latest.isBackfilled,
    inputBatchId: manifest.inputBatch?.id ?? null,
    dataCutoff: manifest.dataCutoff ?? dataCutoffOf(input.rows),
    upstreamStale: input.upstreamStale === true,
    pointInTimeZh: input.pointInTimeZh ?? '历史行是回填或事后计算。没有保存过的 observed_at 与 available_at 保持为空。',
    notesZh: input.lineageNotes ?? [],
  }))
  put('manifest.json', pretty(manifest))
  replaceDatasetDir(datasetDir, files, {
    path: join(input.outRoot, 'catalog.json'),
    body: mergedCatalogBody(input.outRoot, cardOf(manifest, input.card)),
  }, { replaceBaseline })
  return { status: previous ? 'revised' : 'created', manifest }
}
