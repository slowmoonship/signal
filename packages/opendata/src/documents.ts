/**
 * 给人读的字典、许可和机器可读的 schema。
 *
 * 数据许可写在这些文件里，不借用仓库代码的许可。
 * 代码仓库目前没有单独的许可证文件；即便以后有，也不能把数据说成同一份许可。
 */

import { registry } from '@slowmoonship/metrics'

import { EXCLUDED_FROM_DWD, type ColumnSpec } from './columns.js'
import type { Cell } from './encode.js'
import type { LoadedSeries } from './read.js'

export type WithheldColumn = Readonly<{
  name: string
  id: string
  reasonZh: string
  reasonEn: string
}>

export type OpenField = Readonly<{
  spec: ColumnSpec
  series: LoadedSeries
  licenseName: string
  licenseUrl: string
}>

export type FieldQuality = Readonly<{
  name: string
  sourceTime: string | null
  ingestedAt: string | null
  stale: boolean
  firstDt: string | null
  lastDt: string | null
  firstZeroDt: string | null
  observations: number
  nulls: number
  explicitNulls: number
  absent: number
  zeros: number
  /** 表的更早日期。这个字段当时还没有序列。 */
  coverageDays: number
  /** 本字段自己的起点和最新观测之间，上游没有值的天数。 */
  internalMissing: number
  /** 表里晚于本字段最新观测的天数。 */
  lagDays: number
  /** 表里的 0 对不上上游原文。 */
  unverifiedZeros: number
  warnings: readonly string[]
}>

export type FindingKind = 'real-zero' | 'coverage' | 'upstream-missing' | 'delay' | 'source-anomaly'

export type QualityFinding = Readonly<{
  kind: FindingKind
  field: string
  count: number
  noteZh: string
  noteEn: string
}>

const BACKFILL_NOTE_ZH =
  '这份全量是 Signal Open Data 的历史回填基线，不是这些日期当天已经由 Signal 发布的增量。各字段只有整段序列的 sourceTime 与 ingestedAt；逐日的采集时间如果文件里没有，就保持为空，不补造。'
const BACKFILL_NOTE_EN =
  'This full file is a historical backfill baseline for Signal Open Data. It is not a set of daily releases Signal had already published on those dates. Each field has one sourceTime and one ingestedAt for the whole series. Per-day collection times that were not stored stay null.'

export function fieldQuality(field: OpenField, rows: readonly { dt: string; cells: Readonly<Record<string, Cell>> }[]): FieldQuality {
  let observations = 0
  let explicitNulls = 0
  let absent = 0
  let zeros = 0
  let unverifiedZeros = 0
  let firstDt: string | null = null
  let lastDt: string | null = null
  let firstZeroDt: string | null = null
  for (const row of rows) {
    const cell = row.cells[field.spec.name] ?? null
    const point = field.series.byDay.get(row.dt)
    if (cell !== null) {
      observations += 1
      if (Number(cell) === 0) {
        zeros += 1
        if (firstZeroDt === null) firstZeroDt = row.dt
        const upstreamZero = point !== undefined && point.raw !== null && Number(point.raw) === 0
        const inflow = row.cells['exchange_inflow_btc'] ?? null
        const outflow = row.cells['exchange_outflow_btc'] ?? null
        // 净流入可以按已核对的口径由父序列补上。补出来的 0 仍然是算出来的 0，不是对不上的 0。
        const explainedByParents =
          field.spec.name === 'exchange_netflow_btc' &&
          inflow !== null &&
          outflow !== null &&
          Math.abs(Number(inflow) - Number(outflow)) <= 1e-6
        if (!upstreamZero && !explainedByParents) unverifiedZeros += 1
      }
      if (firstDt === null) firstDt = row.dt
      lastDt = row.dt
    } else if (point?.raw === null) explicitNulls += 1
    else absent += 1
  }
  let coverageDays = 0
  let internalMissing = 0
  let lagDays = 0
  for (const row of rows) {
    const cell = row.cells[field.spec.name] ?? null
    if (cell !== null) continue
    if (firstDt === null || row.dt < firstDt) coverageDays += 1
    else if (lastDt !== null && row.dt > lastDt) lagDays += 1
    else internalMissing += 1
  }
  return {
    name: field.spec.name,
    sourceTime: field.series.sourceTime,
    ingestedAt: field.series.ingestedAt,
    stale: field.series.stale,
    firstDt,
    lastDt,
    firstZeroDt,
    observations,
    nulls: explicitNulls + absent,
    explicitNulls,
    absent,
    zeros,
    coverageDays,
    internalMissing,
    lagDays,
    unverifiedZeros,
    warnings: field.series.warnings,
  }
}

export function classifyField(field: FieldQuality): QualityFinding[] {
  const findings: QualityFinding[] = []
  if (field.zeros > 0 && field.unverifiedZeros === 0) {
    findings.push({
      kind: 'real-zero',
      field: field.name,
      count: field.zeros,
      noteZh: `上游原文有 ${field.zeros} 个 0，最早在 ${field.firstZeroDt ?? '未知日期'}。这些 0 保留，不删。`,
      noteEn: `${field.zeros} zeros match the upstream tokens. The earliest is ${field.firstZeroDt ?? 'unknown'}. They are kept.`,
    })
  }
  if (field.unverifiedZeros > 0) {
    findings.push({
      kind: 'source-anomaly',
      field: field.name,
      count: field.unverifiedZeros,
      noteZh: `${field.unverifiedZeros} 个 0 对不上上游原文。`,
      noteEn: `${field.unverifiedZeros} zeros do not match the upstream token.`,
    })
  }
  if (field.coverageDays > 0) {
    findings.push({
      kind: 'coverage',
      field: field.name,
      count: field.coverageDays,
      noteZh: `本字段从 ${field.firstDt ?? '无观测'} 开始。更早的 ${field.coverageDays} 天是覆盖不足。`,
      noteEn: `This field starts at ${field.firstDt ?? 'no observation'}. ${field.coverageDays} earlier days are outside its coverage.`,
    })
  }
  if (field.internalMissing > 0) {
    findings.push({
      kind: 'upstream-missing',
      field: field.name,
      count: field.internalMissing,
      noteZh: `起点与最新观测之间有 ${field.internalMissing} 天上游没有值。`,
      noteEn: `${field.internalMissing} days inside this field's own span have no upstream value.`,
    })
  }
  if (field.lagDays > 0) {
    findings.push({
      kind: 'delay',
      field: field.name,
      count: field.lagDays,
      noteZh: `最新观测是 ${field.lastDt ?? '无'}。表里还有 ${field.lagDays} 天来自其他字段。`,
      noteEn: `Latest observation is ${field.lastDt ?? 'none'}. ${field.lagDays} later table days come from other fields.`,
    })
  }
  if (field.stale) {
    findings.push({
      kind: 'source-anomaly',
      field: field.name,
      count: 1,
      noteZh: '来源快照标记为 stale。这种暂时缺失不撤销已有有效值。',
      noteEn: 'The source snapshot is stale. That temporary gap does not revoke an existing value.',
    })
  }
  return findings
}

function sourceLine(series: LoadedSeries): string {
  return series.sources
    .map((source) => {
      const metric = source.metric ?? series.id
      const endpoint = source.endpoint ?? ''
      return `${source.provider} ${metric}${endpoint ? ` ${endpoint}` : ''}`
    })
    .join('；')
}

export function schemaDocument(fields: readonly OpenField[], withheld: readonly WithheldColumn[]) {
  const properties: Record<string, unknown> = {
    dt: { type: 'string', format: 'date', description: 'UTC calendar date, primary key' },
  }
  const rich = fields.map((field) => {
    const definition = field.spec.kind === 'metric' ? registry.get(field.spec.id) : null
    properties[field.spec.name] = {
      type: ['number', 'null'],
      description: field.spec.noteEn,
    }
    return {
      name: field.spec.name,
      logicalType: field.spec.logicalType,
      storageType: 'double',
      nullable: true,
      unit: field.series.contract?.unit ?? definition?.contract.unit ?? null,
      aggregation: field.series.contract?.aggregation ?? definition?.contract.aggregation ?? null,
      window: field.series.contract?.window ?? definition?.contract.window ?? null,
      descriptionZh: definition?.description.zh ?? field.spec.noteZh,
      descriptionEn: definition?.description.en ?? field.spec.noteEn,
      methodologyZh: definition?.methodology.zh ?? field.spec.noteZh,
      methodologyEn: definition?.methodology.en ?? field.spec.noteEn,
      noteZh: field.spec.noteZh,
      noteEn: field.spec.noteEn,
      labelSemantics: field.series.contract?.labelSemantics ?? definition?.contract.labelSemantics ?? null,
      sources: field.series.sources,
      license: {
        name: field.licenseName,
        url: field.licenseUrl,
        attribution: 'Coin Metrics',
        redistribution: 'noncommercial',
        commercialUse: 'prohibited',
        codeLicense: 'separate',
      },
    }
  })
  return {
    dataset: 'dwd_btc_daily',
    columnCount: fields.length + 1,
    businessFieldCount: fields.length,
    nameZh: 'BTC 日频基础数据',
    nameEn: 'BTC daily fundamentals',
    grainZh: 'BTC 网络 × UTC 自然日',
    grainEn: 'BTC network by UTC calendar day',
    primaryKey: ['dt'],
    nullEncoding: { csv: 'empty field', parquet: 'null', zero: 'a real zero, never a substitute for null' },
    jsonSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      title: 'dwd_btc_daily',
      type: 'object',
      required: ['dt'],
      additionalProperties: false,
      properties,
    },
    fields: rich,
    withheld,
    excluded: EXCLUDED_FROM_DWD,
  }
}

export function dictionaryMarkdown(fields: readonly OpenField[], withheld: readonly WithheldColumn[]): string {
  const lines = [
    '# dwd_btc_daily',
    '',
    '中文名：BTC 日频基础数据。',
    '',
    'English name: BTC daily fundamentals.',
    '',
    '颗粒度：BTC 网络 × UTC 自然日。每个日期一行。主键是 `dt`。',
    '',
    `列数：${fields.length + 1}。其中主键 dt 1 列，业务字段 ${fields.length} 列。`,
    '',
    'Grain: one row per UTC calendar day of the BTC network. Primary key: `dt`.',
    '',
    `Columns: ${fields.length + 1}. One is the primary key dt, and ${fields.length} are business fields.`,
    '',
    '## 口径边界',
    '',
    '- `price_usd` 是日均参考价，不是交易所收盘价。',
    '- `issuance_btc` 与 `issuance_usd` 是矿工发行收入，不含手续费。手续费在 `total_fees_btc`。',
    '- `active_addresses` 是去重地址数，不是真实用户数。',
    '- 交易所流入、流出、净流入和持币量使用数据商的地址聚类，不是可直接验证的链上事实。',
    '- 本表是自然日统计。流通量取当日最后观测，仍不是时点采样表。',
    '- 缺失是空值。`0` 只在上游真的给出 0 时出现。不插值，不向前填充，不把空写成 0。',
    '- 历史起点按各字段的实际覆盖保留，不对齐成同一个第一天。',
    '',
    '## Boundaries',
    '',
    '- `price_usd` is a daily reference average, not an exchange close.',
    '- `issuance_btc` and `issuance_usd` are miner issuance and exclude fees. Fees are `total_fees_btc`.',
    '- `active_addresses` counts addresses, not people.',
    '- Exchange inflow, outflow, netflow and balance use the provider’s address clusters. Those labels are not directly verifiable chain facts.',
    '- This table is a calendar-day aggregate. Circulating supply is the last observation of that day, and it is still not the point-in-time table.',
    '- Missing values are null. Zero appears only when the upstream value is zero. There is no interpolation, forward fill, or null-as-zero.',
    '- Each field keeps its own first date.',
    '',
    '## 字段',
    '',
  ]
  for (const field of fields) {
    const definition = field.spec.kind === 'metric' ? registry.get(field.spec.id) : null
    lines.push(`### ${field.spec.name}`, '')
    lines.push(field.spec.noteZh, '', field.spec.noteEn, '')
    if (definition) {
      lines.push(definition.methodology.zh, '', definition.methodology.en, '')
    }
    lines.push(`- 单位 / unit: ${field.series.contract?.unit ?? definition?.contract.unit ?? ''}`)
    lines.push(`- 聚合 / aggregation: ${field.series.contract?.aggregation ?? ''}`)
    lines.push(`- 窗口 / window: ${field.series.contract?.window ?? ''}`)
    lines.push(`- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null`)
    lines.push(`- 来源 / source: ${sourceLine(field.series)}`)
    lines.push(`- 许可 / license: ${field.licenseName} ${field.licenseUrl}`)
    lines.push(`- 商业使用 / commercial use: 不允许 / not allowed`)
    lines.push('')
  }
  lines.push('## 未开放', '', '以下字段因来源或父序列限制，没有放进下载文件。', '')
  if (withheld.length === 0) lines.push('无。', '')
  for (const column of withheld) {
    lines.push(`- ${column.name}（${column.id}）：${column.reasonZh} / ${column.reasonEn}`)
  }
  lines.push('', '## 本版本不纳入', '')
  for (const item of EXCLUDED_FROM_DWD) lines.push(`- ${item.zh} / ${item.en}`)
  lines.push('')
  return lines.join('\n')
}

export function licenseMarkdown(fields: readonly OpenField[], withheld: readonly WithheldColumn[]): string {
  const lines = [
    '# dwd_btc_daily 数据许可',
    '',
    '这份许可只约束数据，不约束 Signal 仓库里的代码。',
    '代码与数据是两件事。不得把本数据集声明为 MIT、CC0，或无条件可商用。',
    '',
    'This license covers the data only. It does not cover the source code in the Signal repository.',
    'Do not relabel this dataset as MIT, CC0, or unrestricted commercial data.',
    '',
    '## 已开放字段',
    '',
    '已开放字段来自 Coin Metrics Community。上游说明该数据可在 CC BY-NC 4.0 下用于非商业目的。',
    'Signal 已在发布的 JSON 中带上许可名称和全文链接，并在此再次随文件分发。',
    '',
    'CC BY-NC 4.0 允许为非商业目的复制、分发和改编，但必须署名，并保留许可链接。',
    '非商业指主要目的不是商业优势或金钱报酬。',
    '派生字段沿用父数据的约束：净流入是流入减流出，算力是 TH/s 乘以 10¹²。这两处都标明了改动。',
    '',
    '署名 / Attribution: Coin Metrics',
    '',
    '许可全文 / License: https://creativecommons.org/licenses/by-nc/4.0/',
    '',
    '上游社区接口说明指出 Community 数据以 Creative Commons 许可提供给非商业使用。',
    'Coin Metrics 自己的社区数据归档同样使用 CC BY-NC 4.0。',
    '',
    '| 字段 | 上游 | 许可 | 署名 | 商业使用 |',
    '| --- | --- | --- | --- | --- |',
  ]
  for (const field of fields) {
    const upstream = field.series.sources.map((source) => source.metric ?? field.series.id).join(', ')
    lines.push(`| ${field.spec.name} | ${upstream} | ${field.licenseName} | Coin Metrics | 不允许 |`)
  }
  lines.push('', '## 未开放', '')
  if (withheld.length === 0) lines.push('没有因许可被排除的字段。', '')
  for (const column of withheld) {
    lines.push(`- ${column.name}：${column.reasonZh}`)
  }
  lines.push(
    '',
    '不能确认再分发权限的字段不会为了凑满列而填数。',
    'mempool.space 没有公开许可条款，因此一旦某列的已发布来源落在它上面，该列就不进入下载。',
    '',
  )
  return lines.join('\n')
}

export { BACKFILL_NOTE_EN, BACKFILL_NOTE_ZH }
