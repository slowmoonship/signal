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
  console.error('用法：tsx src/cli.ts export [--release-date YYYY-MM-DD] [--published-at ISO]')
  process.exit(1)
}

const publishedAt = flag(args, '--published-at') ?? new Date().toISOString()
const releaseDate = flag(args, '--release-date') ?? publishedAt.slice(0, 10)
const result = exportDwdBtcDaily({
  dataDir: flag(args, '--data') ?? join(root, 'public/data'),
  outRoot: flag(args, '--out') ?? join(root, 'datasets'),
  releaseDate,
  publishedAt,
})

console.log(
  `${result.status}：dwd_btc_daily ${result.rows} 行，${result.columns.length} 列` +
    (result.withheld.length > 0 ? `，未开放 ${result.withheld.map((column) => column.name).join(', ')}` : ''),
)
if (result.quality.issues.length > 0) {
  for (const issue of result.quality.issues) console.log(`  ! ${issue}`)
}
