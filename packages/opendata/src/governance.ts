import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { FEATURE_SPECS, LOCAL_FORMULA_VERSIONS, registry } from '@slowmoonship/metrics'

import { DWD_COLUMNS } from './columns.js'
import { parseCsv, rowKey, type TableRow } from './encode.js'
import { pretty, sha256 } from './hash.js'
import type { ReleaseManifest } from './publish.js'

type Source = { provider: string; metric?: string }
type Field = { name: string; logicalType: string; unit: string | null; methodologyZh?: string; sources?: Source[]; license?: unknown }
type Catalog = { datasets: { id: string; status: string; version: string; nameZh: string; grainZh?: string; license?: unknown; withheld?: string[] }[] }
type FieldQuality = { name: string; observations: number; nulls: number; zeros: number; coverageDays: number; internalMissing: number; lagDays: number; firstDt: string | null; lastDt: string | null; stale: boolean }
type Quality = { completeness?: string; findings?: { field: string; kind: string; noteZh: string }[]; fields: FieldQuality[] }
type Lineage = { upstreamStale?: boolean; pointInTimeZh?: string; notesZh?: string[] }

const PARENT_FILE = (id: string) => ({ path: `public/data/${id}.json`, valueField: 'points[].value', timeField: 'points[].ts' })
const SHARED_FEATURE_PARENTS = new Set(FEATURE_SPECS.map((spec) => spec.metricId))
const SNAPSHOT_FIELDS: Record<string, readonly string[]> = {
  observed_at: ['difficulty', 'block-weight', 'block-tx-count'],
  block_timestamp: ['difficulty', 'block-weight', 'block-tx-count'],
  block_height: ['difficulty', 'block-weight', 'block-tx-count'],
  difficulty: ['difficulty'],
  block_weight_wu: ['block-weight'],
  block_weight_timestamp: ['block-weight'],
  block_tx_count: ['block-tx-count'],
  block_tx_timestamp: ['block-tx-count'],
  block_fields_aligned: ['difficulty', 'block-weight', 'block-tx-count'],
}
const INDICATOR_COMPOSITES: Record<string, readonly string[]> = {
  mvrv_zscore: ['market-cap', 'mvrv', 'mvrv-zscore'],
  realized_cap_derived_usd: ['market-cap', 'mvrv'],
  realized_price_usd: ['market-cap', 'mvrv', 'supply', 'btc-realized-price'],
  realized_premium_pct: ['price', 'market-cap', 'mvrv', 'supply', 'btc-realized-premium'],
  exchange_netflow_7d_btc: ['exchange-netflow'],
  exchange_netflow_30d_btc: ['exchange-netflow'],
}
const ANALYSIS_EVIDENCE: Record<string, readonly string[]> = {
  price_change_7d_pct: ['price-change-7d'],
  price_change_30d_pct: ['price'],
  price_change_90d_pct: ['price'],
  price_direction: ['price'],
  onchain_direction: ['active-addresses'],
  active_addresses_change_30d_pct: ['active-addresses'],
  active_addresses_percentile: ['active-addresses'],
  active_addresses_band: ['active-addresses'],
}
const IDENTITY_FIELDS = new Set(['dt', 'analysis_id', 'record_id', 'calculation_mode', 'calculated_at', 'available_at',
  'published_at', 'input_batch', 'production_run_id', 'revision', 'rule_version', 'status_rule_version'])

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function metricLineage(id: string) {
  const definition = registry.has(id) ? registry.get(id) : null
  const derivation = definition?.derivation
  const localVersion = derivation?.kind === 'local' ? LOCAL_FORMULA_VERSIONS[derivation.formula] : null
  return { id, ...PARENT_FILE(id), derivation: derivation ?? null, formulaVersion: localVersion,
    parentMetricIds: definition?.deriveFrom ?? [],
    declaredSources: definition?.sources.map(({ provider, metric, license }) => ({ provider, metric, license })) ?? [],
  }
}

function upstreamSources(ids: readonly string[], fallback: readonly Source[]) {
  const declared = ids.flatMap((id) => metricLineage(id).declaredSources)
    .filter(({ provider }) => provider === 'Coin Metrics' || provider === 'Blockstream')
  return [...new Map([...declared, ...fallback].map((source) => [`${source.provider}|${source.metric ?? ''}`, source])).values()]
}

function fieldParents(dataset: string, field: Field, releasedMetrics: readonly string[]) {
  if (IDENTITY_FIELDS.has(field.name)) return []
  switch (dataset) {
    case 'dwd_btc_daily': {
      const column = DWD_COLUMNS.find((spec) => spec.name === field.name)
      if (!column) return []
      if (column.kind === 'source') return [{ path: `public/data/sources/${column.id}.json`, valueField: 'points[].value' }]
      if (column.id === 'exchange-netflow') return [PARENT_FILE(column.id), ...DWD_COLUMNS.filter((item) => item.kind === 'source')
        .map((parent) => ({ path: `public/data/sources/${parent.id}.json`, valueField: 'points[].value' }))]
      return [PARENT_FILE(column.id)]
    }
    case 'dwd_btc_major_events':
      return [
        { path: 'data/events/curated.json', valueField: 'event record' },
        { path: 'public/data/strategy-btc-holdings.json', valueField: 'disclosures[] (Strategy only)' },
        { path: 'packages/opendata/src/events/collect.ts', valueField: 'registered official calendars' },
      ]
    case 'dwd_btc_snapshot_daily': {
      const parents = (SNAPSHOT_FIELDS[field.name] ?? []).map(PARENT_FILE)
      return field.name === 'block_height' ? [...parents, { path: 'data/backfill/blocks.json', valueField: 'height' }] : parents
    }
    case 'dws_btc_indicators_daily': {
      const composite = INDICATOR_COMPOSITES[field.name]
      if (composite) return composite.map(PARENT_FILE)
      const sources = new Set(field.sources?.map((source) => source.metric))
      return DWD_COLUMNS.filter(({ id, kind }) => kind === 'metric' && registry.get(id).deriveFrom === undefined
        && registry.get(id).sources.some((source) => sources.has(source.metric))).map(({ id }) => PARENT_FILE(id))
    }
    case 'ads_btc_market_analysis_daily':
      return (ANALYSIS_EVIDENCE[field.name] ?? releasedMetrics).map(PARENT_FILE)
    case 'ads_btc_dca_analysis_daily':
      return [PARENT_FILE('price')]
    default:
      return []
  }
}

function fieldStats(fields: readonly Field[], rows: readonly TableRow[], lastDt: string | null) {
  const dates = [...new Set(rows.map((row) => row.dt))].sort()
  return fields.map((field) => {
    let observations = 0
    let zeros = 0
    let invalidValues = 0
    const observedDates = new Set<string>()
    for (const row of rows) {
      const value = field.name === 'dt' ? row.dt : row.cells[field.name] ?? null
      if (value === null) continue
      if (field.name === 'dt' && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)))) {
        invalidValues += 1
        continue
      }
      if (!['text', 'string', 'date'].includes(field.logicalType)) {
        const number = Number(value)
        if (!Number.isFinite(number)) {
          invalidValues += 1
          continue
        }
        if (number === 0) zeros += 1
      }
      observations += 1
      observedDates.add(row.dt)
    }
    const firstDt = dates.find((date) => observedDates.has(date)) ?? null
    const lastValidDate = dates.findLast((date) => observedDates.has(date)) ?? null
    const coverageGaps = firstDt !== null && lastValidDate !== null
      ? dates.filter((date) => firstDt < date && date < lastValidDate && !observedDates.has(date)).length : 0
    const nulls = rows.length - observations - invalidValues
    return { name: field.name, observations, nulls, nullRatio: nulls / rows.length, zeros, invalidValues, firstDt,
      lastDt: lastValidDate, coverageGaps, lagDays: lastValidDate && lastDt
        ? (Date.parse(lastDt) - Date.parse(lastValidDate)) / 86_400_000 : null }
  })
}

export function writeGovernance(outRoot: string): void {
  const catalogFile = join(outRoot, 'catalog.json')
  if (!existsSync(catalogFile)) return
  const catalog = readJson<Catalog>(catalogFile)
  const summaries = catalog.datasets.filter(({ status }) => status !== 'planned').map((card) => {
    const dir = join(outRoot, 'btc', card.id)
    const manifest = readJson<ReleaseManifest>(join(dir, 'manifest.json'))
    const schema = readJson<{ fields: Field[] }>(join(dir, 'schema.json'))
    const quality = readJson<Quality>(join(dir, 'quality.json'))
    const lineage = readJson<Lineage>(join(dir, 'lineage.json'))
    const csv = readFileSync(join(dir, manifest.latest.files.csv.path), 'utf8')
    const { rows, columns } = parseCsv(csv, manifest.primaryKey)
    if (columns.length + 1 !== manifest.latest.columnCount || manifest.primaryKey.some((key) => key !== 'dt' && !columns.includes(key))) {
      throw new Error(`${card.id} 文件字段与主键定义不一致`)
    }
    const duplicates = rows.length - new Set(rows.map(rowKey)).size
    const missingKeys = rows.some((row) => manifest.primaryKey.some((key) => key !== 'dt' && !row.cells[key]))
    if (duplicates || missingKeys || !rows.length || rows.length !== manifest.latest.rowCount) throw new Error(`${card.id} 主键唯一性或行数校验失败`)
    const fields: Field[] = [{ name: 'dt', unit: null, logicalType: 'date' }, ...schema.fields.filter((field) => field.name !== 'dt')]
    const stats = fieldStats(fields, rows, manifest.dataCutoff?.end ?? null)
    if (stats.some((field) => field.invalidValues > 0)) throw new Error(`${card.id} 存在不符合 Schema 的值`)
    const modeCounts: Record<string, number> = {}
    const qualityCounts: Record<string, number> = {}
    const missingReasons: Record<string, number> = {}
    const metricIds = new Set<string>()
    for (const row of rows) {
      const mode = row.cells['calculation_mode']
      if (mode) modeCounts[mode] = (modeCounts[mode] ?? 0) + 1
      const status = row.cells['quality_status']
      if (status) qualityCounts[status] = (qualityCounts[status] ?? 0) + 1
      const reason = row.cells['missing_reason'] ?? row.cells['failure_reason']
      if (reason) missingReasons[reason] = (missingReasons[reason] ?? 0) + 1
      const metricId = row.cells['metric_id']
      if (metricId && status !== 'withheld-license') metricIds.add(metricId)
    }
    const releasedMetrics = card.id === 'ads_btc_market_analysis_daily'
      ? [...SHARED_FEATURE_PARENTS].filter((id) => {
        const definition = registry.get(id)
        return definition.sources.some(({ provider }) => provider === 'Coin Metrics' || provider === 'Blockstream')
      }) : [...metricIds].sort()
    const lastConfirmed = [...manifest.deltas].reverse().find((delta) => delta.publishedAt !== null)
    const qualityByName = new Map(quality.fields.map((item) => [item.name, item]))
    return {
      id: card.id, nameZh: card.nameZh, status: card.status, version: card.version, grainZh: card.grainZh,
      protocol: manifest.protocol, schemaVersion: 1, schemaSha256: manifest.latest.files.schema.sha256,
      primaryKey: manifest.primaryKey, rows: rows.length, columns: manifest.latest.columnCount, duplicates,
      coverage: manifest.dataCutoff, license: card.license, restrictions: card.withheld ?? [],
      baselinePublishedAt: manifest.baseline.publishedAt, latestPublishedAt: manifest.latest.publishedAt,
      lastConfirmedAt: manifest.latest.publishedAt ?? lastConfirmed?.publishedAt ?? manifest.baseline.publishedAt,
      generatedAt: manifest.latest.generatedAt, latestBatch: manifest.latest.batchId,
      baselineInputBatchId: manifest.inputBatch?.id ?? null,
      latestInputBatchId: manifest.latestInputBatchId ?? manifest.inputBatch?.id ?? null,
      hasHistoricalChanges: manifest.deltas.some((delta) => (delta.changes?.updates ?? delta.upserts) > 0 || delta.deletes > 0),
      baselineFiles: manifest.baseline.files, currentFiles: manifest.latest.files, deltas: manifest.deltas,
      modeCounts, qualityCounts, missingReasons,
      completeness: quality.completeness ?? 'unknown', findings: quality.findings ?? [],
      issueCount: (quality.findings ?? []).filter(({ kind }) => ['upstream-missing', 'delay', 'source-anomaly'].includes(kind)).length,
      stale: lineage.upstreamStale === true || quality.fields.some((field) => field.stale),
      pointInTimeZh: lineage.pointInTimeZh, sourceNotes: lineage.notesZh,
      metrics: releasedMetrics.map(metricLineage),
      fields: fields.map((field, i) => {
        const parents = fieldParents(card.id, field, releasedMetrics)
        const parentIds = parents.flatMap((parent) => /^public\/data\/([\w-]+)\.json$/.exec(parent.path)?.[1] ?? [])
        const q = qualityByName.get(field.name)
        const formula = field.methodologyZh ?? 'UTC date key'
        return {
          ...stats[i], unit: field.unit, logicalType: field.logicalType, sourceStale: q?.stale ?? false,
          earlyCoverageDays: q?.coverageDays ?? 0, sources: upstreamSources(parentIds, field.sources ?? []),
          parents, formula, license: field.license ?? card.license,
          formulaVersion: Object.values(LOCAL_FORMULA_VERSIONS).find((version) => formula.includes(version)) ?? null,
          ...(metricIds.size && !parents.length && ['value','basis_zh','basis_en','observed_value','percentile','band','status_code'].includes(field.name)
            ? { parentByMetric: 'metrics[metric_id]', parentField: 'points[].value' } : {}),
        }
      }),
    }
  })
  const body = pretty({
    schemaVersion: 1,
    upstream: 'public/data/*.json and public/data/sources/*.json → independent dataset exports → baseline + delta → materialized CSV and Parquet',
    limits: 'A provenance edge denotes actual input or shared metric logic. Dataset-to-dataset SQL joins do not imply pipeline dependencies.',
    datasets: summaries,
  })
  const target = join(outRoot, 'governance.json')
  const tmp = `${target}.${process.pid}.tmp`
  if (existsSync(target) && sha256(readFileSync(target)) === sha256(body)) return
  writeFileSync(tmp, body)
  renameSync(tmp, target)
}
