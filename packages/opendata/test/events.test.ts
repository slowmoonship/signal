import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { blsEvents, collectEvents } from '../src/events/collect.js'
import { applyEvidenceAudit, temporalQuality } from '../src/events/evidence.js'
import { publishEvents, eventFromRow } from '../src/events/export.js'
import { easternTime, mergeEvents, validateEvent, type InputEvent } from '../src/events/model.js'
import { loadCurrentRows, reconstructTable } from '../src/materialize.js'
import { sha256 } from '../src/hash.js'

const now = '2026-12-02T13:00:00.000Z'
const scheduled: InputEvent = {
  type: 'us-cpi', identity: '2026-11', date: '2026-12-10', titleZh: 'CPI 发布', titleEn: 'CPI release',
  summaryZh: '公布消费者价格指数。', summaryEn: 'Consumer price index release.',
  entity: 'BLS', status: 'scheduled', scheduledAt: '2026-12-10T13:30:00Z',
  evidence: [{ source: 'bls', url: 'https://www.bls.gov/schedule/news_release/bls.ics', upstreamId: '2026-11' }],
}

describe('事件时点与身份', () => {
  it('保留档案时钟的语义，禁止以解禁时间替代公众可得时间', () => {
    const time = '2026-12-10T13:30:00Z'
    const available = mergeEvents([], [{ ...scheduled, status: 'occurred', announcedAt: time, availableAt: time }],
      '2026-12-10T14:00:00Z').events
    const embargo = { eventId: 'us-cpi:2026-11', announcedAt: null, availableAt: null,
      evidence: { ...scheduled.evidence[0], source: 'bls' as const, url: 'https://www.bls.gov/news.release/cpi.htm',
        upstreamId: '2026-11', kind: 'official-release' as const,
        clock: { at: time, precision: 'minute' as const, meaning: 'stated-embargo' as const } },
    }
    const audited = applyEvidenceAudit(available, [embargo])
    expect(audited[0]?.availableAt).toBeUndefined()
    expect(audited[0]?.announcedAt).toBeUndefined()
    expect(audited[0]?.scheduledAt).toBe(time)
    expect(applyEvidenceAudit(audited, [embargo])).toEqual(audited)
    expect(temporalQuality(audited)).toMatchObject({ availableAt: 0, officialEmbargo: 1, macroSurpriseEligible: 0 })
    expect(() => applyEvidenceAudit(audited, [{ ...embargo, availableAt: time }])).toThrow('Unsupported availableAt')
  })

  it('Eastern 日历按发布日适用的冬令时或夏令时转换', () => {
    expect(easternTime('2026-03-06', 8, 30)).toBe('2026-03-06T13:30:00.000Z')
    expect(easternTime('2026-03-09', 8, 30)).toBe('2026-03-09T12:30:00.000Z')
    expect(easternTime('2026-11-02', 8, 30)).toBe('2026-11-02T13:30:00.000Z')
  })

  it('ICS 日历即使时间已经过去也只支持计划或有证据的取消', () => {
    const ical = 'BEGIN:VEVENT\nUID:123\nSUMMARY:Consumer Price Index for November 2026\nDTSTART;TZID=America/New_York:20261210T083000\nSTATUS:CANCELLED\nEND:VEVENT'
    expect(blsEvents(ical)[0]).toMatchObject({ status: 'cancelled', identity: '2026-11', scheduledAt: '2026-12-10T13:30:00.000Z' })
    expect(blsEvents(ical.replace('STATUS:CANCELLED', 'STATUS:CONFIRMED'))[0]?.status).toBe('scheduled')
  })

  it('更名、补充来源、延期、正常发布及补充修订共用一个身份', () => {
    const inserted = mergeEvents([], [scheduled], now).events
    const postponed = mergeEvents(inserted, [{ ...scheduled, titleEn: 'Updated CPI release',
      date: '2026-12-11', scheduledAt: '2026-12-11T13:30:00Z' }], now).events
    expect(postponed).toMatchObject([{ id: 'us-cpi:2026-11', status: 'postponed', revision: 2,
      firstSeenAt: now, firstScheduledDate: '2026-12-10', firstScheduledAt: '2026-12-10T13:30:00Z' }])
    const announced: InputEvent = { ...scheduled, date: '2026-12-11', scheduledAt: '2026-12-11T13:30:00Z',
      status: 'occurred', occurredAt: '2026-12-11T13:30:00Z', curator: 'signal-editorial',
      evidence: [{ source: 'bls', url: 'https://www.bls.gov/news.release/cpi.htm', upstreamId: 'press-cpi' }],
      values: [{ key: 'cpi', value: .4, unit: '%', vintage: 'as-released' }] }
    const occurred = mergeEvents(postponed, [announced], '2026-12-11T14:00:00Z').events
    expect(occurred).toHaveLength(1)
    expect(occurred[0]?.evidence).toHaveLength(2)
    expect(occurred).toMatchObject([{ status: 'occurred', revision: 3, isBackfilled: false }])
    expect(mergeEvents(occurred, [scheduled], '2026-12-12T00:00:00Z').events).toEqual(occurred)
    const revised = mergeEvents(occurred, [{ ...announced, values: [{ key: 'cpi', value: .5, unit: '%', vintage: 'revised' }] }],
      '2026-12-12T00:00:00Z').events
    expect(revised).toMatchObject([{ status: 'occurred', revision: 4, values: [{ value: .5, vintage: 'revised' }] }])
  })

  it('拒绝未经审计的 URL、混淆的日期和时间标记', () => {
    expect(() => validateEvent({ ...scheduled, occurredAt: '2026-12-10T00:00:00Z' })).toThrow()
    expect(() => validateEvent({ ...scheduled, date: '2026-02-30' })).toThrow()
    expect(() => validateEvent({ ...scheduled, evidence: [{ source: 'bls', url: 'https://example.com', upstreamId: 'x' }] })).toThrow()
  })
})

describe('事件开放数据', () => {
  it('只有采集状态变化时更新质量报告并保留已确认的发布证据', () => {
    const dir = mkdtempSync(join(tmpdir(), 'signal-events-'))
    try {
      const first = publishEvents({ outRoot: dir, checkedAt: now, incoming: [scheduled], checks: [] })
      const table = join(dir, 'btc/dwd_btc_major_events')
      const publishedAt = '2026-12-02T14:00:00Z'
      const publicationEvidence = 'https://github.com/slowmoonship/signal/actions/runs/123/job/456'
      const confirmed = { ...first.manifest, baseline: { ...first.manifest.baseline, publishedAt, publicationEvidence },
        latest: { ...first.manifest.latest, publishedAt, publicationEvidence } }
      writeFileSync(join(table, 'manifest.json'), JSON.stringify(confirmed))
      const checkedAt = '2026-12-03T13:00:00Z'
      const result = publishEvents({ outRoot: dir, checkedAt, incoming: [], checks: [
        { id: 'bls', label: 'BLS', status: 'unavailable', rows: 0, httpStatus: 403, detail: 'HTTP 403' },
      ] })
      expect(result.changes).toEqual({ inserts: 0, revisions: 0 })
      expect(result.manifest.deltas).toEqual([])
      expect(result.manifest.baseline).toEqual(confirmed.baseline)
      expect(result.manifest.latest).toMatchObject({ publishedAt, publicationEvidence,
        files: { csv: confirmed.latest.files.csv, parquet: confirmed.latest.files.parquet } })
      expect(JSON.parse(readFileSync(join(table, 'lineage.json'), 'utf8'))).toMatchObject({ publishedAt, publicationEvidence })
      expect(JSON.parse(readFileSync(join(table, 'quality.json'), 'utf8'))).toMatchObject({
        checkedAt, checks: [{ id: 'bls', status: 'unavailable', httpStatus: 403 }],
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('来源失败后保留历史，取消和移期通过增量按主键精确重建', () => {
    const dir = mkdtempSync(join(tmpdir(), 'signal-events-'))
    try {
      const first = publishEvents({ outRoot: dir, checkedAt: now, incoming: [scheduled], checks: [] })
      expect(first.manifest.deltas).toHaveLength(0)
      expect(first.manifest.baseline.publishedAt).toBeNull()
      const outcome = { id: 'bls', label: 'BLS', status: 'unavailable' as const, rows: 0, detail: 'HTTP 403' }
      const second = publishEvents({ outRoot: dir, checkedAt: '2026-12-03T12:00:00Z', incoming: [], checks: [outcome] })
      expect(second.manifest.latest.rowCount).toBe(1)
      expect(second.manifest.deltas).toHaveLength(0)
      const third = publishEvents({ outRoot: dir, checkedAt: '2026-12-04T12:00:00Z', checks: [], incoming: [{
        ...scheduled, date: '2026-12-11', scheduledAt: '2026-12-11T13:30:00Z', status: 'cancelled', curator: 'signal-editorial',
      }] })
      expect(third.manifest.deltas).toHaveLength(1)
      expect(third.manifest.baseline.sha256).toEqual(first.manifest.baseline.sha256)
      expect(third.manifest.latest.publishedAt).toBeNull()
      const table = join(dir, 'btc/dwd_btc_major_events')
      const reconstructed = reconstructTable(table, third.manifest)
      expect(sha256(reconstructed.csv)).toBe(third.manifest.latest.files.csv.sha256)
      expect(sha256(reconstructed.parquet)).toBe(third.manifest.latest.files.parquet.sha256)
      expect(reconstructed.csv).toBe(readFileSync(join(table, 'full.csv'), 'utf8'))
      expect(loadCurrentRows(table, ['event_id']).map(eventFromRow)).toMatchObject([
        { date: '2026-12-11', firstScheduledDate: '2026-12-10', status: 'cancelled', revision: 2 },
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('一个来源失败或返回空不吞掉另一来源的有效数据', async () => {
    const result = await collectEvents('/does-not-exist', now, async (url) => {
      if (url.includes('federalreserve.gov')) return '<a id="1">2026 FOMC Meetings</a><div class="row fomc-meeting"><div class="fomc-meeting__month">December</div><div class="fomc-meeting__date">8-9</div>'
      if (url.includes('bls.gov')) throw new Error('HTTP 403')
      return ''
    })
    expect(result[0]?.events).toHaveLength(1)
    expect(result.slice(1).map(({ check }) => check.status)).toEqual(['unavailable', 'unavailable', 'unavailable'])
  })
})
