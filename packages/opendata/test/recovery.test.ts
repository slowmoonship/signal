import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, it, vi } from 'vitest'

import { confirmPublication } from '../src/confirm.js'
import { ensureGeneratedFull, materializeTree } from '../src/materialize.js'
import { publishRelease, replaceDatasetDir } from '../src/publish.js'

const roots: string[] = []
afterEach(() => {
  vi.unstubAllGlobals()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const id = 'ads_recovery_test'
const dt = '2026-11-29'
const makeRoot = () => {
  const outRoot = mkdtempSync(join(tmpdir(), 'signal-recovery-'))
  roots.push(outRoot)
  return outRoot
}

function base(outRoot: string) {
  const rows = [
    { key: `${dt}|a`, dt, cells: { record_id: 'a', value: '0' } },
    { key: `${dt}|b`, dt, cells: { record_id: 'b', value: '22' } },
  ]
  return {
    outRoot, dataset: id, primaryKey: ['dt', 'record_id'],
    columns: ['record_id', 'value'], storage: { record_id: 'string' as const },
    rows, deleted: [], columnCount: 3, businessFieldCount: 2,
    schemaText: '{"fields":[{"name":"record_id","logicalType":"text"},{"name":"value","logicalType":"number"}]}',
    dictionaryText: 'Documentation', qualityText: '{}', licenseText: 'License', sampleText: '{}',
    releaseDate: '2026-11-30', generatedAt: '2026-11-30T10:00:00Z', publishedAt: null,
    noteZh: '测试', noteEn: 'Test',
    card: {
      id, version: 'test', nameZh: '测试', nameEn: 'Test', summaryZh: '测试', grainZh: '每日',
      frequencyZh: '每日', license: { name: 'Test', url: '', summaryZh: '测试' },
      coverage: { start: dt, end: dt }, withheld: [],
    },
  }
}

it('恢复中断后的有效目录，复原损坏全量，并按新表头和复合主键应用撤销', () => {
  const root = makeRoot()
  const original = base(root)
  publishRelease(original)
  const dir = join(root, 'btc', id)
  const baseline = readFileSync(join(dir, 'baseline/full.csv'))
  const [keep, deleted] = original.rows
  if (!keep || !deleted) throw new Error('测试数据缺失')
  const revised = {
    ...original, rows: [keep], deleted: [deleted], columns: ['record_id'],
    columnCount: 2, businessFieldCount: 1, schemaText: '{"fields":[{"name":"record_id","logicalType":"text"}]}',
  }
  const result = publishRelease(revised)
  expect(result.manifest.deltas).toHaveLength(1)
  expect(result.manifest.deltas[0]?.changes).toEqual({ start: dt, end: dt, inserts: 0, updates: 1 })
  expect(readFileSync(join(dir, 'baseline/full.csv'))).toEqual(baseline)
  writeFileSync(join(dir, 'full.csv'), 'partial write')
  renameSync(dir, `${dir}.prev`)
  expect(materializeTree(root)).toBe(1)
  expect(readFileSync(join(dir, 'full.csv'), 'utf8')).toBe(`dt,record_id\n${dt},a\n`)
  expect(publishRelease({ ...revised, deleted: [] }).status).toBe('unchanged')
  const delta = result.manifest.deltas[0]
  if (!delta) throw new Error('增量缺失')
  writeFileSync(join(dir, delta.path), 'damaged zip')
  rmSync(join(dir, 'full.csv'))
  expect(() => ensureGeneratedFull(dir)).toThrow('校验失败')
  expect(readFileSync(join(dir, 'baseline/full.csv'))).toEqual(baseline)
})

it('目录写入失败和确认请求失败时保留上一份有效文件', async () => {
  const root = makeRoot()
  publishRelease(base(root))
  const dir = join(root, 'btc', id)
  const catalogPath = join(root, 'catalog.json')
  const original = readFileSync(join(dir, 'manifest.json'))
  const catalog = readFileSync(catalogPath)
  const conflict = join(root, 'occupied')
  mkdirSync(conflict)
  expect(() => replaceDatasetDir(dir, new Map([['manifest.json', Buffer.from('{}')]]),
    { path: conflict, body: '{}' })).toThrow()
  expect(readFileSync(join(dir, 'manifest.json'))).toEqual(original)
  vi.stubGlobal('fetch', () => Promise.reject(new Error('test network unavailable')))
  await expect(confirmPublication(root, '2026-11-30T10:01:00Z', 'https://github.com/slowmoonship/signal/actions/runs/1')).rejects.toThrow('test network unavailable')
  expect(readFileSync(catalogPath)).toEqual(catalog)
  expect(readFileSync(join(dir, 'manifest.json'))).toEqual(original)
})
