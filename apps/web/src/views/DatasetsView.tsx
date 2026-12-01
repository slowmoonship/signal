import Link from 'next/link'

import { linksFor, type DatasetCard, type PublishedDataset } from '@/data/open-data'
import { getDictionary } from '@/i18n/dictionaries'
import { formatUtcDateTime } from '@/lib/format-time'
import { PRODUCT_VERSION } from '@/lib/product-version'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function DatasetsView({ catalog }: { catalog: readonly DatasetCard[] }) {
  const t = getDictionary()
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">{t.datasetsTitle}</h1>
      <p className="mt-1 font-mono text-xs text-ink-muted">{`Signal V${PRODUCT_VERSION}`}</p>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">{t.datasetsIntro}</p>
      <nav className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label="数据集帮助">
        <Link href="/datasets/governance/" className="underline">数据质量与血缘</Link>
        <Link href="/datasets/research/" className="underline">研究示例</Link>
      </nav>
      <div className="mt-8 divide-y divide-rule border-y border-rule">
        {catalog.map((item) =>
          item.status !== 'planned' ? <PublishedRow key={item.id} item={item} /> : <PlannedRow key={item.id} item={item} />,
        )}
      </div>
    </div>
  )
}

function PublishedRow({ item }: { item: PublishedDataset }) {
  const links = linksFor(item)
  const coverage = item.coverage.start && item.coverage.end ? `${item.coverage.start} – ${item.coverage.end}` : '—'
  return (
    <article className="py-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold">
          <Link href={`/datasets/${item.id}`} className="hover:underline">
            {item.nameZh}
          </Link>
        </h2>
        <p className="font-mono text-xs text-ink-subtle">{item.table}</p>
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">{item.summaryZh}</p>
      <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
        <Fact label="颗粒度" value={item.grainZh} />
        <Fact label="历史覆盖" value={coverage} />
        <Fact label="记录数" value={item.rows.toLocaleString('zh-CN')} />
        <Fact label="列数" value={`${item.columns} 列，主键 ${item.primaryKey?.join(" + ") ?? "dt"}`} />
        <Fact
          label="实际发布时间"
          value={item.publishedAt ? `${formatUtcDateTime(item.publishedAt)} UTC` : item.status === 'candidate' ? '候选发布 · 待确认' : '本批次等待公开确认'}
        />
        <Fact label="本地生成时间" value={`${formatUtcDateTime(item.generatedAt)} UTC`} />
        <Fact label="更新频率" value={item.frequencyZh} />
        <Fact label="文件大小" value={`CSV ${formatBytes(item.bytes.csv)} · Parquet ${formatBytes(item.bytes.parquet)}`} />
        <Fact label="数据许可" value={item.license.summaryZh} />
      </dl>
      <ul className="mt-4 flex flex-col gap-1 text-sm">
        {links.map((link) => (
          <li key={link.href}>
            <a href={link.href} className="text-ink hover:underline">
              {link.label}
            </a>
          </li>
        ))}
      </ul>
      {item.deltas.length > 0 ? (
        <div className="mt-3">
          <p className="text-xs text-ink-subtle">更早的增量</p>
          <ul className="mt-1 flex flex-col gap-1 text-sm">
            {item.deltas.map((link) => (
              <li key={link.href}>
                <a href={link.href} className="font-mono text-ink hover:underline">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-3 text-sm text-ink-muted">
          {item.backfill
            ? '这是历史回填基线。上线之后才会按实际发布日保存增量，不会补造过去的每日包。'
            : '还没有可下载的每日增量。'}
        </p>
      )}
    </article>
  )
}

function PlannedRow({ item }: { item: Extract<DatasetCard, { status: 'planned' }> }) {
  return (
    <article className="py-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold text-ink">{item.nameZh}</h2>
        <p className="font-mono text-xs text-ink-subtle">{item.version}</p>
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">{item.summaryZh}</p>
      <p className="mt-3 text-sm text-ink-subtle">规划中</p>
    </article>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="font-mono text-xs text-ink-subtle">{label}</dt>
      <dd className="mt-1 text-sm break-words text-ink">{value}</dd>
    </div>
  )
}
