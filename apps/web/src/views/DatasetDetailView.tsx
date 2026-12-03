import Link from 'next/link'

import { linksFor, type DatasetDetail } from '@/data/open-data'
import { EVENT_TABLE } from '@/lib/events'
import { formatUtcDateTime } from '@/lib/format-time'

export function DatasetDetailView({ detail }: { detail: DatasetDetail }) {
  const { card } = detail
  const links = linksFor(card)
  return (
    <div>
      <p className="text-sm">
        <Link href="/datasets" className="text-ink-muted hover:text-ink hover:underline">
          数据集
        </Link>
      </p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">{card.nameZh}</h1>
      <p className="mt-1 font-mono text-xs text-ink-subtle">{card.table}</p>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">{card.summaryZh}</p>
      <dl className="mt-4 grid grid-cols-1 gap-y-1 font-mono text-xs text-ink-subtle">
        <div>
          实际发布时间 {card.publishedAt ? `${formatUtcDateTime(card.publishedAt)} UTC` : card.status === 'candidate' ? '候选发布 · 待确认' : '本批次等待公开确认'}
        </div>
        <div>本地生成时间 {formatUtcDateTime(card.generatedAt)} UTC</div>
        <div>
          历史覆盖 {card.coverage.start && card.coverage.end ? `${card.coverage.start} – ${card.coverage.end}` : '—'}
        </div>
      </dl>
      {card.id === EVENT_TABLE ? <Link href="/events/" className="mt-3 inline-block text-sm underline">查看 BTC 事件时间轴</Link> : null}
      <ul className="mt-4 flex flex-col gap-1 text-sm">
        {links.map((link) => (
          <li key={link.href}>
            <a href={link.href} className="text-ink hover:underline">
              {link.label}
            </a>
          </li>
        ))}
      </ul>
      <h2 className="mt-10 text-lg font-semibold">字段</h2>
      <div className="mt-2 divide-y divide-rule border-y border-rule">
        {detail.fields.map((field) => {
          const quality = detail.quality.get(field.name)
          return (
            <section key={field.name} className="py-4">
              <h3 className="font-mono text-sm font-medium">{field.name}</h3>
              <p className="mt-2 text-sm leading-6 text-ink">{field.noteZh}</p>
              <p className="mt-2 text-sm leading-6 text-ink-muted">{field.methodologyZh}</p>
              <dl className="mt-3 grid grid-cols-1 gap-y-1 font-mono text-xs text-ink-subtle">
                <div>类型 {field.logicalType} · 存储 {field.logicalType === 'string' || field.logicalType === 'text' || field.name === 'dt' ? 'string' : 'double'} · 单位 {field.unit ?? '—'}</div>
                <div>聚合 {field.aggregation ?? '—'} · 窗口 {field.window ?? '—'}</div>
                <div className="break-all">来源 {field.sourceZh}</div>
                <div>
                  许可{' '}
                  <a href={field.licenseUrl} className="hover:underline">
                    {field.licenseName}
                  </a>
                </div>
                <div>
                  有效 {quality?.observations.toLocaleString('zh-CN') ?? '—'} · 空值 {quality?.nulls.toLocaleString('zh-CN') ?? '—'} ·
                  零值 {quality?.zeros.toLocaleString('zh-CN') ?? '—'}
                </div>
                <div>
                  覆盖不足 {quality?.coverageDays.toLocaleString('zh-CN') ?? '—'} · 区间内缺失{' '}
                  {quality?.internalMissing.toLocaleString('zh-CN') ?? '—'} · 较表内最新日期滞后{' '}
                  {quality?.lagDays.toLocaleString('zh-CN') ?? '—'}
                </div>
                {(quality?.notes ?? []).map((note) => (
                  <div key={note}>{note}</div>
                ))}
                <div>
                  {quality?.firstDt ?? '—'} – {quality?.lastDt ?? '—'}
                  {quality?.ingestedAt ? ` · 采集 ${formatUtcDateTime(quality.ingestedAt)} UTC` : ' · 采集时间未恢复'}
                  {quality?.stale ? ' · 待更新' : ''}
                </div>
              </dl>
            </section>
          )
        })}
      </div>
      <h2 className="mt-10 text-lg font-semibold">样本</h2>
      <p className="mt-2 text-sm text-ink-muted">空值写成 NULL。0 只在上游的值确实是 0 时出现。</p>
      <div className="mt-3 divide-y divide-rule border-y border-rule">
        {detail.sample.map((row, index) => (
          <div key={`${row.dt}-${index}`} className="py-4">
            <p className="font-mono text-sm">{row.dt}</p>
            <dl className="mt-2 grid grid-cols-1 gap-y-1">
              {detail.fields.map((field) => (
                <div key={field.name} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] gap-3 text-sm">
                  <dt className="font-mono text-xs text-ink-subtle">{field.name}</dt>
                  <dd className="font-mono break-all">{row.values[field.name] ?? 'NULL'}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      <h2 className="mt-10 text-lg font-semibold">本版本不纳入</h2>
      <ul className="mt-2 divide-y divide-rule border-y border-rule text-sm leading-6 text-ink-muted">
        {detail.excluded.map((item) => (
          <li key={item} className="py-2">
            {item}
          </li>
        ))}
      </ul>
    </div>
  )
}
