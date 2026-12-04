import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { TableRow } from '../encode.js'
import { pretty, sha256 } from '../hash.js'
import { dataCutoffOf, loadCurrentRows } from '../materialize.js'
import { publishRelease } from '../publish.js'
import { collectEvents, type SourceCheck } from './collect.js'
import { applyEvidenceAudit, readEvidenceAudit, temporalQuality, type EvidenceAudit } from './evidence.js'
import { EVENT_DATASET, eventTypes, mergeEvents, sources, validateEvent, type Event, type InputEvent } from './model.js'

const textFields = {
  event_id: ['事件标识', 'Stable event identity'],
  category: ['分类', 'Event category'], event_type: ['事件类型', 'Registered event type'],
  title_zh: ['中文标题', 'Chinese title'], title_en: ['英文标题', 'English title'],
  summary_zh: ['中文事实摘要', 'Chinese factual summary'], summary_en: ['英文事实摘要', 'English factual summary'],
  entity: ['主体', 'Primary entity'], country_code: ['国家代码', 'ISO 3166-1 alpha-2 country code'],
  importance: ['重要程度', 'Editorial importance tier'], importance_reason: ['重要程度依据', 'Importance basis'],
  status: ['事件状态', 'Last evidenced status'], scheduled_at: ['当前计划时刻 UTC', 'Current scheduled time in UTC'],
  original_scheduled_date: ['首次留存的计划日期', 'First retained scheduled date'],
  original_scheduled_at: ['首次留存的计划时刻 UTC', 'First retained scheduled time in UTC'],
  occurred_at: ['实际发生时刻 UTC', 'Evidenced occurrence time in UTC'],
  announced_at: ['公告时刻 UTC', 'Announcement time in UTC'],
  reference_period: ['统计所属期间', 'Reference period'],
  time_precision: ['日期或秒级', 'Day or second precision of the event'],
  first_seen_at: ['Signal 首次整理或采集的 UTC 时间', 'First observed by Signal in UTC'],
  available_at: ['证据支持的信息可得时刻 UTC', 'Evidence-backed availability time in UTC'],
  published_at: ['行级实际公开时刻。见批次 Manifest 中经核验的发布时间。', 'Row publication time. See the verified publication time in the batch manifest.'],
  unit: ['主数值单位', 'Primary value unit'], values_json: ['多项数值、单位与公布版本', 'Structured values, units and release vintages'],
  source_name: ['主证据名称', 'Primary source name'], source_url: ['主证据链接', 'Primary evidence URL'],
  sources_json: ['证据清单及可选证据等级、时刻和语义', 'Evidence with optional class, clock and clock semantics'],
  source_event_id: ['主证据上游身份', 'Primary upstream identity'],
  source_license: ['源内容使用范围', 'Scope of permitted source use'],
  ingestion_method: ['整理方式', 'Ingestion method'], curator: ['整理或档案校验身份', 'Curator or archive review identity'],
  quality_status: ['证据状态', 'Evidence quality status'],
} as const
const numberFields = {
  actual_value: ['主公布值', 'Primary published value'],
  previous_value: ['原公告提供且口径相同的前值', 'Comparable prior value supplied in the release'],
  consensus_value: ['有许可依据的市场预期', 'Licensed consensus estimate'],
  revision: ['事件修订序号', 'Event revision'],
  is_backfilled: ['历史回填标记 0/1', 'Historical backfill flag 0/1'],
} as const
const descriptions = { dt: ['事件 UTC 日期', 'UTC event date'], ...textFields, ...numberFields } as const
const primaryKey = ['event_id']
const columns = [...Object.keys(textFields), ...Object.keys(numberFields)]
const storage: Record<string, 'double' | 'string'> = Object.fromEntries(columns.map((name) => [
  name, Object.hasOwn(numberFields, name) ? 'double' : 'string',
]))
const license = {
  name: 'CC BY 4.0 (Signal compilation)',
  url: 'https://creativecommons.org/licenses/by/4.0/',
  summaryZh: 'Signal 原创摘要及集合按 CC BY 4.0 提供。原始链接保留源单位权利。',
}
const coverageZh = 'BTC 重大事件精选及官方经济日历。各类别覆盖不均，历史突发事件主要由人工整理，部分来源有访问限制。缺少记录不能据此推断事件没有发生。'
const coverageEn = 'Selected Bitcoin milestones and official economic calendars. Coverage varies by category. Historical unscheduled events are mostly curated and some sources have access restrictions. Missing records do not establish that no event took place.'
const noteZh = '适合历史回顾和探索性研究。严格的 point-in-time 研究须筛选具有证据支持的 available_at 记录，并按信息可得时刻对齐。未知时刻保留 NULL。实际公开时间见核验后的批次 Manifest。'
const noteEn = 'Suitable for historical review and exploratory research. Strict point-in-time studies must filter to records with evidence-backed available_at and align on that instant. Unknown times remain NULL. See the verified batch manifest for publication time.'

function toRow(event: Event): TableRow {
  const [category, standard] = eventTypes[event.type]
  const proof = event.evidence[0]
  if (!proof) throw new Error('Missing evidence')
  const source = sources[proof.source]
  const value = event.values?.[0]
  return { key: event.id, dt: event.date, cells: {
    event_id: event.id, category, event_type: event.type,
    title_zh: event.titleZh, title_en: event.titleEn, summary_zh: event.summaryZh, summary_en: event.summaryEn,
    entity: event.entity, country_code: event.country ?? null,
    importance: event.importance ?? standard, importance_reason: event.importanceReason ?? `event-type-v1:${event.type}`,
    status: event.status, scheduled_at: event.scheduledAt ?? null, original_scheduled_date: event.firstScheduledDate ?? null, original_scheduled_at: event.firstScheduledAt ?? null,
    occurred_at: event.occurredAt ?? null, announced_at: event.announcedAt ?? null, reference_period: event.period ?? null,
    time_precision: (event.status === 'occurred' ? event.occurredAt : event.scheduledAt) ? 'second' : 'date',
    first_seen_at: event.firstSeenAt, available_at: event.availableAt ?? null, published_at: null,
    actual_value: value ? String(value.value) : null, previous_value: event.previousValue === undefined ? null : String(event.previousValue), consensus_value: null, unit: value?.unit ?? null,
    values_json: event.values ? JSON.stringify(event.values) : null, source_name: source.name,
    source_url: proof.url, sources_json: JSON.stringify(event.evidence), source_event_id: proof.upstreamId,
    source_license: source.license, ingestion_method: event.curator && event.curator !== 'signal-archive' ? 'manual' : 'automatic', curator: event.curator ?? null,
    revision: String(event.revision), is_backfilled: event.isBackfilled ? '1' : '0', quality_status: 'sourced',
  } }
}

export function eventFromRow(row: TableRow): Event {
  const c = row.cells
  const type = c['event_type']
  const id = c['event_id']
  if (!id || !type || !id.startsWith(`${type}:`)) throw new Error('Stored event identity is invalid')
  const event = {
    id, type, identity: id.slice(type.length + 1), date: row.dt, entity: c['entity'],
    titleZh: c['title_zh'], titleEn: c['title_en'], summaryZh: c['summary_zh'], summaryEn: c['summary_en'],
    status: c['status'], evidence: JSON.parse(c['sources_json'] ?? 'null') as unknown,
    ...(c['country_code'] ? { country: c['country_code'] } : {}),
    ...(c['scheduled_at'] ? { scheduledAt: c['scheduled_at'] } : {}),
    ...(c['original_scheduled_date'] ? { firstScheduledDate: c['original_scheduled_date'] } : {}),
    ...(c['original_scheduled_at'] ? { firstScheduledAt: c['original_scheduled_at'] } : {}),
    ...(c['occurred_at'] ? { occurredAt: c['occurred_at'] } : {}),
    ...(c['announced_at'] ? { announcedAt: c['announced_at'] } : {}),
    ...(c['available_at'] ? { availableAt: c['available_at'] } : {}),
    ...(c['reference_period'] ? { period: c['reference_period'] } : {}),
    ...(c['curator'] ? { curator: c['curator'] } : {}),
    ...(c['previous_value'] == null ? {} : { previousValue: Number(c['previous_value']) }),
    ...(c['values_json'] ? { values: JSON.parse(c['values_json']) as unknown } : {}),
    ...(c['importance_reason'] && !c['importance_reason'].startsWith('event-type-v1:')
      ? { importance: c['importance'], importanceReason: c['importance_reason'] } : {}),
    firstSeenAt: c['first_seen_at'] ?? '', revision: Number(c['revision']), isBackfilled: c['is_backfilled'] === '1',
  }
  validateEvent(event)
  return event
}

function count<T>(items: readonly T[], key: (item: T) => string) {
  const counts: Record<string, number> = {}
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1
  return counts
}

export function publishEvents(input: {
  outRoot: string; checkedAt: string; establishBaseline?: boolean; incoming: readonly InputEvent[]; checks: readonly SourceCheck[];
  evidenceAudit?: readonly EvidenceAudit[]
}) {
  const old = input.establishBaseline ? [] : loadCurrentRows(join(input.outRoot, 'btc', EVENT_DATASET), primaryKey).map(eventFromRow)
  const merged = mergeEvents(old, input.incoming, input.checkedAt)
  const events = input.evidenceAudit ? applyEvidenceAudit(merged.events, input.evidenceAudit) : merged.events
  if (!events.length) throw new Error('No verified event candidates')
  const rows = events.map(toRow)
  const previous = new Map(old.map((event) => [event.id, event.revision]))
  const changes = {
    inserts: events.filter((event) => !previous.has(event.id)).length,
    revisions: events.filter((event) => previous.has(event.id) && previous.get(event.id) !== event.revision).length,
  }
  const cutoff = dataCutoffOf(rows)
  const stale = input.checks.some((check) => check.status !== 'ok')
  const fields = Object.entries(descriptions).map(([name, [zh, en]]) => ({
    name, logicalType: name === 'dt' ? 'date' : storage[name] === 'double' ? 'number' : 'string',
    unit: null, descriptionZh: zh, descriptionEn: en, noteZh: zh, methodologyZh: zh, license,
  }))
  const coverage = Object.keys(eventTypes).map((type) => {
    const dates = events.filter((event) => event.type === type).map((event) => event.date).sort()
    return { type, rows: dates.length, first: dates[0] ?? null, last: dates.at(-1) ?? null }
  })
  const quality = {
    dataset: EVENT_DATASET, checkedAt: input.checkedAt, completeness: 'partial', checks: input.checks, changes,
    coverageNoteZh: coverageZh, coverageNoteEn: coverageEn, pointInTimeZh: noteZh, pointInTimeEn: noteEn,
    rows: events.length, categories: count(rows, (r) => r.cells['category'] ?? ''), coverage,
    importance: count(rows, (r) => r.cells['importance'] ?? ''), status: count(events, (e) => e.status),
    byYear: count(events, (event) => event.date.slice(0, 4)),
    byCountry: count(events, (event) => event.country ?? 'unassigned'),
    temporal: temporalQuality(events),
    method: count(rows, (r) => r.cells['ingestion_method'] ?? ''), timePrecision: count(rows, (r) => r.cells['time_precision'] ?? ''),
    sources: [...new Set(events.flatMap((e) => e.evidence.map((proof) => proof.source)))].sort(),
    historicalBackfills: events.filter((e) => e.isBackfilled).length,
    initialDedup: input.incoming.length - new Set(input.incoming.map((e) => `${e.type}:${e.identity}`)).size
      + input.checks.reduce((sum, check) => sum + (check.merged ?? 0), 0),
    fields: fields.map(({ name, logicalType }) => {
      const known = rows.filter((row) => name === 'dt' || row.cells[name] != null)
      const days = known.map((row) => row.dt).sort()
      return {
        name, stale: false, observations: known.length, nulls: rows.length - known.length,
        zeros: logicalType === 'number' ? known.filter((row) => Number(row.cells[name]) === 0).length : 0,
        firstDt: days[0] ?? null, lastDt: days.at(-1) ?? null, sourceTime: null, ingestedAt: input.checkedAt,
      }
    }),
    findings: input.checks.filter((check) => check.status !== 'ok').map((check) => ({
      kind: 'upstream-missing', metricId: check.id, field: 'source_url',
      noteZh: `${check.label} 更新异常，已保留既有事件。`, summaryEn: `${check.label} is unavailable or stale. Prior events were retained.`,
    })),
  }
  const released = publishRelease({
    outRoot: input.outRoot, dataset: EVENT_DATASET, primaryKey, columns, rows, deleted: [],
    storage, columnCount: columns.length + 1, businessFieldCount: columns.length + 1, parquetCodec: 'SNAPPY',
    schemaText: pretty({ version: 1, dataset: EVENT_DATASET, primaryKey, fields, sourceRegistry: sources,
      structuredValues: { type: 'array', items: { type: 'object', required: ['key','value','unit','vintage'],
        properties: { key: { type: 'string' }, value: { type: 'number' }, unit: { type: 'string' },
          vintage: { enum: ['reported','as-released','revised'] } }, additionalProperties: false } } }),
    dictionaryText: `# BTC 大事件 / Bitcoin Major Events\n\n${coverageZh}\n\n${noteZh}\n\n${coverageEn}\n\n${noteEn}\n\n| 字段 / Field | 类型 / Type | 中文 | English |\n| --- | --- | --- | --- |\n${fields.map((f) => `| ${f.name} | ${f.logicalType} | ${f.descriptionZh} | ${f.descriptionEn} |`).join('\n')}\n`,
    qualityText: pretty(quality), licenseText: `# ${license.name}\n\n${license.url}\n\n${license.summaryZh}\n\nOnly independently written summaries and factual extracts are distributed. Original documents retain their terms.\n`,
    sampleText: pretty({ rows: rows.slice(0, 5).map(({ dt, cells }) => ({ dt, values: cells })) }),
    card: { id: EVENT_DATASET, version: 'V1.2.0', nameZh: 'BTC 大事件', nameEn: 'Bitcoin Major Events',
      summaryZh: coverageZh, grainZh: '每个稳定事件身份一行',
      frequencyZh: '每日检查', license, coverage: cutoff, withheld: ['consensus_value'] },
    releaseDate: input.checkedAt.slice(0, 10), generatedAt: input.checkedAt, publishedAt: null,
    ...(input.establishBaseline ? { establishBaseline: true } : {}),
    inputBatchId: sha256(pretty(input.incoming)), pointInTimeZh: `${coverageZh} ${noteZh}`, noteZh, noteEn,
    upstreamStale: stale, lineageNotes: [
      '历史人工整理来自 data/events/curated.json。宏观回填来自美联储声明、BEA 已发布档案及 BLS 原始新闻稿。',
      '正式日更读取官方日历和已核实的 Strategy 快照，不抓取完整历史档案。',
      '证据时刻可记录官方解禁安排、原始邮件存档时间、SEC 接受时刻或核实的公开时刻，语义见 sources_json。',
    ],
  })
  return { ...released, checks: input.checks, changes }
}

function reviewedEvents(path: string, archive: boolean): InputEvent[] {
  const reviewed: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (!Array.isArray(reviewed)) throw new Error('Event input file must be an array')
  return reviewed.map((item: unknown) => {
    validateEvent(item)
    if (!item.curator && !archive) throw new Error('Manual event requires curator')
    return item.curator ? item : { ...item, curator: 'signal-archive' }
  })
}

export async function exportEvents(input: { outRoot: string; dataDir: string; curatedPath: string; archivePaths?: readonly string[]; evidencePath?: string;
  checkedAt: string; establishBaseline?: boolean }) {
  const manual = reviewedEvents(input.curatedPath, false)
  const curatedOccurrences = new Set(manual.filter((event) => event.status === 'occurred')
    .map((event) => `${event.type}:${event.identity}`))
  const archive = input.archivePaths?.flatMap((path) => reviewedEvents(path, true))
    .filter((event) => !curatedOccurrences.has(`${event.type}:${event.identity}`)) ?? []
  const collected = await collectEvents(input.dataDir, input.checkedAt)
  const automatic = collected.flatMap(({ events }) => events)
  const automaticIds = new Set(automatic.map((event) => `${event.type}:${event.identity}`))
  const supplements = manual.filter((event) => event.status !== 'scheduled' || !automaticIds.has(`${event.type}:${event.identity}`))
  const audit = input.evidencePath ? { evidenceAudit: readEvidenceAudit(input.evidencePath) } : {}
  return publishEvents({ ...input, ...audit, incoming: [...automatic, ...supplements, ...archive],
    checks: collected.map(({ check }) => check) })
}

export function writeEventIndex(outRoot: string): void {
  const dir = join(outRoot, 'btc', EVENT_DATASET)
  const rows = loadCurrentRows(dir, primaryKey)
  if (!rows.length) return
  const { checkedAt, checks } = JSON.parse(readFileSync(join(dir, 'quality.json'), 'utf8')) as { checkedAt: string; checks: SourceCheck[] }
  writeFileSync(join(dir, 'events-index.json'), pretty({
    checkedAt, checks, rows: rows.map((row) => {
      const { evidence, ...event } = eventFromRow(row)
      return { ...event, category: row.cells['category'], importance: row.cells['importance'],
        importanceReason: row.cells['importance_reason'], precision: row.cells['time_precision'],
        sources: evidence.map((e) => ({ name: sources[e.source].name, url: e.url, license: sources[e.source].license })) }
    }),
  }))
}
