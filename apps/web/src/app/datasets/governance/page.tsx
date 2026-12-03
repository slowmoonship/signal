import type { Metadata } from 'next'
import Link from 'next/link'

import { loadDatasetGovernance } from '@/data/open-data'
import { BASE_PATH } from '@/lib/base-path'
import { formatUtcDateTime } from '@/lib/format-time'

export const metadata: Metadata = {
  title: '数据质量与血缘 · Signal',
  description: '查看各 BTC 数据集的覆盖、版本、质量、许可和可确认的公开批次。',
  alternates: { canonical: `${BASE_PATH}/datasets/governance/` },
}

export default function Page() {
  const governance = loadDatasetGovernance()
  if (!governance) throw new Error('缺少构建生成的数据治理清单')
  return (
    <main>
      <Link href="/datasets/" className="text-sm text-ink-muted hover:underline">数据集目录</Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">数据质量与血缘</h1>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-ink-muted">
        七张指标研究表由实际快照和共享公式导出。BTC 大事件汇集官方日历与人工核实的事件。八张业务表的下载文件均可由基线与增量重建。
      </p>
      <ol className="my-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink">
        <li>上游数据与许可</li>
        <li>→ 指标快照与公式</li>
        <li>→ DWD / DWS / ADS</li>
        <li>→ 下载与增量</li>
      </ol>
      <a href={`${BASE_PATH}/datasets/governance.json`} className="text-sm underline">字段质量和血缘 JSON</a>
      <div className="mt-6 divide-y divide-rule border-y border-rule">
        {governance.datasets.map((table) => {
          const observed = table.modeCounts['observed'] ?? 0
          const retrospective = table.modeCounts['retrospective']
          const latest = table.deltas.at(-1)
          const base = `${BASE_PATH}/datasets/btc/${table.id}`
          const published = table.lastConfirmedAt ? `${formatUtcDateTime(table.lastConfirmedAt)} UTC` : '待正式发布'
          const quality = table.stale ? '来源待更新' : table.completeness === 'partial' ? '部分覆盖' : '见字段质量'
          return (
            <article key={table.id} className="py-5">
              <h2 className="text-lg font-semibold"><Link href={`/datasets/${table.id}/`} className="hover:underline">{table.nameZh}</Link></h2>
              <p className="mt-1 break-all font-mono text-xs text-ink-subtle">{table.id}</p>
              <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                <Fact label="质量" value={`${quality} · ${table.issueCount} 项质量提示`} />
                <Fact label="公开状态" value={table.status === 'candidate' ? '本地候选 · 待确认' : '已公开'} />
                <Fact label="数据截止" value={table.coverage.end ?? '—'} />
                <Fact label="生成时间" value={`${formatUtcDateTime(table.generatedAt)} UTC`} />
                <Fact label="最近确认的公开时间" value={published} />
                <Fact label="规模" value={`${table.rows.toLocaleString('zh-CN')} 行，${table.columns} 列`} />
                <Fact label="最新批次" value={`${table.latestBatch}${table.latestPublishedAt ? '' : ' · 待确认'}`} />
                <Fact label="历史修订" value={table.hasHistoricalChanges ? '有历史修订记录' : '暂无修订记录'} />
                {retrospective !== undefined ? <Fact label="记录模式" value={`历史重建 ${retrospective.toLocaleString('zh-CN')} · 生产快照 ${observed.toLocaleString('zh-CN')}`} /> : null}
                {table.restrictions.length > 0 ? <Fact label="限制" value={table.restrictions.join('、')} /> : null}
              </dl>
              {table.pointInTimeZh ? <p className="mt-3 text-sm leading-6 text-ink-muted">{table.pointInTimeZh}</p> : null}
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <li><a className="underline" href={`${base}/quality.json`}>字段质量</a></li>
                <li><a className="underline" href={`${base}/lineage.json`}>时间与血缘</a></li>
                <li><a className="underline" href={`${base}/LICENSE.md`}>许可</a></li>
                {latest ? <li><a className="underline" href={`${base}/${latest.manifestPath}`}>最新增量记录</a></li> : null}
              </ul>
            </article>
          )
        })}
      </div>
    </main>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-ink-muted">{label}</dt><dd className="break-words">{value}</dd></div>
}
