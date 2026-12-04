import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { computeAllFeatures, FEATURE_SPECS, RAINBOW_FIT_UNTIL, REALIZED_PRICE_STATUS_RULE, registry, type SeriesPoint } from '@slowmoonship/metrics'

import { rowKey, type Cell, type TableRow } from './encode.js'
import { loadCurrentRows } from './materialize.js'
import { publishRelease, readManifest } from './publish.js'
import { loadSeries, utcDate, type LoadedSeries } from './read.js'
import { dictionaryText, licenseText, qualityText, sampleText, schemaText, storageOf, type ExcludedDoc, type FieldDoc } from './table-docs.js'

export const DAY = 86_400
export const CC = { name: 'CC BY-NC 4.0', url: 'https://creativecommons.org/licenses/by-nc/4.0/' }
const BLOCK_FACTS = new Set(['blockstream.BlockWeight', 'blockstream.BlockTxCount', 'blockstream.Difficulty'])

export type AdsInput = Readonly<{
  dataDir: string
  outRoot: string
  releaseDate: string
  generatedAt: string
  inputBatchId: string
  production?: { id: string; startedAt: string } | undefined
}>

export function iso(ts: number): string {
  return new Date(ts * 1000).toISOString()
}

export function token(value: number | string | null | undefined): Cell {
  return value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value)) ? null : String(value)
}

export function metricParents(id: string): readonly string[] {
  return registry.has(id) ? registry.get(id).deriveFrom ?? [] : []
}

export function loadAdsMetrics(dataDir: string) {
  const all = new Map<string, LoadedSeries>()
  for (const metric of registry.byAsset('btc')) {
    const file = join(dataDir, `${metric.id}.json`)
    if (existsSync(file)) all.set(metric.id, loadSeries(file, metric.id))
  }
  const allowed = (id: string): boolean => {
    const series = all.get(id)
    if (!series || series.sources.length === 0) return false
    const parents = metricParents(id)
    if (!parents.every(allowed)) return false
    const parentSources = parents.flatMap((parent) => all.get(parent)?.sources ?? [])
    return series.sources.every((source) => {
      if (source.provider === 'Coin Metrics' && source.auth === 'none') {
        if (source.license?.url === CC.url) return true
        // Derived publications sometimes carry attribution without a license field.
        return source.license === undefined && parentSources.some((parent) =>
          parent.provider === source.provider && parent.metric === source.metric)
      }
      return source.provider === 'Blockstream' && BLOCK_FACTS.has(source.metric ?? '')
    })
  }
  const open = new Map([...all].filter(([id]) => allowed(id)))
  const price = open.get('price')
  if (!price) throw new Error('价格缺失或没有可确认的开放许可')
  return { open, price }
}

function prefix(points: readonly SeriesPoint[], cutoff: number): SeriesPoint[] {
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if ((points[mid]?.ts ?? Infinity) < cutoff) lo = mid + 1
    else hi = mid
  }
  return points.slice(0, lo)
}

export function timeline(open: ReadonlyMap<string, LoadedSeries>) {
  const metrics = [...open].map(([id, loaded]) => ({ id, loaded, points: [...loaded.byDay.values()].sort((a, b) => a.ts - b.ts) }))
  return (dt: string, production: boolean) => {
    const midnight = Date.parse(dt) / 1000
    const series: Record<string, readonly SeriesPoint[]> = {}
    const stale: Record<string, boolean> = {}
    let referenceTs = midnight
    for (const { id, loaded, points } of metrics) {
      if (id === 'rainbow-zone' && dt <= RAINBOW_FIT_UNTIL) continue
      const past = prefix(points, midnight + DAY)
      series[id] = past
      if (production && loaded.stale) stale[id] = true
      const last = past.at(-1)
      if (last?.value !== null && last !== undefined) referenceTs = Math.max(referenceTs, last.ts)
    }
    return { series, stale, referenceTs }
  }
}

export function adsFeatures(day: ReturnType<ReturnType<typeof timeline>>) {
  const series = Object.fromEntries(FEATURE_SPECS.map((spec) => [spec.metricId, day.series[spec.metricId]]))
  return computeAllFeatures({ ...day, series })
}

export function isFreshRun(input: AdsInput, series: LoadedSeries): boolean {
  return input.production !== undefined && !series.stale && series.ingestedAt !== null
    && Date.parse(series.ingestedAt) >= Date.parse(input.production.startedAt)
    && Date.parse(series.ingestedAt) <= Date.parse(input.generatedAt)
}

type AdsField = readonly [name: string, zh: string, en: string, unit?: string]
export type AdsDefinition = Readonly<{
  id: string
  version: string
  nameZh: string
  nameEn: string
  idField: string
  grainZh: string
  intro: readonly string[]
  method: string
  fields: readonly AdsField[]
}>

export const IDENTITY_FIELDS: readonly AdsField[] = [
  ['calculation_mode', 'retrospective 回填，observed 实际生产存档。', 'Retrospective reconstruction or archived production observation.'],
  ['reference_at', 'UTC 计算参考时刻。', 'UTC analysis reference time.'],
  ['calculated_at', '这一修订首次计算的 UTC 时间。', 'UTC calculation time of this revision.'],
  ['available_at', '生产运行完成计算时的 UTC 时间。历史可得时刻未知，留空。', 'Time the production result became available. Null when historical availability is unknown.'],
  ['published_at', '行文件不可变。公开时间查对应 Manifest；行内留空。', 'See the batch manifest for public release time. Immutable rows leave this field null.'],
  ['input_batch', '输入文件内容批次的 SHA-256。', 'Input file batch SHA-256.'],
  ['production_run_id', 'GitHub Actions 生产运行 ID。', 'GitHub Actions production run ID.'],
  ['revision', '相同身份的修订次数，从 1 开始。', 'Revision of this identity, starting at 1.', 'count'],
]

export function adsRow(input: AdsInput, dt: string, idField: string, id: string, referenceTs: number, observed: boolean, data: TableRow['cells']): TableRow {
  const calculatedAt = observed ? new Date().toISOString() : input.generatedAt
  return { dt, key: `${dt}|${id}`, cells: {
    [idField]: id,
    calculation_mode: observed ? 'observed' : 'retrospective',
    reference_at: iso(referenceTs),
    calculated_at: calculatedAt,
    available_at: observed ? calculatedAt : null,
    published_at: null,
    input_batch: input.inputBatchId,
    production_run_id: observed ? input.production?.id ?? null : null,
    revision: '1',
    ...data,
  } }
}

const REVISION_METADATA = new Set(['calculated_at', 'input_batch', 'revision'])
export function mergeAdsRows(previous: readonly TableRow[], incoming: readonly TableRow[], idField: string): TableRow[] {
  const byKey = new Map(previous.map((row) => [rowKey(row), row]))
  const observedIds = new Set(previous.filter((row) => row.cells['calculation_mode'] === 'observed').map((row) => row.cells[idField]))
  for (const row of incoming) {
    if (row.cells['calculation_mode'] === 'observed' && observedIds.has(row.cells[idField])) continue
    const key = rowKey(row)
    const old = byKey.get(key)
    if (!old) {
      byKey.set(key, row)
      continue
    }
    // A successful retry may see new source revisions. Keep the first stored observation.
    if (old.cells['calculation_mode'] === 'observed') continue
    // The retrospective key is stable. Keep the old lineage when the cost rule
    // migration yields identical evidence; changed readings get a real revision.
    const migratingCostRule = old.cells['status_rule_id'] === 'realized-price-v1'
      && row.cells['status_rule_id'] === REALIZED_PRICE_STATUS_RULE.id
    if (Object.entries(row.cells).every(([name, value]) => REVISION_METADATA.has(name)
      || (migratingCostRule && (name === 'status_rule_id' || name === 'status_rule_version'))
      || value === (old.cells[name] ?? null))) continue
    byKey.set(key, { ...row, cells: { ...row.cells, revision: String(Number(old.cells['revision'] ?? 1) + 1) } })
  }
  return [...byKey.values()].sort((a, b) => rowKey(a) < rowKey(b) ? -1 : rowKey(a) > rowKey(b) ? 1 : 0)
}

export function publishAds(input: AdsInput, def: AdsDefinition, incoming: readonly TableRow[],
  sources: FieldDoc['sources'], excluded: readonly ExcludedDoc[], stale: boolean) {
  const primaryKey = ['dt', def.idField]
  const fields: FieldDoc[] = [...def.fields, ...IDENTITY_FIELDS].map(([name, zh, en, unit]) => ({
    name, descriptionZh: zh, descriptionEn: en, logicalType: unit ? 'number' : 'text', unit: unit ?? null,
    noteZh: zh, methodologyZh: def.method, window: null, aggregation: null,
    storage: unit ? 'double' : 'string', license: CC, sources,
  }))
  const columns = fields.map(({ name }) => name)
  const dir = join(input.outRoot, 'btc', def.id)
  const previous = loadCurrentRows(dir, primaryKey)
  const manifest = input.production ? readManifest(join(dir, 'manifest.json')) : null
  // Only replace an unpublished, retrospective-only candidate. A deployed
  // baseline can be awaiting confirmation and already contain observations.
  const establishBaseline = manifest?.baseline.publishedAt === null && manifest.deltas.length === 0
    && previous.every((row) => row.cells['calculation_mode'] === 'retrospective')
  if (establishBaseline || (input.production && !manifest)) {
    if (!incoming.some((row) => row.cells['calculation_mode'] === 'observed')) {
      throw new Error(`${def.id} 首次生产基线缺少本轮真实观测`)
    }
  }
  const incomingKeys = establishBaseline ? new Set(incoming.map(rowKey)) : undefined
  if (incomingKeys && previous.some((row) => !incomingKeys.has(rowKey(row)))) {
    throw new Error(`${def.id} 首次生产输入缺少候选基线中的历史主键`)
  }
  const rows = mergeAdsRows(establishBaseline ? [] : previous, incoming, def.idField)
  if (!rows.length) throw new Error(`${def.id} 没有有效日期`)
  const quality = qualityText({ dataset: def.id, fields, rows, stale, sourceTime: null, ingestedAt: null,
    notes: excluded.map((item) => ({ field: item.name, kind: 'coverage', noteZh: item.zh })),
    omitStructural: ['published_at', 'available_at', 'production_run_id'],
  })
  const result = publishRelease({
    outRoot: input.outRoot, dataset: def.id, primaryKey, columns, rows, deleted: [], establishBaseline,
    storage: storageOf(fields), parquetCodec: 'SNAPPY',
    columnCount: columns.length + 1, businessFieldCount: columns.length,
    schemaText: schemaText(def.id, fields, excluded, primaryKey),
    qualityText: quality, sampleText: sampleText(def.id, rows, fields),
    dictionaryText: dictionaryText({ title: `${def.nameZh} · ${def.nameEn}`, grainZh: def.grainZh, primaryKey: primaryKey.join(' + '),
      intro: def.intro, fields, excluded }),
    licenseText: licenseText({ title: def.nameZh, paragraphs: [
      'Coin Metrics Community 数据及其衍生内容按 CC BY-NC 4.0 使用，须署名 Coin Metrics。代码许可另计。',
      'Coin Metrics Community and downstream outputs are for non-commercial use with attribution (CC BY-NC 4.0).',
      'https://creativecommons.org/licenses/by-nc/4.0/',
    ] }),
    card: { id: def.id, version: def.version, nameZh: def.nameZh, nameEn: def.nameEn, summaryZh: def.intro[0] ?? def.method,
      grainZh: def.grainZh, frequencyZh: '每日，使用同一轮采集快照。', coverage: { start: rows[0]?.dt ?? null, end: rows.at(-1)?.dt ?? null },
      withheld: excluded.map((item) => item.name), license: { ...CC, summaryZh: '非商业使用，必须署名 Coin Metrics。' } },
    releaseDate: input.releaseDate, generatedAt: input.generatedAt, publishedAt: null, inputBatchId: input.inputBatchId,
    upstreamStale: stale, pointInTimeZh: '历史回填按日截断，仍会看到事后修订。observed 来自实际生产采集。', lineageNotes: [def.method],
    noteZh: '回填使用目前可得的历史。生产快照按实际运行追加。', noteEn: 'History is reconstructed from current inputs. Production observations are appended per real run.',
  })
  return { rows: result.manifest.latest.rowCount, columns }
}

export function metricSources(open: ReadonlyMap<string, LoadedSeries>, ids: readonly string[]): FieldDoc['sources'] {
  const sourceList = ids.flatMap((id) => open.get(id)?.sources ?? [])
  return [...new Map(sourceList.map(({ provider, metric }) => [`${provider}|${metric ?? ''}`, { provider, ...(metric === undefined ? {} : { metric }) }])).values()]
}

export function lastDay(series: LoadedSeries): string {
  const last = [...series.byDay.values()].reduce((max, point) => point.value === null ? max : Math.max(max, point.ts), 0)
  if (last === 0) throw new Error(`${series.id} 没有有效点`)
  return utcDate(last)
}
