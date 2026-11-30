#!/usr/bin/env tsx
/**
 * 开放数据导出。
 *
 * 只读已经发布的 JSON，不再请求上游。父序列若还没有文件，对应列会记为未开放。
 */

import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { exportDwdBtcDaily } from './export-dwd.js'
import { exportBtcMarketFeaturesDaily } from './export-features.js'
import { exportBtcIndicatorsDaily } from './export-indicators.js'
import { exportBtcSnapshotDaily } from './export-snapshot.js'
import { sha256 } from './hash.js'
import { ensureGeneratedFull, materializeTree, patchLineage } from './materialize.js'
import { pretty } from './hash.js'

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 8; i += 1) {
    const pkg = join(dir, 'package.json')
    if (existsSync(pkg)) {
      const parsed: unknown = JSON.parse(readFileSync(pkg, 'utf8'))
      if (typeof parsed === 'object' && parsed !== null && 'workspaces' in parsed) return dir
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
}

function flag(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

const root = repoRoot()
const args = process.argv.slice(2)
const command = args[0] ?? 'export'
if (command !== 'export' && command !== 'materialize' && command !== 'confirm-publication') {
  console.error('用法：tsx src/cli.ts export|materialize|confirm-publication [--dataset 表名] [--release-date YYYY-MM-DD] [--generated-at ISO] [--publish] [--confirm-publication] [--published-at ISO]')
  process.exit(1)
}

if (command === 'materialize') {
  const count = materializeTree(flag(args, '--out') ?? join(root, 'datasets'))
  console.log(`已生成 ${count} 张表的全量 CSV 与 Parquet`)
  process.exit(0)
}

const generatedAt = flag(args, '--generated-at') ?? new Date().toISOString()
const explicitPublishedAt = flag(args, '--published-at')
const confirmPublication = args.includes('--confirm-publication')
const establishBaseline = args.includes('--establish-baseline')
const publishedAt = args.includes('--publish') || explicitPublishedAt !== undefined || confirmPublication ? (explicitPublishedAt ?? generatedAt) : null
const releaseDate = flag(args, '--release-date') ?? (publishedAt ?? generatedAt).slice(0, 10)
const dataDir = flag(args, '--data') ?? join(root, 'public/data')
const outRoot = flag(args, '--out') ?? join(root, 'datasets')
const only = flag(args, '--dataset')

function inputBatchId(dir: string): string {
  const lines: string[] = []
  const files = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.json')).sort() : []
  for (const name of files) lines.push(`${name} ${sha256(readFileSync(join(dir, name)))}`)
  const sources = join(dir, 'sources')
  if (existsSync(sources)) {
    for (const name of readdirSync(sources).filter((item) => item.endsWith('.json')).sort()) {
      lines.push(`sources/${name} ${sha256(readFileSync(join(sources, name)))}`)
    }
  }
  return sha256(lines.join('\n'))
}

if (command === 'confirm-publication') {
  const when = explicitPublishedAt ?? new Date().toISOString()
  const names = ['dwd_btc_daily', 'dwd_btc_snapshot_daily', 'dws_btc_indicators_daily', 'dws_btc_market_features_daily']
  const rawIds = names.map((name) => {
    const file = join(outRoot, 'btc', name, 'manifest.json')
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { inputBatch?: { id?: string } | null; baseline?: { publishedAt?: string | null } }
    return { name, id: parsed.inputBatch?.id ?? null, publishedAt: parsed.baseline?.publishedAt ?? null }
  })
  const distinct = new Set(rawIds.map((item) => item.id))
  if (rawIds.some((item) => item.id === null) || distinct.size !== 1) {
    console.error('四张表还没有同一个可核验的输入批次，拒绝写入 publishedAt。')
    for (const item of rawIds) console.error(`${item.name} inputBatch=${item.id ?? '空'}`)
    process.exit(1)
  }
  let changed = 0
  for (const item of rawIds) {
    const dir = join(outRoot, 'btc', item.name)
    ensureGeneratedFull(dir)
    if (item.publishedAt !== null) continue
    const file = join(dir, 'manifest.json')
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
      baseline: { publishedAt: string | null }
      latest: { publishedAt: string | null }
    }
    parsed.baseline.publishedAt = when
    parsed.latest.publishedAt = parsed.latest.publishedAt ?? when
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, pretty(parsed))
    renameSync(tmp, file)
    patchLineage(dir, { publishedAt: parsed.latest.publishedAt })
    changed += 1
  }
  const catalogPath = join(outRoot, 'catalog.json')
  const catalog = JSON.parse(readFileSync(catalogPath, 'utf8')) as { datasets?: { id?: string; publishedAt?: string | null }[] }
  for (const item of catalog.datasets ?? []) {
    if (typeof item.id === 'string' && names.includes(item.id) && item.publishedAt == null) item.publishedAt = when
  }
  const catalogTmp = `${catalogPath}.${process.pid}.tmp`
  writeFileSync(catalogTmp, pretty(catalog))
  renameSync(catalogTmp, catalogPath)
  console.log(changed === 0 ? 'publishedAt 已经写过，没有改基线字节' : `已记录 publishedAt ${when}`)
  process.exit(0)
}

const common = {
  dataDir,
  outRoot,
  releaseDate,
  generatedAt,
  publishedAt,
  confirmPublication,
  establishBaseline,
  inputBatchId: inputBatchId(dataDir),
}

const jobs: readonly { id: string; run: () => { rows: number; columns: readonly string[] } }[] = [
  {
    id: 'dwd_btc_daily',
    run: () => {
      const result = exportDwdBtcDaily(common)
      return { rows: result.rows, columns: result.columns }
    },
  },
  { id: 'dwd_btc_snapshot_daily', run: () => exportBtcSnapshotDaily(common) },
  { id: 'dws_btc_indicators_daily', run: () => exportBtcIndicatorsDaily(common) },
  {
    id: 'dws_btc_market_features_daily',
    run: () =>
      exportBtcMarketFeaturesDaily({
        ...common,
        onProgress: (done, total) => {
          if (done === total || done % 500 === 0) console.log(`  特征进度 ${done}/${total}`)
        },
      }),
  },
]

let failed = 0
for (const job of jobs) {
  if (only !== undefined && only !== job.id) continue
  const started = Date.now()
  try {
    const result = job.run()
    console.log(`${job.id} ${result.rows} 行，${result.columns.length + 1} 列，${Date.now() - started} ms`)
  } catch (error) {
    failed += 1
    console.error(`${job.id} 失败，已有产物保持不变`)
    console.error(error instanceof Error ? error.message : '未知错误')
  }
}
console.log(confirmPublication ? `confirm publishedAt ${publishedAt}` : '未确认发布。尚未盖章的基线保持 publishedAt 为空；已经确认过的表才会给新增量写 publishedAt。')
console.log(`generatedAt ${generatedAt}`)
if (only !== undefined && !jobs.some((job) => job.id === only)) {
  console.error(`未知数据集 ${only}`)
  process.exit(1)
}
if (failed > 0) process.exit(1)
