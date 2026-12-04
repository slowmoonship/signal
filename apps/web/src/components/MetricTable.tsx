/**
 * 首页指标总表。
 *
 * 用真正的 `<table>` + `rowSpan`，而不是几个 div 拼出"看起来像合并单元格"的样子：
 * 分类合并是**语义**（同一个分类跨了这些行），不是装饰。读屏软件会把它读成
 * "分类：价格与市场"，而 div 拼出来的假合并只能被读成十七个互不相干的词。
 *
 * 列：分类 / 指标 / 当前值 / 7 日变化 / 当前状态 / 判定依据。
 *
 * **状态列与数据质量标记是两件事**（CLAUDE.md §首页）：
 * 状态列说的是"这个指标现在怎么样"，由 `packages/metrics` 的分位与方向算出；
 * 数据异常另有标记（待更新 / 历史不足 / 文件异常），挂在数值旁边。
 * 把两者混进同一列，读者就会把"抓取失败"读成"市场出事了"。
 *
 * **判定依据列不写死文案，也不写 Pxx。** 首页 18 行的状态和依据
 * 来自同一条 `interpretHome` 规则。百分位留在详情页，写成完整的句子。
 *
 * 可点击范围：**只有指标名称本身**。第一版不做整行可点。
 *
 * 上一版用"拉伸链接"（`<Link>` 上的 `after:absolute after:inset-0` 撑满整行）。
 * 那个做法在这里是错的：绝对定位的后代在表格行里的包含块并不可靠，
 * 在真实浏览器里 `<Link>` 的伪元素会盖住整张表甚至整页——
 * 结果是**点页面任意位置都会跳到最后一个指标（矿工收入）的详情页**，
 * 连右上角的语言切换都被它吃掉。表格是可点的这件事收益很小，
 * 而"点哪都跳走"的代价极大，所以这一版把点击面积收回指标名本身。
 *
 * 移动端不横向滚动（CLAUDE.md）：分类列在窄屏收起，
 * 判定依据列在中等屏宽收起，分组边界由组标题承担
 * ——标题本来就要给读屏软件用，视觉上顺便把组分开了。
 */

import Link from 'next/link'

import {
  formatSignedPercent,
  formatValue,
  latestChange,
  latestKnown,
  MISSING,
  SPARKLINE_PRICE_METRIC_ID,
  readingAsStatus,
  statusBasis,
  tableName,
  type FeatureTable,
  type HomeGroupKey,
  type HomeReading,
  type SiteLocale,
  type MetricDefinition,
  type MetricStatus,
  type PublishedMetric,
} from '@slowmoonship/metrics'

import type { LoadResult } from '@/data/load'
import { getDictionary } from '@/i18n/dictionaries'
import { homeTintFor } from '@/lib/categories'
import { formatUtcDay } from '@/lib/format-time'
import { LivePrice } from '@/quotes/LivePrice'
import { QUOTE_LICENSE, QUOTE_LICENSE_URL, QUOTE_METHOD_URL } from '@/quotes/provider'

import { StatusPill } from './StatusPill'

export type MetricGroup = Readonly<{
  key: HomeGroupKey
  metrics: readonly MetricDefinition[]
}>

export type MetricTableProps = {
  readonly groups: readonly MetricGroup[]
  readonly locale: SiteLocale
  /** metricId → 读取结果。`undefined` 表示该指标根本没登记进这次加载 */
  readonly data: ReadonlyMap<string, LoadResult<PublishedMetric> | undefined>
  readonly changeWindowFor: (def: MetricDefinition) => number | null
  /** metricId → 当前状态。算不出来的那几个会是 `ok: false`，页面显示"缺数据" */
  readonly statuses: ReadonlyMap<string, MetricStatus>
  /** 判定依据列要用的特征表 */
  readonly features: FeatureTable
  /** 首页精选行的状态与依据。有它时不再使用分位缩写。 */
  readonly readings: ReadonlyMap<string, HomeReading>
  /** 表格底部的「查看全部指标」。指标库自己不再放这一行。 */
  readonly catalogHref?: string
}

/**
 * 一行的可用性。
 *
 * 五态而不是两态，因为"没有这份文件"、"文件在但字段坏了"、"抓取失败但还留着旧快照"
 * 与"历史太短、算不出变化"对读者是四件完全不同的事。
 */
type Status = 'ok' | 'pending' | 'noData' | 'invalid' | 'shortHistory'

/**
 * 少于这个天数的历史就标"历史不足"。
 *
 * 日频指标 30 天是一年的十分之一，也刚好是分位标准化需要的最小样本量
 * （见 `packages/metrics` 的 `MIN_HISTORY_POINTS`）。低于它的指标
 * 既算不出有意义的"较 N 天前变化"，也做不了跨指标比较——
 * 免费源刚开始采集时正是这个样子，与其显示一个空的百分比，不如说清楚为什么空。
 */
const MIN_HISTORY_POINTS = 30

function statusOf(
  result: LoadResult<PublishedMetric> | undefined,
  metric: PublishedMetric | null,
  def: MetricDefinition,
): Status {
  if (!result) return 'noData'
  if (!result.ok) return result.reason === 'invalid' ? 'invalid' : 'noData'
  if (result.value.stale) return 'pending'
  // 披露类指标本来就不是每天一个点。三次简报不是「历史不足」。
  if (metric && def.category !== 'strategy' && nonNullCount(metric) < MIN_HISTORY_POINTS) return 'shortHistory'
  return 'ok'
}

function nonNullCount(metric: PublishedMetric): number {
  let n = 0
  for (const p of metric.points) if (p.value !== null) n += 1
  return n
}

export function MetricTable({
  groups,
  locale,
  data,
  changeWindowFor,
  statuses,
  features,
  readings,
  catalogHref,
}: MetricTableProps) {
  const t = getDictionary()

  return (
    /*
     * 外框 + 圆角由**外层容器**承担，表格本身不带边框。
     *
     * 为什么不能直接给 `<table>` 加 `border` + `rounded-lg`：
     * `border-collapse: collapse` 与 `border-radius` 不兼容——折叠模式下的
     * 圆角不会被绘制，浏览器只会给出一个直角的外框（这是 HTML 表格的老问题）。
     * 所以外框是一个普通 div，圆角由它裁剪（`overflow-hidden`），
     * 表格的语义与结构原样保留：一个真正的 `<table>` + `rowSpan`。
     *
     * 裁剪的代价：焦点环画在外侧的那一圈会被裁掉，因此窄屏下
     * 指标名列留了 4px 左边距（`pl-1 lg:pl-0`），刚好容下那圈焦点环。
     */
    <div className="overflow-hidden border border-rule bg-surface">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{t.index}</caption>
        {/* 宽屏下列宽按列定义，避免长数字把判定依据挤窄后再撑开。 */}
        <colgroup className="max-xl:hidden">
          <col className="w-24" />
          <col />
          <col className="w-36" />
          <col className="w-20" />
          <col className="w-24" />
          <col className="w-44" />
        </colgroup>
        <thead>
          <tr className="border-b border-rule-strong">
            {/* 列在窄屏收起时表头必须跟着一起收：表头数量与列数对不上时，
                读屏软件会把第 3 个表头念到第 2 列上。
                表头全部居中。竖线只画在列与列之间，最后一列不画，避免和外框叠成双线。
                判定依据列在 xl 以下隐藏，所以状态列的右边线也要到 xl 才出现。 */}
            <th scope="col" className="hidden w-24 border-r border-rule px-2 py-2 text-center align-middle font-medium text-ink-subtle lg:table-cell">
              {t.colCategory}
            </th>
            <th scope="col" className="border-r border-rule px-2 py-2 text-center align-middle font-medium text-ink-subtle">
              {t.colMetric}
            </th>
            <th scope="col" className="w-28 border-r border-rule px-2 py-2 text-center align-middle font-medium text-ink-subtle sm:w-36">
              {t.colValue}
            </th>
            <th scope="col" className="w-16 border-r border-rule px-2 py-2 text-center align-middle font-medium text-ink-subtle sm:w-20">
              {t.colChange}
            </th>
            <th scope="col" className="w-20 px-2 py-2 text-center align-middle font-medium text-ink-subtle xl:border-r xl:border-rule">
              {t.colStatus}
            </th>
            <th scope="col" className="hidden w-44 px-2 py-2 text-center align-middle font-medium text-ink-subtle xl:table-cell">
              {t.colBasis}
            </th>
          </tr>
        </thead>

        {groups.map((group) => (
          <tbody key={group.key} className={homeTintFor(group.key)}>
            {/* 组标题：宽屏下与分类列重复，收起；窄屏下靠它区分分组 */}
            <tr className="lg:hidden">
              <th
                scope="colgroup"
                colSpan={4}
                className="border-b border-rule-strong py-1.5 pl-1 text-left font-mono text-xs font-medium text-ink-muted uppercase tracking-widest"
              >
                {t.homeGroups[group.key]}
              </th>
            </tr>

            {group.metrics.map((def, index) => {
              const result = data.get(def.id)
              const metric = result?.ok === true ? result.value : null
              const status = statusOf(result, metric, def)
              const marketStatus = statuses.get(def.id)
              const reading = readings.get(def.id)
              const shown = reading ? readingAsStatus(reading) : marketStatus
              const isHomePrice = Boolean(catalogHref) && def.id === SPARKLINE_PRICE_METRIC_ID
              const dailyPrice = isHomePrice && metric ? latestKnown(metric.points) : null
              return (
                <tr
                  key={def.id}
                  // hover 用**半透明**的 ink 叠加，而不是不透明的 surface-sunken：
                  // 行背景会画在行组（tbody）背景之上，不透明的悬停底色会把
                  // 分类底色整片盖掉——鼠标扫过一组，同一组的行就先后"掉了色"，
                  // 分组边界在读者眼前闪一下就没了。半透明叠加则保留色相。
                  //
                  // 这里**不能**加 `relative`：表格行一旦成为定位容器，
                  // 任何绝对定位的后代（哪怕是别的单元格里链接的伪元素）
                  // 都可能以整张表为包含块，覆盖整页并吞掉所有点击。
                  className="border-b border-rule last:border-b-0 hover:bg-ink/[0.03]"
                >
                  {index === 0 ? (
                    <th
                      scope="rowgroup"
                      rowSpan={group.metrics.length}
                      // 分类列在整段合并区里水平 + 垂直居中：
                      // 用真正的单元格对齐（align-middle），不用绝对定位模拟。
                      className="hidden w-24 border-r border-b border-rule px-2 py-1.5 text-center align-middle font-mono text-xs font-medium text-ink-muted uppercase tracking-widest lg:table-cell"
                    >
                      {t.homeGroups[group.key]}
                    </th>
                  ) : null}

                  <th scope="row" className="border-r border-rule py-1.5 pr-1 pl-1 text-left font-normal align-baseline wrap-anywhere sm:pr-3 lg:pl-2">
                    <Link
                      href={`/metrics/${def.id}`}
                      className="text-ink hover:underline"
                    >
                      {tableName(def, locale)}
                    </Link>
                  </th>

                  {/* 数值列：窄屏允许在任意位置折行（wrap-anywhere）。
                      `break-words` 不够——它不改变单元格的最小内容宽度，
                      于是 "$1,646,907,492,049.81" 这类长数字会把整张表的
                      最小宽度撑到 381px，在 375px 屏上横向溢出 26px。
                      `overflow-wrap: anywhere` 会把最小宽度降到 1 个字符，
                      表格于是能收进视口。宽屏（sm 以上）恢复默认，
                      长数字在桌面端仍然完整显示在一行里。 */}
                  <td className="border-r border-rule py-1.5 pr-1 text-right font-mono text-sm text-ink tabular-nums wrap-anywhere sm:pr-3 sm:wrap-normal">
                    {isHomePrice ? (
                      <LivePrice mode="compact" fallback={{
                        value: dailyPrice ? formatValue(dailyPrice.value, def.format, locale) ?? MISSING : MISSING,
                        day: dailyPrice ? formatUtcDay(dailyPrice.ts) : null,
                      }} />
                    ) : <Value metric={metric} def={def} locale={locale} status={status} />}
                  </td>

                  <td className="border-r border-rule py-1.5 pr-1 text-right font-mono text-sm text-ink-subtle tabular-nums sm:pr-3">
                    <Change metric={metric} locale={locale} windowDays={changeWindowFor(def)} />
                  </td>

                  <td className="py-1.5 px-1 text-left align-baseline sm:pr-3 sm:pl-2 xl:border-r xl:border-rule">
                    {shown ? (
                      <>
                        <StatusPill status={shown} locale={locale} />
                        {isHomePrice ? <span className="block text-xs text-ink-muted">日频判定</span> : null}
                      </>
                    ) : (
                      <span className="font-mono text-xs text-ink-subtle">{t.dataNoValue}</span>
                    )}
                  </td>

                  <td className="hidden py-1.5 text-left align-baseline font-mono text-xs whitespace-nowrap text-ink-subtle xl:table-cell" data-basis="">
                    {shown ? (
                      <Basis
                        marketStatus={shown}
                        reading={reading}
                        features={features}
                        locale={locale}
                      />
                    ) : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>
      {catalogHref ? <p className="border-t border-rule px-2 py-2 text-xs text-ink-muted">
        实时行情独立更新。其余研究指标及状态（含价格 7 日变化）按日频数据计算。
        <br />
        分钟参考价 <a className="underline" href={QUOTE_METHOD_URL}>Coin Metrics</a>
        {' · '}<a className="underline" href={QUOTE_LICENSE_URL}>{QUOTE_LICENSE}</a>
        {' · 24h 由 Signal 计算 · '}
        <Link className="underline" href={`/metrics/${SPARKLINE_PRICE_METRIC_ID}/`}>行情详情</Link>
      </p> : null}
      {catalogHref ? (
        <div className="border-t border-rule px-1 py-2">
          <Link href={catalogHref} className="text-sm text-ink hover:underline">
            {t.viewAllMetrics}
          </Link>
        </div>
      ) : null}
    </div>
  )
}

/**
 * 判定依据：状态词是怎么来的。永远由数据生成，不写死。
 *
 * 这一格**必须短**。它是表格里的一列，不是解释框：
 * "指标 pool-concentration 的历史不足 365 天，无法做分位标准化"
 * 这种句子会把行高撑成两行、把整张表的下沿顶开，
 * 而且它把内部的 metric id 与计算口径直接摆到了读者面前。
 * 首页行的短句来自 `HomeReading`。没有这条规则的指标才退回 `statusBasis`。
 * 完整解释留在 `title`（悬停可见）与指标详情页。
 */
function Basis({
  marketStatus,
  reading,
  features,
  locale,
}: {
  readonly marketStatus: MetricStatus
  readonly reading: HomeReading | undefined
  readonly features: FeatureTable
  readonly locale: SiteLocale
}) {
  const obs = marketStatus.featureId === 'disclosure' ? undefined : features[marketStatus.featureId]
  const short = reading
    ? reading.basis[locale]
    : statusBasis(marketStatus, obs && obs.ok ? obs.value : undefined, locale)
  // 完整原因只进 title，不进可见文本。
  const full = marketStatus.ok ? short : marketStatus.detail
  return <span title={full === short ? undefined : full}>{short}</span>
}

/**
 * 数值 + 数据质量标记。
 *
 * 标记只在不正常时出现：正常时这一格只有那个数。
 * 一列永远写着"正常"的信息等于没有信息（CLAUDE.md §首页）。
 */
function Value({
  metric,
  def,
  locale,
  status,
}: {
  readonly metric: PublishedMetric | null
  readonly def: MetricDefinition
  readonly locale: SiteLocale
  readonly status: Status
}) {
  const t = getDictionary()

  if (status === 'noData') {
    return <span className="text-ink-subtle">{t.dataNoValue}</span>
  }
  if (status === 'invalid') {
    return <span className="text-ink-subtle">{t.statusInvalid}</span>
  }

  const latest = metric ? latestKnown(metric.points) : null
  const formatted = formatValue(latest?.value ?? null, def.format, locale)
  const marker =
    status === 'pending' ? t.statusPending : status === 'shortHistory' ? t.statusShortHistory : null

  return (
    <>
      {formatted ?? <span className="text-ink-subtle">{MISSING}</span>}
      {marker ? (
        <span className="ml-1.5 text-[10px] text-ink-subtle">{marker}</span>
      ) : null}
    </>
  )
}

function Change({
  metric,
  locale,
  windowDays,
}: {
  readonly metric: PublishedMetric | null
  readonly locale: SiteLocale
  readonly windowDays: number | null
}) {
  // 窗口为 null 表示这个指标本身就是变化量（见 MetricDefinition.changeWindowDays），
  // 或者会取负值——对它算百分比等于回答读者没问的问题。
  // 窗口关掉的指标这一格留空。窗口开着但那一天没有可比收盘，写横线，不留白。
  if (!metric || windowDays === null) return null
  const change = latestChange(metric.points, windowDays)
  return <>{formatSignedPercent(change, locale) ?? MISSING}</>
}