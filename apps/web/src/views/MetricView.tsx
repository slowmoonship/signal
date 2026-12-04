/**
 * 指标详情页视图：解释 · 计算逻辑 · 来源 · 历史曲线 · 新鲜度。
 *
 * 所有内容都来自 `packages/metrics` 的定义对象加磁盘上的快照，
 * 页面层不新增任何关于指标的知识（CLAUDE.md §架构边界）。
 *
 * 这是一个**视图**而不是路由：`/metrics/<id>` 是规范地址，
 * `/zh/metrics/<id>` 是同一页面的历史别名（ADR-021），两者渲染同一份内容。
 */

import Link from 'next/link'
import { notFound } from 'next/navigation'

import {
  buildDetailChart,
  countWindowSamples,
  detailChartParents,
  FEATURE_SPEC_BY_ID,
  formatSignedPercent,
  formatValue,
  historyRankText,
  latestChange,
  latestKnown,
  MISSING,
  readingAsStatus,
  registry,
  SITE_LOCALE,
  SPARKLINE_PRICE_METRIC_ID,
  STATUS_SPEC_BY_METRIC,
  statusBasis,
  type SeriesPoint,
} from '@slowmoonship/metrics'

import { MetricChart } from '@/components/MetricChart'
import { PriceHistory } from '@/components/PriceHistory'
import { OverlayChart } from '@/components/OverlayChart'
import { StatusPill } from '@/components/StatusPill'
import {
  Block,
  Coverage,
  Distribution,
  Freshness,
  HistoryNote,
  SourceList,
  Warnings,
} from '@/components/MetricDetails'
import { StrategyNote } from '@/components/StrategyNote'
import { loadMetric } from '@/data/load'
import { siteRead } from '@/data/read'
import { getDictionary } from '@/i18n/dictionaries'
import { formatUtcDateTime, formatUtcDay } from '@/lib/format-time'
import { LivePrice, type PricePoint } from '@/quotes/LivePrice'
import { ShareButton } from '@/share/ShareButton'
import { buildMetricShareCard } from '@/share/model'

/** 变化列的默认窗口；定义可用 changeWindowDays 覆盖，或置 null 关闭 */
const CHANGE_WINDOW_DAYS = 7

export function MetricView({ id }: { readonly id: string }) {
  const locale = SITE_LOCALE
  if (!registry.has(id)) notFound()

  const def = registry.get(id)
  const t = getDictionary()
  const result = loadMetric(def.id)
  const nowMs = Date.now()

  const points = result.ok ? result.value.points : null
  const drawable = points?.some((point) => point.value !== null) ? points : null
  const latest = drawable ? latestKnown(drawable) : null
  const windowDays = def.changeWindowDays === undefined ? CHANGE_WINDOW_DAYS : def.changeWindowDays
  const change = points && windowDays !== null ? latestChange(points, windowDays) : null
  const value = latest ? formatValue(latest.value, def.format, locale) : null
  const overlay = detailOverlay(def.id, drawable, locale)
  const { features, statuses, readings } = siteRead()
  const reading = readings.get(def.id)
  const legacy = reading ? undefined : statuses.get(def.id)
  const pill = reading ? readingAsStatus(reading) : legacy
  const spec = STATUS_SPEC_BY_METRIC.get(def.id)
  const feature = spec ? features[spec.featureId] : undefined
  const basis = reading
    ? reading.basis[locale]
    : legacy
      ? statusBasis(legacy, feature && feature.ok ? feature.value : undefined, locale)
      : null
  const featureSpec = feature && feature.ok ? FEATURE_SPEC_BY_ID[feature.value.id] : undefined
  const rank =
    reading && feature && feature.ok && featureSpec
      ? historyRankText(
          feature.value,
          countWindowSamples(points, featureSpec.historyDays, feature.value.asOf),
          reading.basisKind,
        )
      : null
  const isPrice = def.id === SPARKLINE_PRICE_METRIC_ID
  const share = buildMetricShareCard(def.id)
  const premiumResult = isPrice ? loadMetric('btc-realized-premium') : null
  const dailyPremium = premiumResult?.ok ? latestKnown(premiumResult.value.points) : null
  const premiumPrice = dailyPremium ? points?.find((point) => point.ts === dailyPremium.ts) : null

  return (
    // 叠加图需要比一段正文更宽。文字块自己仍收在 max-w-prose 里。
    <article className={overlay ? 'max-w-4xl' : 'max-w-prose'}>
      <Link href="/" className="text-xs text-ink-muted hover:text-ink hover:underline">
        ← {t.backToIndex}
      </Link>

      <header className="mt-6 max-w-prose bg-surface px-4 py-4">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-widest text-ink-subtle">
            {t.categories[def.category]}
          </p>
          {share ? <ShareButton card={share} label={t.share} /> : null}
        </div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{def.name[locale]}</h1>
        {pill && basis ? (
          <p className="mt-3 flex items-center gap-3">
            <StatusPill status={pill} locale={locale} />
            <span className="font-mono text-xs text-ink-subtle">{isPrice && reading?.ok ? `日频判定 · ${formatUtcDay(reading.asOf)} UTC · ` : ''}{basis}</span>
          </p>
        ) : null}

        {isPrice ? (
          <LivePrice cost={estimateParent('btc-realized-price', Number.MIN_VALUE)} holdings={estimateParent('strategy-btc-holdings')} />
        ) : null}
        {isPrice ? <p className="mt-5 text-xs text-ink-muted">Coin Metrics 日均参考价</p> : null}
        <p className={`${isPrice ? 'mt-1' : 'mt-6'} font-mono text-2xl tabular-nums break-words sm:text-3xl`}>
          {value ?? MISSING}
          {windowDays !== null ? (
            <span className="ml-4 align-middle font-mono text-sm text-ink-subtle">
              {change !== null ? (formatSignedPercent(change, locale) ?? MISSING) : MISSING}
              <span className="ml-1 text-xs">{t.changeWindow}</span>
            </span>
          ) : null}
        </p>
        {latest ? (
          <p className="mt-1 font-mono text-xs text-ink-subtle">
            {isPrice ? formatUtcDay(latest.ts) : formatUtcDateTime(new Date(latest.ts * 1000).toISOString())} UTC
          </p>
        ) : null}
        {dailyPremium ? (
          <p className="mt-2 font-mono text-xs text-ink-muted">
            <Link className="underline" href="/metrics/btc-realized-premium/">日频链上成本偏离</Link>
            {' '}{formatSignedPercent(dailyPremium.value, locale) ?? MISSING}（{formatUtcDay(dailyPremium.ts)} UTC
            {premiumPrice ? ` · 同日日均参考价 ${formatValue(premiumPrice.value, def.format, locale) ?? MISSING}` : ''}）
          </p>
        ) : null}
      </header>

      <StrategyNote id={def.id} model={result.ok ? result.value.model : undefined} />

      {result.ok && result.value.stale ? (
        /* stale 告警必须紧跟在大数值下面：新鲜度说明在页面更靠后的位置，
           而读者多半是只看那个大数字就走了。把提示留在原地才拦得住。 */
        <p className="mt-6 border border-rule-strong bg-surface px-3 py-2 text-xs text-ink-muted">
          <span className="font-mono">{t.stale}</span> — {t.staleExplanation}
        </p>
      ) : null}

      {result.ok && result.value.fixture === true ? (
        <p className="mt-6 border border-rule-strong bg-surface px-3 py-2 font-mono text-xs text-ink-muted">
          {t.fixtureBanner}
        </p>
      ) : null}

      {!result.ok ? (
        <p className="mt-8 text-sm text-ink-muted">
          {result.reason === 'invalid' ? `${t.invalidFile}（${result.detail ?? ''}）` : t.noDataHint}
        </p>
      ) : null}

      {overlay ? (
        <OverlayChart chart={overlay} locale={locale} />
      ) : isPrice && drawable ? (
        <PriceHistory def={{ id: def.id, category: def.category, format: def.format, name: def.name }}>
          <MetricChart def={def} locale={locale} points={drawable} />
        </PriceHistory>
      ) : drawable ? (
        <MetricChart def={def} locale={locale} points={drawable} />
      ) : null}

      <div className="max-w-prose bg-surface px-4 pb-4">
      {reading ? (
        <Block title={t.whyThisStatus}>
          <p>{reading.basis[locale]}</p>
          <p>{t.readingDisclaimer}</p>
        </Block>
      ) : null}

      {rank ? (
        <Block title={t.historyRank}>
          <p>{rank}</p>
        </Block>
      ) : null}

      <Coverage coverage={result.ok ? result.value.coverage : undefined} />

      <Distribution distribution={result.ok ? result.value.distribution : undefined} />

      <Block title={t.whatItMeasures}>
        <p>{def.description[locale]}</p>
      </Block>

      <Block title={t.howItIsCalculated}>
        <p>{def.methodology[locale]}</p>
      </Block>

      {def.limits ? (
        <Block title={t.limits}>
          <p>{def.limits[locale]}</p>
        </Block>
      ) : null}

      <Block title={t.dataSource}>
        <SourceList
          sources={result.ok ? result.value.sources : def.sources}
          isDerived={def.derivation !== undefined}
          computedLocally={def.computedLocally === true}
        />
      </Block>

      <Block title={t.history}>
        <HistoryNote locale={locale} def={def} />
      </Block>

      {result.ok ? (
        <Block title={`${t.updatedAt} / ${t.sourceTime}`}>
          <Freshness
            sourceTime={result.value.sourceTime}
            ingestedAt={result.value.ingestedAt}
            stale={result.value.stale}
            nowMs={nowMs}
          />
        </Block>
      ) : null}

      {result.ok && result.value.warnings.length > 0 ? (
        <div className="mt-8">
          <Warnings warnings={result.value.warnings} />
        </div>
      ) : null}
      </div>
    </article>
  )
}

/**
 * 有专用叠加图的指标在这里组装父序列。
 * 父文件读不出来就退回单线，而不是画出一条缺了一半的彩虹。
 */
function detailOverlay(
  metricId: string,
  points: readonly SeriesPoint[] | null,
  locale: typeof SITE_LOCALE,
) {
  if (!points) return null
  const series: Record<string, readonly SeriesPoint[]> = { [metricId]: points }
  for (const parent of detailChartParents(metricId)) {
    const loaded = loadMetric(parent)
    if (!loaded.ok) return null
    series[parent] = loaded.value.points
  }
  return buildDetailChart(metricId, series, locale)
}

function estimateParent(id: string, minimum = 0): PricePoint | null {
  const loaded = loadMetric(id)
  if (!loaded.ok) return null
  const { points, model } = loaded.value
  const point = latestKnown(points.filter(({ value }) => value !== null && Number.isFinite(value) && value >= minimum))
  if (!point || point.value === null) return null
  const filedOn = model?.kind === 'disclosure' && model.holdings === point.value ? model.filedOn : undefined
  return { value: point.value, ts: point.ts, filedOn }
}
