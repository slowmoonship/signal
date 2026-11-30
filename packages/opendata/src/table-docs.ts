/**
 * 三张新表共用的 schema、字典、质量和样本。
 * 字段类型与下载文件和重建过程共享。
 */

import { rowKey, type TableRow } from './encode.js'
import { pretty } from './hash.js'

export type FieldDoc = Readonly<{
  name: string
  logicalType: string
  unit: string | null
  aggregation: string | null
  window: string | null
  descriptionZh: string
  descriptionEn?: string
  noteZh: string
  methodologyZh: string
  license: Readonly<{ name: string; url: string }>
  sources: readonly Readonly<{ provider: string; metric?: string }>[]
  storage: 'double' | 'string'
}>

export type ExcludedDoc = Readonly<{ name: string; zh: string }>

export function storageOf(fields: readonly FieldDoc[]): Record<string, 'double' | 'string'> {
  const storage: Record<string, 'double' | 'string'> = {}
  for (const field of fields) storage[field.name] = field.storage
  return storage
}

export function schemaText(dataset: string, fields: readonly FieldDoc[], excluded: readonly ExcludedDoc[], primaryKey?: readonly string[]): string {
  return pretty({
    dataset,
    primaryKey: primaryKey ?? (fields.some((field) => field.name === 'feature_id') ? ['dt', 'feature_id'] : ['dt']),
    fields: fields.map((field) => ({
      name: field.name,
      logicalType: field.logicalType,
      unit: field.unit,
      aggregation: field.aggregation,
      window: field.window,
      descriptionZh: field.descriptionZh,
      descriptionEn: field.descriptionEn,
      noteZh: field.noteZh,
      methodologyZh: field.methodologyZh,
      license: field.license,
      sources: field.sources,
    })),
    excluded: excluded.map((item) => ({ name: item.name, zh: item.zh })),
  })
}

type FieldStat = Readonly<{
  name: string
  observations: number
  nulls: number
  zeros: number
  firstDt: string | null
  lastDt: string | null
  coverageDays: number
  internalMissing: number
  lagDays: number
  sourceTime: string | null
  ingestedAt: string | null
  stale: boolean
}>

function isZero(raw: string): boolean {
  const value = Number(raw)
  return raw !== '' && Number.isFinite(value) && Object.is(value, 0)
}

export function fieldStats(
  rows: readonly TableRow[],
  fields: readonly FieldDoc[],
  meta: Readonly<{ sourceTime: string | null; ingestedAt: string | null; stale: boolean }>,
): FieldStat[] {
  const days = [...new Set(rows.map((row) => row.dt))].sort()
  return fields.map((field) => {
    let observations = 0
    let nulls = 0
    let zeros = 0
    const present = new Set<string>()
    for (const row of rows) {
      const raw = row.cells[field.name] ?? null
      if (raw === null) {
        nulls += 1
        continue
      }
      observations += 1
      present.add(row.dt)
      if (field.storage === 'double' && isZero(raw)) zeros += 1
    }
    const firstDt = days.find((day) => present.has(day)) ?? null
    const lastDt = [...days].reverse().find((day) => present.has(day)) ?? null
    let coverageDays = 0
    let internalMissing = 0
    let lagDays = 0
    let started = false
    for (const day of days) {
      const has = present.has(day)
      if (!started && !has) coverageDays += 1
      else if (has) started = true
      else if (lastDt !== null && day < lastDt) internalMissing += 1
      else if (lastDt !== null && day > lastDt) lagDays += 1
    }
    return {
      name: field.name,
      observations,
      nulls,
      zeros,
      firstDt,
      lastDt,
      coverageDays,
      internalMissing,
      lagDays,
      sourceTime: meta.sourceTime,
      ingestedAt: meta.ingestedAt,
      stale: meta.stale,
    }
  })
}

export function qualityText(input: {
  dataset: string
  rows: readonly TableRow[]
  fields: readonly FieldDoc[]
  sourceTime: string | null
  ingestedAt: string | null
  stale: boolean
  notes: readonly Readonly<{ field: string; kind: string; noteZh: string }>[]
  /** 这些字段的空值有自己的含义，不生成“覆盖不足 / 滞后”那种自动结论。 */
  omitStructural?: readonly string[]
}): string {
  const fields = fieldStats(input.rows, input.fields, {
    sourceTime: input.sourceTime,
    ingestedAt: input.ingestedAt,
    stale: input.stale,
  })
  const omitted = new Set(input.omitStructural ?? [])
  const structuralFields = fields.filter((field) => !omitted.has(field.name))
  const structural = structuralFields.some((field) => field.coverageDays > 0 || field.internalMissing > 0 || field.lagDays > 0)
  const findings = [
    ...structuralFields
      .filter((field) => field.zeros > 0)
      .map((field) => ({
        field: field.name,
        kind: 'real-zero',
        noteZh: `${field.name} 有 ${field.zeros} 个真实零值。零是观测结果，不是缺失。`,
      })),
    ...structuralFields
      .filter((field) => field.coverageDays > 0)
      .map((field) => ({
        field: field.name,
        kind: 'coverage',
        noteZh: `${field.name} 从 ${field.firstDt ?? '—'} 才有观测，之前 ${field.coverageDays} 个日期为空。`,
      })),
    ...structuralFields
      .filter((field) => field.internalMissing > 0)
      .map((field) => ({
        field: field.name,
        kind: 'upstream-missing',
        noteZh: `${field.name} 在首尾观测之间有 ${field.internalMissing} 个日期没有值。`,
      })),
    ...structuralFields
      .filter((field) => field.lagDays > 0)
      .map((field) => ({
        field: field.name,
        kind: 'delay',
        noteZh: `${field.name} 的最后观测是 ${field.lastDt ?? '—'}，比表内最后日期早 ${field.lagDays} 天。`,
      })),
    ...input.notes,
  ]
  return pretty({
    dataset: input.dataset,
    completeness: structural ? 'partial' : 'complete',
    summaryZh: structural
      ? '有字段还没覆盖整段日期，或中间有缺日。空的问题列表不表示这些字段已经完整。'
      : '每个字段都覆盖了表内的日期范围，中间没有缺日，也没有落后于表内最后一天。',
    fields,
    findings,
    issues: findings.map((item) => item.noteZh),
  })
}

export function sampleText(dataset: string, rows: readonly TableRow[], fields: readonly FieldDoc[]): string {
  const picks = [rows[0], rows[Math.floor(rows.length / 2)], rows[rows.length - 1]].filter(
    (row): row is TableRow => row !== undefined,
  )
  const seen = new Set<string>()
  const unique = picks.filter((row) => {
    const key = rowKey(row)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return pretty({
    dataset,
    rows: unique.map((row) => ({
      dt: row.dt,
      values: Object.fromEntries(fields.map((field) => [field.name, row.cells[field.name] ?? null])),
    })),
  })
}

export function dictionaryText(input: {
  title: string
  grainZh: string
  primaryKey: string
  intro: readonly string[]
  fields: readonly FieldDoc[]
  excluded: readonly ExcludedDoc[]
}): string {
  const lines = [
    `# ${input.title}`,
    '',
    ...input.intro,
    '',
    `颗粒度：${input.grainZh}。主键：${input.primaryKey}。`,
    '',
    '| 字段 | 类型 | 单位 | 窗口 | 说明 |',
    '| --- | --- | --- | --- | --- |',
    ...input.fields.map(
      (field) =>
        `| ${field.name} | ${field.logicalType} | ${field.unit ?? '—'} | ${field.window ?? '—'} | ${field.noteZh.replaceAll('|', '/')} ${field.descriptionEn ?? ''} |`,
    ),
    ...(input.excluded.length ? ['', '## 未开放', '', ...input.excluded.map((item) => `- ${item.name}：${item.zh}`)] : []),
    '',
  ]
  return lines.join('\n')
}

export function licenseText(input: { title: string; paragraphs: readonly string[] }): string {
  return [`# ${input.title}`, '', ...input.paragraphs, ''].join('\n')
}
