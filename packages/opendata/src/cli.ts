#!/usr/bin/env tsx
/**
 * 开放数据导出。
 *
 * 只读已经发布的 JSON，不再请求上游。父序列若还没有文件，对应列会记为未开放。
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { exportDwdBtcDaily } from './export-dwd.js'
import { exportBtcMarketFeaturesDaily } from './export-features.js'
import { exportBtcIndicatorsDaily } from './export-indicators.js'
import { exportBtcSnapshotDaily } from './export-snapshot.js'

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
if (command !== 'export') {
  console.error('用法：tsx src/cli.ts export [--dataset 表名] [--release-date YYYY-MM-DD] [--generated-at ISO] [--publish] [--published-at ISO]')
  process.exit(1)
}

const generatedAt = flag(args, '--generated-at') ?? new Date().toISOString()
const explicitPublishedAt = flag(args, '--published-at')
const publishedAt = args.includes('--publish') || explicitPublishedAt !== undefined ? (explicitPublishedAt ?? generatedAt) : null
const releaseDate = flag(args, '--release-date') ?? (publishedAt ?? generatedAt).slice(0, 10)
const dataDir = flag(args, '--data') ?? join(root, 'public/data')
const outRoot = flag(args, '--out') ?? join(root, 'datasets')
const only = flag(args, '--dataset')
const common = { dataDir, outRoot, releaseDate, generatedAt, publishedAt }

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
console.log(publishedAt ? `publishedAt ${publishedAt}` : 'publishedAt 尚未正式发布')
console.log(`generatedAt ${generatedAt}`)
if (only !== undefined && !jobs.some((job) => job.id === only)) {
  console.error(`未知数据集 ${only}`)
  process.exit(1)
}
if (failed > 0) process.exit(1)
