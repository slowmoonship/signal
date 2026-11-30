/**
 * 规划中的表不能带下载地址。
 * 点进去 404 比"还没做"更糟：读者会以为文件丢了。
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { linksFor, type PlannedDataset, type PublishedDataset } from '../src/data/open-data.js'

const here = dirname(fileURLToPath(import.meta.url))

const planned: PlannedDataset = {
  status: 'planned',
  id: 'V0.2.1',
  version: 'V0.2.1',
  nameZh: 'BTC 每日时点采样',
  summaryZh: '还没做。',
}

const published: PublishedDataset = {
  status: 'published',
  id: 'dwd_btc_daily',
  version: 'V0.2.0',
  nameZh: 'BTC 日频基础数据',
  nameEn: 'BTC daily fundamentals',
  table: 'dwd_btc_daily',
  summaryZh: '可下载。',
  grainZh: 'BTC 网络 × UTC 自然日',
  coverage: { start: '2010-07-18', end: '2026-11-23' },
  rows: 3,
  columns: 16,
  businessFields: 15,
  publishedAt: null,
  generatedAt: '2026-11-25T16:00:00.000Z',
  frequencyZh: '每日',
  bytes: { csv: 10, parquet: 20, latestDelta: null },
  license: { name: 'CC BY-NC 4.0', url: 'https://creativecommons.org/licenses/by-nc/4.0/', summaryZh: '非商业' },
  backfill: true,
  withheld: [],
  downloads: [{ label: '全量 CSV', href: '/signal/datasets/btc/dwd_btc_daily/full.csv' }],
  deltas: [],
}

describe('数据集下载', () => {
  it('规划中的条目没有链接', () => {
    expect(linksFor(planned)).toEqual([])
    const src = readFileSync(join(here, '../src/views/DatasetsView.tsx'), 'utf8')
    const plannedView = src.slice(src.indexOf('function PlannedRow'))
    expect(plannedView).not.toContain('href')
  })

  it('已发布的条目只返回清单里的地址', () => {
    expect(linksFor(published)).toEqual(published.downloads)
    expect(linksFor(published).every((link) => link.href.startsWith('/signal/datasets/'))).toBe(true)
  })
})
