/**
 * dws_btc_market_features_daily。
 *
 * 长表。每一天都把输入截到当天再调用现有的 computeAllFeatures，
 * 不把“今天的特征”复制到过去。
 * 推荐费率和矿池集中度没有再分发许可，行还在，数值留空。
 * 这是事后重建，不是当时存下来的生产快照。
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  FEATURE_DATASET_VERSION,
  FEATURE_SPECS,
  computeAllFeatures,
  registry,
  type FeatureFailure,
  type FeatureObservation,
  type FeatureResult,
  type FeatureSpec,
  type SeriesPoint,
} from '@slowmoonship/metrics'

import { type TableRow } from './encode.js'
import { loadCurrentRows } from './materialize.js'
import { publishRelease, type ReleaseStatus } from './publish.js'
import { utcDate } from './read.js'
import {
  dictionaryText,
  licenseText,
  qualityText,
  sampleText,
  schemaText,
  storageOf,
  type FieldDoc,
} from './table-docs.js'

const DATASET = 'dws_btc_market_features_daily'
const CC = { name: 'CC BY-NC 4.0', url: 'https://creativecommons.org/licenses/by-nc/4.0/' }
const DAY = 86_400

const WITHHELD = new Set(['fees.rate7', 'mining.pool30'])

const FIELDS: readonly FieldDoc[] = [
  text('feature_id', '特征注册表里的稳定 id。数量以 FEATURE_SPECS 为准。'),
  text('metric_id', '这个特征读取的指标 id。'),
  text('feature_kind', 'ownValue、percentChange、signedSum、levelPercentile、drawdown、realizedVol、trend 或 direct。'),
  num('window_days', '观察窗口的天数。'),
  num('history_days', '分位所对照的历史长度。方向和绝对档不用分位。'),
  num('observed_value', '特征函数返回的观测量。失败或未获许可时为 null，不用 0 代替。'),
  num('percentile', '相对该观察日之前的历史窗口的分位。不足或这个特征本身不分位时为 null。'),
  text('band', '成功时沿用特征函数的 low、mid、high。失败时为 null，不把缺失写成 mid。'),
  text('direction', '有符号合计用 inflow、outflow、flat。趋势用 up、down、flat。其他特征没有方向。'),
  text('previous_direction', '只对有符号合计填写上一个不重叠窗口的方向。'),
  text('quality_status', 'ok，或 missing、stale、insufficient-history、expired、uncomputable、withheld-license。'),
  text('failure_reason', '失败或未开放时的原因。成功时为 null。'),
  text('source_time', '成功时是观测量 asOf 的 UTC 时间。失败时为 null。'),
  text('available_at', '生产环境没有保存特征快照，无法恢复真实可得时间，因此为 null。'),
  text('feature_version', FEATURE_DATASET_VERSION),
  text('calculation_mode', 'retrospective 表示用截至当天的序列事后重建。它不是当时存档的 observed 快照，也不能单独当成严格的 point-in-time 回测。'),
]

function text(name: string, noteZh: string): FieldDoc {
  return field(name, 'text', 'string', noteZh)
}

function num(name: string, noteZh: string): FieldDoc {
  return field(name, 'number', 'double', noteZh)
}

function field(name: string, logicalType: string, storage: 'string' | 'double', noteZh: string): FieldDoc {
  return {
    name,
    logicalType,
    unit: null,
    aggregation: null,
    window: null,
    descriptionZh: noteZh,
    noteZh,
    methodologyZh: '调用 packages/metrics 的 computeAllFeatures。历史日期会先截断输入。分位使用该日可见的历史，不用全样本分布。',
    license: CC,
    sources: [{ provider: 'Signal feature registry' }],
    storage,
  }
}

type Loaded = Readonly<{ points: SeriesPoint[]; stale: boolean }>

function loadMetrics(dataDir: string): Map<string, Loaded> {
  const out = new Map<string, Loaded>()
  for (const definition of registry.byAsset('btc')) {
    if (definition.id === 'btc-price-us-close') continue
    const file = join(dataDir, `${definition.id}.json`)
    if (!existsSync(file)) continue
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null || !Array.isArray((parsed as { points?: unknown }).points)) {
      throw new Error(`${file} 没有 points 数组，拒绝发布特征表`)
    }
    const record = parsed as { points: unknown[]; stale?: unknown }
    const points: SeriesPoint[] = []
    for (const item of record.points) {
      if (typeof item !== 'object' || item === null) throw new Error(`${file} 有无法读取的点`)
      const row = item as { ts?: unknown; value?: unknown }
      if (typeof row.ts !== 'number' || !Number.isFinite(row.ts)) throw new Error(`${file} 有非法时间戳`)
      if (row.value !== null && (typeof row.value !== 'number' || !Number.isFinite(row.value))) {
        throw new Error(`${file} 有非法取值`)
      }
      points.push({ ts: row.ts, value: row.value })
    }
    points.sort((a, b) => a.ts - b.ts)
    out.set(definition.id, { points, stale: record.stale === true })
  }
  return out
}

function upperBound(points: readonly SeriesPoint[], tsExclusive: number): number {
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const point = points[mid]
    if (point !== undefined && point.ts < tsExclusive) lo = mid + 1
    else hi = mid
  }
  return lo
}

function token(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) return null
  return JSON.stringify(value)
}

function directionOf(spec: FeatureSpec, value: FeatureObservation): string | null {
  if (spec.kind === 'signedSum') return value.sign
  if (spec.kind === 'trend') {
    if (value.band === 'high') return 'up'
    if (value.band === 'low') return 'down'
    return 'flat'
  }
  return null
}

function rowFromResult(dt: string, spec: FeatureSpec, result: FeatureResult): TableRow {
  const base: Record<string, string | null> = {
    feature_id: spec.id,
    metric_id: spec.metricId,
    feature_kind: spec.kind,
    window_days: String(spec.windowDays),
    history_days: String(spec.historyDays),
    observed_value: null,
    percentile: null,
    band: null,
    direction: null,
    previous_direction: null,
    quality_status: null,
    failure_reason: null,
    source_time: null,
    available_at: null,
    feature_version: FEATURE_DATASET_VERSION,
    calculation_mode: 'retrospective',
  }
  if (WITHHELD.has(spec.id)) {
    base['quality_status'] = 'withheld-license'
    base['failure_reason'] =
      spec.id === 'fees.rate7'
        ? '推荐费率来自 mempool.space，没有确认公开再分发许可，不输出数值。'
        : '矿池集中度使用启发式标签，且没有确认再分发许可，不输出数值。'
    return { key: `${dt}|${spec.id}`, dt, cells: base }
  }
  if (!result.ok) {
    const reason: FeatureFailure = result.reason
    base['quality_status'] = reason.reason
    base['failure_reason'] = reason.detail
    return { key: `${dt}|${spec.id}`, dt, cells: base }
  }
  base['observed_value'] = token(result.value.observed)
  base['percentile'] = token(result.value.percentile)
  base['band'] = result.value.band
  base['direction'] = directionOf(spec, result.value)
  base['previous_direction'] = spec.kind === 'signedSum' ? result.value.prevSign : null
  base['quality_status'] = 'ok'
  base['source_time'] = new Date(result.value.asOf * 1000).toISOString()
  return { key: `${dt}|${spec.id}`, dt, cells: base }
}

export type FeatureExport = Readonly<{
  status: ReleaseStatus
  rows: number
  columns: readonly string[]
  featureCount: number
  elapsedMs: number
}>

export function featuresQualityDocument(
  rows: readonly TableRow[],
  meta: { stale: boolean },
  withheld: readonly string[],
): string {
  return qualityText({
    dataset: DATASET,
    rows,
    fields: FIELDS,
    sourceTime: null,
    ingestedAt: null,
    stale: meta.stale,
    omitStructural: ['available_at'],
    notes: [
      {
        field: 'calculation_mode',
        kind: 'source-anomaly',
        noteZh: '全部是 retrospective，不是 observed，也不能单独当成严格的 point-in-time 回测。available_at 整列为空，因为真实可得时间没有保存，不补造。',
      },
      {
        field: 'observed_value',
        kind: 'coverage',
        noteZh: `${withheld.join('、')} 因许可未确认，观测量保持为空。`,
      },
    ],
  })
}

export function exportBtcMarketFeaturesDaily(input: {
  dataDir: string
  outRoot: string
  releaseDate: string
  generatedAt: string
  publishedAt: string | null
  confirmPublication?: boolean
  establishBaseline?: boolean
  inputBatchId?: string | null
  onProgress?: (done: number, total: number) => void
}): FeatureExport {
  const started = Date.now()
  const metrics = loadMetrics(input.dataDir)
  if (!metrics.has('price')) throw new Error('price.json 不在，拒绝发布市场特征表')
  const daySet = new Set<string>()
  for (const loaded of metrics.values()) {
    for (const point of loaded.points) daySet.add(utcDate(point.ts))
  }
  const days = [...daySet].sort()
  const lastDay = days[days.length - 1] ?? null
  const computed: TableRow[] = []
  days.forEach((dt, index) => {
    const nextMidnight = Date.parse(`${dt}T00:00:00.000Z`) / 1000 + DAY
    const series: Record<string, readonly SeriesPoint[]> = {}
    const stale: Record<string, boolean> = {}
    let referenceTs = 0
    for (const [id, loaded] of metrics) {
      const end = upperBound(loaded.points, nextMidnight)
      if (end === 0) continue
      const prefix = loaded.points.slice(0, end)
      series[id] = prefix
      if (dt === lastDay && loaded.stale) stale[id] = true
      const last = prefix[prefix.length - 1]
      if (last && last.value !== null && last.ts > referenceTs) referenceTs = last.ts
      else {
        for (let i = prefix.length - 1; i >= 0; i -= 1) {
          const point = prefix[i]
          if (point && point.value !== null) {
            if (point.ts > referenceTs) referenceTs = point.ts
            break
          }
        }
      }
    }
    const table = computeAllFeatures({ series, stale, referenceTs })
    for (const spec of FEATURE_SPECS) computed.push(rowFromResult(dt, spec, table[spec.id]))
    if (index % 250 === 0) input.onProgress?.(index + 1, days.length)
  })
  input.onProgress?.(days.length, days.length)

  const previous = loadCurrentRows(join(input.outRoot, 'btc', DATASET), ['dt', 'feature_id'])
  const byKey = new Map(computed.map((row) => [row.key ?? row.dt, row]))
  for (const row of previous) {
    const key = row.key ?? row.dt
    if (!byKey.has(key)) byKey.set(key, row)
  }
  const rows = [...byKey.values()].sort((a, b) => {
    const ak = a.key ?? a.dt
    const bk = b.key ?? b.dt
    return ak < bk ? -1 : ak > bk ? 1 : 0
  })
  const columns = FIELDS.map((fieldDoc) => fieldDoc.name)
  const dates = rows.map((row) => row.dt)
  const withheld = [...WITHHELD]
  const publishedRelease = publishRelease({
    outRoot: input.outRoot,
    dataset: DATASET,
    primaryKey: ['dt', 'feature_id'],
    columns,
    storage: storageOf(FIELDS),
    rows,
    deleted: [],
    columnCount: columns.length + 1,
    businessFieldCount: columns.length,
    schemaText: schemaText(DATASET, FIELDS, [
      { name: 'observed', zh: '没有保存过生产环境的特征快照，因此没有 calculation_mode=observed 的行。' },
    ]),
    dictionaryText: dictionaryText({
      title: 'BTC 市场分析特征',
      grainZh: 'UTC 观察日 × feature_id',
      primaryKey: 'dt, feature_id',
      intro: [
        `特征数量是 ${FEATURE_SPECS.length}，来自 FEATURE_SPECS，不把历史说法写死。`,
        '每个历史日期只使用截至该日的观测重新计算。分位也只用该日当时看得到的历史。',
        '失败行保留，取值是 null。不会把缺失填成 0，也不会把失败写成 mid。',
        'calculation_mode 全部是 retrospective。available_at 为空，因为真实可得时间没有被保存。',
        '这张表不能单独被说成满足严格的 point-in-time 回测。',
        '推荐费率和矿池集中度的行在，数值不在。难度和区块权重是账本事实的变换。',
        '其余父数据是 Coin Metrics CC BY-NC 4.0。算力均线上穿不是买入信号。',
      ],
      fields: FIELDS,
      excluded: [
        { name: 'fees.rate7', zh: '推荐费率未确认再分发许可。' },
        { name: 'mining.pool30', zh: '矿池集中度未确认再分发许可，标签也是启发式。' },
      ],
    }),
    qualityText: featuresQualityDocument(rows, { stale: [...metrics.values()].some((item) => item.stale) }, withheld),
    licenseText: licenseText({
      title: 'dws_btc_market_features_daily 数据许可',
      paragraphs: [
        '大部分特征由 Coin Metrics Community 数据计算，许可为 CC BY-NC 4.0。使用时署名 Coin Metrics，不得用于商业用途。',
        '难度和区块权重特征来自比特币公共账本，经 Blockstream 读取。它们不是 CC0，也不是 MIT。',
        '推荐费率与矿池集中度的数值没有包含在本表中。',
        '不得把本数据集声明为 MIT 或 CC0。',
      ],
    }),
    sampleText: sampleText(DATASET, rows, FIELDS),
    card: {
      id: DATASET,
      version: 'V0.2.3',
      nameZh: 'BTC 市场分析特征',
      nameEn: 'BTC market features',
      summaryZh: '按观察日截断后重算的市场特征长表。失败行保留为空。费率和矿池集中度的数值未开放。',
      grainZh: 'UTC 观察日 × feature_id',
      frequencyZh: '每日。历史部分是事后重建，不是当时保存的特征快照。',
      license: {
        name: CC.name,
        url: CC.url,
        summaryZh: '含 Coin Metrics 衍生特征，非商业使用并署名。账本类特征另见数据许可。',
      },
      coverage: { start: dates[0] ?? null, end: dates[dates.length - 1] ?? null },
      withheld,
    },
    releaseDate: input.releaseDate,
    generatedAt: input.generatedAt,
    publishedAt: input.publishedAt,
    confirmPublication: input.confirmPublication === true,
    establishBaseline: input.establishBaseline === true,
    inputBatchId: input.inputBatchId ?? null,
    upstreamStale: [...metrics.values()].some((item) => item.stale),
    pointInTimeZh: 'calculation_mode 全部是 retrospective。available_at 为空。不能把这张表当成当时已经保存的 point-in-time 特征。',
    lineageNotes: [
      '本表不读其他开放数据表的文件。父表导出失败不会改写本表，也不会把它标成已更新。',
      'fees.rate7 与 mining.pool30 的 observed_value、percentile、band、direction 都为空。不通过别的特征输出推荐费率或矿池集中度。',
      '来源快照 stale 时，质量报告 upstreamStale 为 true。失败行的分档和数值保持为空。',
    ],
    noteZh: '首次发布是整段历史的事后重建。不补造更早的每日增量包，也没有 observed 快照。',
    noteEn: 'The first release reconstructs history after the fact. Earlier daily packages and production feature snapshots are not invented.',
  })
  return {
    status: publishedRelease.status,
    rows: rows.length,
    columns,
    featureCount: FEATURE_SPECS.length,
    elapsedMs: Date.now() - started,
  }
}
