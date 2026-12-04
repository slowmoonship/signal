#!/usr/bin/env tsx
/**
 * 开放数据导出。
 *
 * 只读已经发布的 JSON，不再请求上游。父序列若还没有文件，对应列会记为未开放。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { exportDwdBtcDaily } from './export-dwd.js'
import { exportBtcMarketFeaturesDaily } from './export-features.js'
import { exportBtcIndicatorsDaily } from './export-indicators.js'
import { exportBtcDcaAnalysis } from './export-dca.js'
import { exportBtcMetricStatus } from './export-metric-status.js'
import { exportBtcMarketAnalysis } from './export-market-analysis.js'
import { exportBtcSnapshotDaily } from './export-snapshot.js'
import { exportEvents, writeEventIndex } from './events/export.js'
import { EVENT_DATASET } from './events/model.js'
import { writeGovernance } from './governance.js'
import { sha256 } from './hash.js'
import { materializeTree } from './materialize.js'
import { confirmPublication } from './confirm.js'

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
  console.error('用法：tsx src/cli.ts export|materialize|confirm-publication [--dataset 表名] [--release-date YYYY-MM-DD] [--generated-at ISO] [--published-at ISO --evidence ACTIONS_URL]')
  process.exit(1)
}

if (command === 'materialize') {
  const output = flag(args, '--out') ?? join(root, 'datasets')
  const count = materializeTree(output)
  writeGovernance(output)
  writeEventIndex(output)
  console.log(`已生成 ${count} 张表的全量 CSV 与 Parquet`)
  process.exit(0)
}

const generatedAt = flag(args, '--generated-at') ?? new Date().toISOString()
const explicitPublishedAt = flag(args, '--published-at')
const establishBaseline = args.includes('--establish-baseline')
const releaseDate = flag(args, '--release-date') ?? generatedAt.slice(0, 10)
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
  const changed = await confirmPublication(outRoot, explicitPublishedAt ?? '', flag(args, '--evidence') ?? '', only)
  console.log(`已确认 ${changed} 张表的公开批次`)
  process.exit(0)
}

if (only === EVENT_DATASET) {
  const started = Date.now()
  const archivePaths = args.flatMap((arg, i) => {
    if (arg !== '--archive') return []
    const path = args[i + 1]
    if (!path || path.startsWith('--')) throw new Error('--archive requires a validated local events JSON path')
    return [resolve(root, path)]
  })
  const evidenceAudit = flag(args, '--evidence-audit')
  const { manifest, checks, changes } = await exportEvents({
    dataDir, outRoot, curatedPath: join(root, 'data/events/curated.json'), checkedAt: generatedAt, establishBaseline, archivePaths,
    ...(evidenceAudit ? { evidencePath: resolve(root, evidenceAudit) } : {}),
  })
  console.log(`${EVENT_DATASET} ${manifest.latest.rowCount} 行，${manifest.latest.columnCount} 列，${Date.now() - started} ms`)
  console.log(JSON.stringify({ checkedAt: generatedAt, checks, changes, dataCutoff: manifest.dataCutoff }))
  process.exit(0)
}

const productionRunId = process.env['GITHUB_RUN_ID']
const productionStartedAt = process.env['SIGNAL_PRODUCTION_SINCE']
const production = process.env['GITHUB_ACTIONS'] === 'true'
  && process.env['GITHUB_REPOSITORY'] === 'slowmoonship/signal'
  && process.env['GITHUB_REF'] === 'refs/heads/main'
  && ['--data', '--out', '--generated-at', '--release-date'].every((name) => flag(args, name) === undefined)
  && productionRunId && /^\d+$/.test(productionRunId)
  && productionStartedAt && Number.isFinite(Date.parse(productionStartedAt))
  ? { id: productionRunId, startedAt: productionStartedAt }
  : undefined

const common = {
  dataDir,
  outRoot,
  releaseDate,
  generatedAt,
  publishedAt: null,
  establishBaseline,
  inputBatchId: inputBatchId(dataDir),
  production,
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
  { id: 'ads_btc_market_analysis_daily', run: () => exportBtcMarketAnalysis(common) },
  { id: 'ads_btc_metric_status_daily', run: () => exportBtcMetricStatus(common) },
  { id: 'ads_btc_dca_analysis_daily', run: () => exportBtcDcaAnalysis(common) },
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
console.log('本次生成的批次等待公开确认。')
console.log(`generatedAt ${generatedAt}`)
if (only !== undefined && !jobs.some((job) => job.id === only)) {
  console.error(`未知数据集 ${only}`)
  process.exit(1)
}
if (failed > 0) process.exit(1)
