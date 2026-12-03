/**
 * 开放数据清单。
 *
 * 页面只读 `datasets/` 里已经生成的 JSON，不 import opendata，也不在构建期重算全表。
 * 下载文件由构建脚本复制到站点 public，这里不复制第二份历史。
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { EVENT_TABLE, type EventIndex } from '../lib/events.js'
import { BASE_PATH } from '../lib/base-path.js'

export type DatasetDownload = Readonly<{
  href: string
  label: string
}>

export type PublishedDataset = Readonly<{
  status: 'published' | 'candidate'
  id: string
  version: string
  nameZh: string
  nameEn: string
  table: string
  primaryKey?: readonly string[] | undefined
  summaryZh: string
  grainZh: string
  coverage: Readonly<{ start: string | null; end: string | null }>
  rows: number
  columns: number
  businessFields: number
  publishedAt: string | null
  generatedAt: string
  frequencyZh: string
  bytes: Readonly<{ csv: number; parquet: number; latestDelta: number | null }>
  license: Readonly<{ name: string; url: string; summaryZh: string }>
  backfill: boolean
  withheld: readonly string[]
  downloads: readonly DatasetDownload[]
  deltas: readonly DatasetDownload[]
}>

export type PlannedDataset = Readonly<{
  status: 'planned'
  id: string
  version: string
  nameZh: string
  summaryZh: string
}>

export type DatasetCard = PublishedDataset | PlannedDataset

export type DatasetField = Readonly<{
  name: string
  logicalType: string
  unit: string | null
  aggregation: string | null
  window: string | null
  descriptionZh: string
  noteZh: string
  methodologyZh: string
  licenseName: string
  licenseUrl: string
  sourceZh: string
}>

export type DatasetFieldQuality = Readonly<{
  observations: number
  nulls: number
  zeros: number
  coverageDays: number
  internalMissing: number
  lagDays: number
  firstDt: string | null
  lastDt: string | null
  sourceTime: string | null
  ingestedAt: string | null
  stale: boolean
  notes: readonly string[]
}>

export type DatasetDetail = Readonly<{
  card: PublishedDataset
  fields: readonly DatasetField[]
  quality: ReadonlyMap<string, DatasetFieldQuality>
  excluded: readonly string[]
  sample: readonly { dt: string; values: Readonly<Record<string, string | null>> }[]
}>

type DownloadPaths = Readonly<{
  csv: string
  parquet: string
  dictionary: string
  quality: string
  license: string
  schema: string
  manifest: string
  latestDelta: string | null
  lineage: string | null
  deltas: readonly { releaseDate: string; revision: number; path: string }[]
}>

function repoRoot(): string {
  let dir = process.cwd()
  for (let i = 0; i < 10; i += 1) {
    const pkg = join(dir, 'package.json')
    if (existsSync(pkg)) {
      try {
        const parsed: unknown = JSON.parse(readFileSync(pkg, 'utf8'))
        if (typeof parsed === 'object' && parsed !== null && 'workspaces' in parsed) return dir
      } catch {
        // 继续向上找仓库根
      }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  throw new Error('找不到仓库根，无法读取开放数据清单')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function requiredString(row: Record<string, unknown>, key: string): string {
  const value = row[key]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`开放数据清单的 ${key} 无效`)
  return value
}

function requiredNumber(row: Record<string, unknown>, key: string): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`开放数据清单的 ${key} 无效`)
  return value
}

function optionalString(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string') throw new Error('开放数据清单里有无法读取的字符串')
  return value
}

const LABELS: readonly { key: keyof Omit<DownloadPaths, 'deltas' | 'latestDelta' | 'lineage'>; label: string }[] = [
  { key: 'csv', label: '全量 CSV' },
  { key: 'parquet', label: '全量 Parquet' },
  { key: 'dictionary', label: '数据字典' },
  { key: 'quality', label: '数据质量报告' },
  { key: 'license', label: '数据许可' },
  { key: 'schema', label: 'Schema' },
  { key: 'manifest', label: 'Manifest' },
]

function hrefFor(path: string): string {
  return `${BASE_PATH}/datasets/${path}`
}

/** 规划中的表没有下载地址。已发布的表只返回清单里真实存在的路径。 */
export function linksFor(card: DatasetCard): readonly DatasetDownload[] {
  if (card.status === 'planned') return []
  return card.downloads
}

function publishedCard(row: Record<string, unknown>): PublishedDataset {
  const downloads = row['downloads']
  const bytes = row['bytes']
  const coverage = row['coverage']
  const license = row['license']
  if (!isRecord(downloads) || !isRecord(bytes) || !isRecord(coverage) || !isRecord(license)) {
    throw new Error('开放数据清单缺少下载或覆盖信息')
  }
  const paths: DownloadPaths = {
    csv: requiredString(downloads, 'csv'),
    parquet: requiredString(downloads, 'parquet'),
    dictionary: requiredString(downloads, 'dictionary'),
    quality: requiredString(downloads, 'quality'),
    license: requiredString(downloads, 'license'),
    schema: requiredString(downloads, 'schema'),
    manifest: requiredString(downloads, 'manifest'),
    latestDelta: downloads['latestDelta'] === null ? null : requiredString(downloads, 'latestDelta'),
    lineage: typeof downloads['lineage'] === 'string' ? downloads['lineage'] : null,
    deltas: Array.isArray(downloads['deltas'])
      ? downloads['deltas'].map((item) => {
          if (!isRecord(item)) throw new Error('增量清单无效')
          return {
            releaseDate: requiredString(item, 'releaseDate'),
            revision: requiredNumber(item, 'revision'),
            path: requiredString(item, 'path'),
          }
        })
      : [],
  }
  const fileLinks: DatasetDownload[] = LABELS.map((item) => ({ label: item.label, href: hrefFor(paths[item.key]) }))
  if (paths.latestDelta) fileLinks.splice(2, 0, { label: '最新每日增量', href: hrefFor(paths.latestDelta) })
  if (paths.lineage) fileLinks.push({ label: '血缘与截止', href: hrefFor(paths.lineage) })
  const deltaLinks = paths.deltas
    .filter((delta) => delta.path !== paths.latestDelta)
    .map((delta) => ({
      label: delta.revision === 1 ? delta.releaseDate : `${delta.releaseDate} 修订 ${delta.revision}`,
      href: hrefFor(delta.path),
    }))
  return {
    status: row['status'] === 'candidate' ? 'candidate' : 'published',
    id: requiredString(row, 'id'),
    version: requiredString(row, 'version'),
    nameZh: requiredString(row, 'nameZh'),
    nameEn: requiredString(row, 'nameEn'),
    table: requiredString(row, 'table'),
    primaryKey: Array.isArray(row['primaryKey']) ? row['primaryKey'].filter((key): key is string => typeof key === 'string') : undefined,
    summaryZh: requiredString(row, 'summaryZh'),
    grainZh: requiredString(row, 'grainZh'),
    coverage: { start: optionalString(coverage['start']), end: optionalString(coverage['end']) },
    rows: requiredNumber(row, 'rows'),
    columns: requiredNumber(row, 'columns'),
    businessFields: requiredNumber(row, 'businessFields'),
    publishedAt: row['publishedAt'] === null ? null : requiredString(row, 'publishedAt'),
    generatedAt: requiredString(row, 'generatedAt'),
    frequencyZh: requiredString(row, 'frequencyZh'),
    bytes: {
      csv: requiredNumber(bytes, 'csv'),
      parquet: requiredNumber(bytes, 'parquet'),
      latestDelta: bytes['latestDelta'] === null ? null : requiredNumber(bytes, 'latestDelta'),
    },
    license: {
      name: requiredString(license, 'name'),
      url: requiredString(license, 'url'),
      summaryZh: requiredString(license, 'summaryZh'),
    },
    backfill: row['backfill'] === true,
    withheld: Array.isArray(row['withheld']) ? row['withheld'].filter((item): item is string => typeof item === 'string') : [],
    downloads: fileLinks,
    deltas: deltaLinks,
  }
}

function plannedCard(row: Record<string, unknown>): PlannedDataset {
  return {
    status: 'planned',
    id: requiredString(row, 'id'),
    version: requiredString(row, 'version'),
    nameZh: requiredString(row, 'nameZh'),
    summaryZh: requiredString(row, 'summaryZh'),
  }
}

export function loadDatasetCatalog(): DatasetCard[] | null {
  const file = join(repoRoot(), 'datasets/catalog.json')
  if (!existsSync(file)) return null
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(parsed) || !Array.isArray(parsed['datasets'])) throw new Error('datasets/catalog.json 无法读取')
  return parsed['datasets'].map((item) => {
    if (!isRecord(item)) throw new Error('数据集条目无效')
    if (item['status'] === 'published' || item['status'] === 'candidate') return publishedCard(item)
    if (item['status'] === 'planned') return plannedCard(item)
    throw new Error('数据集状态无效')
  })
}

export function datasetSitemapPaths(): string[] {
  const catalog = loadDatasetCatalog()
  if (!catalog) return []
  return [
    `${BASE_PATH}/datasets/`,
    `${BASE_PATH}/datasets/governance/`,
    `${BASE_PATH}/datasets/research/`,
    ...catalog.filter((item) => item.status === 'published').map((item) => `${BASE_PATH}/datasets/${item.id}/`),
  ]
}

function datasetDirectory(card: PublishedDataset): string {
  const schema = card.downloads.find((item) => item.label === 'Schema')
  if (!schema) throw new Error(`${card.id} 没有 schema`)
  const relative = schema.href.slice(`${BASE_PATH}/datasets/`.length)
  return join(repoRoot(), 'datasets', dirname(relative))
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'))
}

export function loadDatasetDetail(id: string): DatasetDetail | null {
  if (!/^[a-z0-9_]+$/.test(id)) return null
  const catalog = loadDatasetCatalog()
  const card = catalog?.find((item) => item.status !== 'planned' && item.id === id)
  if (!card || card.status === 'planned') return null
  const dir = datasetDirectory(card)
  const schema = readJson(join(dir, 'schema.json'))
  const quality = readJson(join(dir, 'quality.json'))
  const sample = readJson(join(dir, 'sample.json'))
  if (!isRecord(schema) || !Array.isArray(schema['fields']) || !isRecord(quality) || !Array.isArray(quality['fields'])) {
    throw new Error(`${id} 的 schema 或质量报告无法读取`)
  }
  const fields: DatasetField[] = schema['fields'].map((item) => {
    if (!isRecord(item) || !isRecord(item['license'])) throw new Error(`${id} 的字段定义无效`)
    const sources = Array.isArray(item['sources']) ? item['sources'] : []
    const sourceZh = sources
      .map((source) => {
        if (!isRecord(source) || typeof source['provider'] !== 'string') return ''
        const metric = typeof source['metric'] === 'string' ? ` ${source['metric']}` : ''
        return `${source['provider']}${metric}`
      })
      .filter((text) => text.length > 0)
      .join('；')
    return {
      name: requiredString(item, 'name'),
      logicalType: requiredString(item, 'logicalType'),
      unit: typeof item['unit'] === 'string' ? item['unit'] : null,
      aggregation: typeof item['aggregation'] === 'string' ? item['aggregation'] : null,
      window: typeof item['window'] === 'string' ? item['window'] : null,
      descriptionZh: requiredString(item, 'descriptionZh'),
      noteZh: requiredString(item, 'noteZh'),
      methodologyZh: requiredString(item, 'methodologyZh'),
      licenseName: requiredString(item['license'], 'name'),
      licenseUrl: requiredString(item['license'], 'url'),
      sourceZh,
    }
  })
  const notes = new Map<string, string[]>()
  if (Array.isArray(quality['findings'])) {
    for (const item of quality['findings']) {
      if (!isRecord(item) || typeof item['field'] !== 'string' || typeof item['noteZh'] !== 'string') continue
      const list = notes.get(item['field']) ?? []
      list.push(item['noteZh'])
      notes.set(item['field'], list)
    }
  }
  const qualityMap = new Map<string, DatasetFieldQuality>()
  for (const item of quality['fields']) {
    if (!isRecord(item)) continue
    const name = requiredString(item, 'name')
    qualityMap.set(name, {
      observations: requiredNumber(item, 'observations'),
      nulls: requiredNumber(item, 'nulls'),
      zeros: requiredNumber(item, 'zeros'),
      coverageDays: typeof item['coverageDays'] === 'number' ? item['coverageDays'] : 0,
      internalMissing: typeof item['internalMissing'] === 'number' ? item['internalMissing'] : 0,
      lagDays: typeof item['lagDays'] === 'number' ? item['lagDays'] : 0,
      firstDt: optionalString(item['firstDt']),
      lastDt: optionalString(item['lastDt']),
      sourceTime: optionalString(item['sourceTime']),
      ingestedAt: optionalString(item['ingestedAt']),
      stale: item['stale'] === true,
      notes: notes.get(name) ?? [],
    })
  }
  const sampleRows = isRecord(sample) && Array.isArray(sample['rows']) ? sample['rows'] : []
  const parsedSample = sampleRows.map((item) => {
    if (!isRecord(item) || !isRecord(item['values']) || typeof item['dt'] !== 'string') {
      throw new Error(`${id} 的样本无效`)
    }
    const values: Record<string, string | null> = {}
    for (const [key, value] of Object.entries(item['values'])) {
      if (value === null) values[key] = null
      else if (typeof value === 'string') values[key] = value
      else if (typeof value === 'number' && Number.isFinite(value)) values[key] = String(value)
      else throw new Error(`${id} 的样本 ${key} 不是数值`)
    }
    return { dt: item['dt'], values }
  })
  const excluded = Array.isArray(schema['excluded'])
    ? schema['excluded'].flatMap((item) => (isRecord(item) && typeof item['zh'] === 'string' ? [item['zh']] : []))
    : []
  return { card, fields, quality: qualityMap, excluded, sample: parsedSample }
}

export type DatasetGovernance = Readonly<{
  datasets: readonly Readonly<{
    id: string
    nameZh: string
    status: 'candidate' | 'published'
    rows: number
    columns: number
    coverage: { start: string | null; end: string | null }
    generatedAt: string
    lastConfirmedAt: string | null
    latestPublishedAt: string | null
    latestBatch: string
    hasHistoricalChanges: boolean
    completeness: string
    issueCount: number
    stale: boolean
    restrictions: readonly string[]
    modeCounts: Readonly<Record<string, number>>
    pointInTimeZh?: string
    deltas: readonly Readonly<{
      batchId: string
      manifestPath: string
      publishedAt: string | null
      upserts: number
      deletes: number
    }>[]
  }>[]
}>

export function loadDatasetGovernance(): DatasetGovernance | null {
  const path = join(repoRoot(), 'datasets/governance.json')
  if (!existsSync(path)) return null
  const parsed = readJson(path)
  if (!isRecord(parsed) || !Array.isArray(parsed['datasets'])) throw new Error('数据治理清单无法读取')
  return parsed as DatasetGovernance
}

/** The build derives this index from the hash-verified event table. */
export function loadEventIndex(from?: string): EventIndex | null {
  const file = join(repoRoot(), 'datasets', 'btc', EVENT_TABLE, 'events-index.json')
  if (!existsSync(file)) return null
  const result = readJson(file)
  if (!isRecord(result) || typeof result['checkedAt'] !== 'string'
    || !Array.isArray(result['checks']) || !Array.isArray(result['rows'])) throw new Error('事件索引无效')
  const index = result as EventIndex
  return from ? { ...index, rows: index.rows.filter((row) => row.date >= from) } : index
}
