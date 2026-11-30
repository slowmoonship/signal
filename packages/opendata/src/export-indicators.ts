/**
 * dws_btc_indicators_daily。
 *
 * 数值来自 packages/metrics 里已经在用的公式，不在这里重写一套。
 * 与已发布指标逐日对得上的格子，保留站点 JSON 的原文。
 * 彩虹图的拟合窗口含观察日之后的价格时，用 rainbow_uses_later_prices 标出。
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'

import {
  AHR999_DCA_DAYS,
  AHR999_VERSION,
  DRAWDOWN_ATH_VERSION,
  HASH_FAST,
  HASH_RIBBON_VERSION,
  HASH_SLOW,
  MA2Y_DAYS,
  MA2Y_UPPER,
  MA2Y_VERSION,
  MAYER_VERSION,
  MAYER_WINDOW,
  MVRV_Z_VERSION,
  NUPL_VERSION,
  PI_CYCLE_FAST,
  PI_CYCLE_SLOW,
  PI_CYCLE_SLOW_MULTIPLE,
  PI_CYCLE_VERSION,
  PUELL_VERSION,
  PUELL_WINDOW,
  RAINBOW_EDGES,
  RAINBOW_FIT_FROM,
  RAINBOW_FIT_UNTIL,
  RAINBOW_VERSION,
  REALIZED_PRICE_VERSION,
  REALIZED_PREMIUM_VERSION,
  SMA200W_VERSION,
  SMA200W_WEEKS,
  ageDays,
  ahr999Series,
  byUtcDay,
  calendarHarmonic,
  calendarSma,
  dayOf,
  drawdownAthSeries,
  drawdownSeries,
  exponentialValuation,
  fitRainbow,
  hashRibbonLines,
  ma2yLines,
  mayerSeries,
  mvrvZSeries,
  nuplSeries,
  percentChangeSeries,
  piCycleLines,
  puellSeries,
  rainbowBoundaryPrice,
  rainbowZone,
  realizedPremiumSeries,
  realizedPriceSeries,
  realizedVolSeries,
  signedSumSeries,
  sma200wSeries,
  upwardCrosses,
  type SeriesPoint,
} from '@slowmoonship/metrics'

import { type TableRow } from './encode.js'
import { loadCurrentRows } from './materialize.js'
import { publishRelease, type ReleaseStatus } from './publish.js'
import { loadSeries, utcDate, type LoadedSeries } from './read.js'
import {
  dictionaryText,
  licenseText,
  qualityText,
  sampleText,
  schemaText,
  storageOf,
  type FieldDoc,
} from './table-docs.js'

const DATASET = 'dws_btc_indicators_daily'
const CC = { name: 'CC BY-NC 4.0', url: 'https://creativecommons.org/licenses/by-nc/4.0/' }

const BOUNDARIES: readonly { name: string; edge: number }[] = [
  { name: 'rainbow_boundary_neg2_usd', edge: -2 },
  { name: 'rainbow_boundary_neg1_5_usd', edge: -1.5 },
  { name: 'rainbow_boundary_neg1_usd', edge: -1 },
  { name: 'rainbow_boundary_neg0_5_usd', edge: -0.5 },
  { name: 'rainbow_boundary_0_5_usd', edge: 0.5 },
  { name: 'rainbow_boundary_1_usd', edge: 1 },
  { name: 'rainbow_boundary_1_5_usd', edge: 1.5 },
  { name: 'rainbow_boundary_2_usd', edge: 2 },
]

type Mismatch = Readonly<{ column: string; dt: string; published: string; computed: string | null }>

function doc(
  name: string,
  noteZh: string,
  methodologyZh: string,
  window: string,
  unit: string,
  sourceMetric: string,
): FieldDoc {
  return {
    name,
    logicalType: 'number',
    unit,
    aggregation: 'last',
    window,
    descriptionZh: noteZh,
    noteZh,
    methodologyZh,
    license: CC,
    sources: [{ provider: 'Coin Metrics', metric: sourceMetric }],
    storage: 'double',
  }
}

const FIELDS: readonly FieldDoc[] = [
  doc('return_7d_pct', '价格相对 7 个 UTC 日前的百分比变化。价格本身已经是变化量的指标不会再被拿来算一次。', `percentChangeSeries(price, 7)。版本沿用价格变化口径。任一端缺失、或价格不是正数，则为 null。`, '7 calendar days', 'percent', 'PriceUSD'),
  doc('return_30d_pct', '价格相对 30 个 UTC 日前的百分比变化。', 'percentChangeSeries(price, 30)。按日历日对齐，不按点数回退。', '30 calendar days', 'percent', 'PriceUSD'),
  doc('return_90d_pct', '价格相对 90 个 UTC 日前的百分比变化。', 'percentChangeSeries(price, 90)。', '90 calendar days', 'percent', 'PriceUSD'),
  doc('drawdown_ath_pct', '相对截至当日最高价的回撤，单位是百分比，0 或负数。', `${DRAWDOWN_ATH_VERSION}。最高价只含当日及以前的正价格。`, 'expanding', 'percent', 'PriceUSD'),
  doc('drawdown_90d_pct', '相对近 90 日窗口内最高价的回撤。窗口外的高点不参与。', 'drawdownSeries(price, 90)，与市场特征里的 90 日回撤同一函数。', '90 days', 'percent', 'PriceUSD'),
  doc('volatility_30d_ann_pct', '由相邻正价格的对数收益得到的 30 日样本标准差，再乘以 sqrt(365) 变成百分比。', 'realizedVolSeries(price, 30)。少于 20 个对数收益时为 null。价格非正会断开这一对收益，不跨过去连接。', '30 returns', 'percent', 'PriceUSD'),
  doc('ahr999', '九神 AHR999：(价格 / 200 日调和定投成本) × (价格 / 指数估值)。', `${AHR999_VERSION}。定投成本是调和平均，不是算术平均，也不是几何平均。`, `${AHR999_DCA_DAYS} days`, 'index', 'PriceUSD'),
  doc('ahr999_dca_cost_200d_usd', '200 个 UTC 日、每日投入 1 单位的调和平均持仓成本。不是算术平均，也不是几何平均。', `calendarHarmonic(price, ${AHR999_DCA_DAYS})。窗口内任一天价格非正则为 null。`, `${AHR999_DCA_DAYS} days`, 'usd', 'PriceUSD'),
  doc('ahr999_model_price_usd', '九神公布的指数估值 10^(5.84·log10(币龄) − 17.01)。系数不在这里重新估计。', `${AHR999_VERSION}。币龄从 2009-01-03 起算。`, 'age', 'usd', 'PriceUSD'),
  doc('rainbow_zone', 'Signal 自有彩虹图的区号，1 到 9。不是第三方彩虹图的区间名称，也不是价格预测。', `${RAINBOW_VERSION}。拟合窗口 ${RAINBOW_FIT_FROM} 至 ${RAINBOW_FIT_UNTIL}，之后冻结。`, 'frozen fit', 'zone', 'PriceUSD'),
  doc('rainbow_model_price_usd', '彩虹拟合线的价格：10^(a + b·log10(币龄))。', `${RAINBOW_VERSION}。a、b 只由拟合窗口估计。`, 'frozen fit', 'usd', 'PriceUSD'),
  doc('rainbow_residual', 'log10(价格) 减去 log10(拟合价格)。单位是以 10 为底的对数，不是美元。', `${RAINBOW_VERSION}。价格非正时为 null。`, 'frozen fit', 'log10', 'PriceUSD'),
  doc('rainbow_standardized_residual', '对数残差除以拟合窗口残差的样本标准差。区号由它和固定边界决定。', `${RAINBOW_VERSION}。边界为 ${RAINBOW_EDGES.join(', ')} 倍标准差。`, 'frozen fit', 'sigma', 'PriceUSD'),
  doc('rainbow_uses_later_prices', '1 表示这一天落在拟合窗口内，模型用到了不晚于 2017-12-31、但晚于当天的价格。不能把它当成当天已经知道的预测。0 表示拟合窗口已经全部落在当天之前。', `${RAINBOW_VERSION}。这是未来信息标记，不是模型输出。`, RAINBOW_FIT_UNTIL, 'flag', 'PriceUSD'),
  ...BOUNDARIES.map((item) =>
    doc(
      item.name,
      `彩虹拟合线 ${item.edge} 倍样本标准差处的价格，单位美元。`,
      `rainbowBoundaryPrice(age, model, ${item.edge})。${RAINBOW_VERSION}。`,
      'frozen fit',
      'usd',
      'PriceUSD',
    ),
  ),
  doc('mvrv', 'Coin Metrics CapMVRVCur。流通市值除以已实现市值。本列直接使用已发布指标，不再反推。', '父指标 mvrv。', 'point', 'index', 'CapMVRVCur'),
  doc('mvrv_zscore', '(市值 − 已实现市值) / 市值自第一条有效观测起的样本标准差。不是对 MVRV 比值做 z-score。', `${MVRV_Z_VERSION}。已实现市值 = 当日市值 / 当日 MVRV。少于 30 个市值观测时为 null。`, 'expanding', 'z', 'CapMrktCurUSD'),
  doc('nupl', '1 − 1/MVRV。只在 MVRV 是市值 / 已实现市值时与这个定义相同。', `${NUPL_VERSION}。MVRV ≤ 0 时为 null。`, 'point', 'index', 'CapMVRVCur'),
  doc('realized_cap_derived_usd', '由流通市值 / MVRV 得到的已实现市值。这是推导值，不是上游直接给出的 CapRealUSD。', `${REALIZED_PRICE_VERSION} 的分子。市值或 MVRV 不是正数时为 null。`, 'point', 'usd', 'CapMrktCurUSD'),
  doc('realized_price_usd', '已实现市值 / 流通量，也就是流通市值 / (MVRV × 流通量)。', `${REALIZED_PRICE_VERSION}。三个父序列对不齐时为 null。`, 'point', 'usd', 'CapMVRVCur'),
  doc('realized_premium_pct', '(价格 / 已实现价格 − 1) × 100。', `${REALIZED_PREMIUM_VERSION}。`, 'point', 'percent', 'PriceUSD'),
  doc('sma_200d_usd', '含当日在内的 200 个 UTC 日价格算术平均。缺一天则整窗为 null。', `${MAYER_VERSION} 的分母。`, `${MAYER_WINDOW} days`, 'usd', 'PriceUSD'),
  doc('mayer_multiple', '价格 / 200 日算术平均。', `${MAYER_VERSION}。`, `${MAYER_WINDOW} days`, 'multiple', 'PriceUSD'),
  doc('sma_111d_usd', '111 日价格算术平均。Pi Cycle 的快线。', `${PI_CYCLE_VERSION}。`, `${PI_CYCLE_FAST} days`, 'usd', 'PriceUSD'),
  doc('sma_350d_usd', '350 日价格算术平均。不是慢线本身。', `${PI_CYCLE_VERSION}。`, `${PI_CYCLE_SLOW} days`, 'usd', 'PriceUSD'),
  doc('pi_cycle_slow_line_usd', '350 日均线乘以 2。', `${PI_CYCLE_VERSION}。倍数 ${PI_CYCLE_SLOW_MULTIPLE}。`, `${PI_CYCLE_SLOW} days`, 'usd', 'PriceUSD'),
  doc('pi_cycle_ratio', '111 日均线 / (2 × 350 日均线)。已发布的 pi-cycle-top 就是这个比值。', `${PI_CYCLE_VERSION}。`, `${PI_CYCLE_FAST}/${PI_CYCLE_SLOW}`, 'ratio', 'PriceUSD'),
  doc('pi_cycle_cross', '1 表示这一天向上穿过 1，0 表示前一个 UTC 日和当日都有值但没有上穿。缺日不是交叉。这不是买入信号。', `${PI_CYCLE_VERSION}。upwardCrosses，阈值 1。`, 'previous UTC day', 'flag', 'PriceUSD'),
  doc('sma_200w_usd', '200 个已完成 ISO 周的周日价格算术平均。周中保持最近一个周日的值。不是 1400 日均线。', `${SMA200W_VERSION}。任一周日缺价格则该日为 null。`, `${SMA200W_WEEKS} ISO weeks`, 'usd', 'PriceUSD'),
  doc('sma_730d_usd', '正好 730 个 UTC 日的算术平均。不按闰年改成 731，也不用 200 周均线代替。', `${MA2Y_VERSION}。`, `${MA2Y_DAYS} days`, 'usd', 'PriceUSD'),
  doc('ma_2y_multiple', '价格 / 730 日均线。已发布的 ma-2y 就是这个倍数。', `${MA2Y_VERSION}。`, `${MA2Y_DAYS} days`, 'multiple', 'PriceUSD'),
  doc('ma_2y_upper_band_usd', '730 日均线的 5 倍。', `${MA2Y_VERSION}。上轨倍数 ${MA2Y_UPPER}。`, `${MA2Y_DAYS} days`, 'usd', 'PriceUSD'),
  doc('issuance_revenue_usd', '矿工发行收入的美元值。不包括手续费。直接使用已发布的 miner-revenue-usd。', '父指标 miner-revenue-usd，上游 IssTotUSD。', 'calendar day', 'usd', 'IssTotUSD'),
  doc('issuance_revenue_sma_365d_usd', '含当日在内的 365 日发行收入算术平均。', `${PUELL_VERSION} 的分母。`, `${PUELL_WINDOW} days`, 'usd', 'IssTotUSD'),
  doc('puell_multiple', '当日发行收入 / 365 日平均。', `${PUELL_VERSION}。`, `${PUELL_WINDOW} days`, 'multiple', 'IssTotUSD'),
  doc('hashrate_sma_30d_hs', '算力的 30 日算术平均，单位 H/s。', `${HASH_RIBBON_VERSION}。`, `${HASH_FAST} days`, 'H/s', 'HashRate'),
  doc('hashrate_sma_60d_hs', '算力的 60 日算术平均，单位 H/s。', `${HASH_RIBBON_VERSION}。`, `${HASH_SLOW} days`, 'H/s', 'HashRate'),
  doc('hash_ribbons_ratio', '30 日算力均线 / 60 日算力均线。已发布的 hash-ribbons 就是这个比值。上穿不是买入信号。', `${HASH_RIBBON_VERSION}。没有价格动量确认。`, `${HASH_FAST}/${HASH_SLOW}`, 'ratio', 'HashRate'),
  doc('hash_ribbons_cross', '1 表示 30 日均线这一天向上穿过 60 日均线，0 表示前后两个 UTC 日都有值但没有上穿。缺日不是交叉。', `${HASH_RIBBON_VERSION}。upwardCrosses，阈值 1。`, 'previous UTC day', 'flag', 'HashRate'),
  doc('exchange_netflow_7d_btc', '含当日在内的 7 日交易所净流入合计，单位 BTC。保留符号，不再换成百分比。', 'signedSumSeries(exchange-netflow, 7)。有效点少于 4 个则为 null。', '7 days', 'btc', 'FlowInExNtv-FlowOutExNtv'),
  doc('exchange_netflow_30d_btc', '含当日在内的 30 日交易所净流入合计，单位 BTC。', 'signedSumSeries(exchange-netflow, 30)。', '30 days', 'btc', 'FlowInExNtv-FlowOutExNtv'),
  doc('exchange_balance_change_30d_pct', '交易所余额相对 30 个 UTC 日前的百分比变化。', 'percentChangeSeries(exchange-balance, 30)。标签是启发式集群，不是经审计的交易所名单。', '30 calendar days', 'percent', 'SplyExNtv'),
  doc('active_addresses_change_30d_pct', '活跃地址数相对 30 个 UTC 日前的百分比变化。地址不是用户。', 'percentChangeSeries(active-addresses, 30)。', '30 calendar days', 'percent', 'AdrActCnt'),
  doc('tx_count_change_30d_pct', '确认交易笔数相对 30 个 UTC 日前的百分比变化。', 'percentChangeSeries(tx-count, 30)。', '30 calendar days', 'percent', 'TxCnt'),
]

function loadOptional(dataDir: string, id: string): LoadedSeries | null {
  const file = join(dataDir, `${id}.json`)
  if (!existsSync(file)) return null
  return loadSeries(file, id)
}

function asPoints(series: LoadedSeries | null): SeriesPoint[] {
  if (!series) return []
  return [...series.byDay.values()]
    .map((point) => ({ ts: point.ts, value: point.value }))
    .sort((a, b) => a.ts - b.ts)
}

function indexValues(points: readonly SeriesPoint[]): Map<string, number | null> {
  const out = new Map<string, number | null>()
  for (const point of points) out.set(utcDate(point.ts), point.value)
  return out
}

function numberToken(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) return null
  return JSON.stringify(value)
}

function sameObservation(published: number, computed: number): boolean {
  if (Object.is(published, computed)) return true
  const scale = Math.max(Math.abs(published), Math.abs(computed), 1)
  // 调和平均的连加会在最后一两比特上晃。这不是另一套公式。
  return Math.abs(published - computed) <= scale * 1e-12
}

function publishedToken(
  column: string,
  dt: string,
  computed: number | null,
  published: LoadedSeries | null,
  mismatches: Mismatch[],
): string | null {
  const raw = published?.byDay.get(dt)?.raw ?? null
  const finite = computed !== null && Number.isFinite(computed) ? computed : null
  if (finite === null) {
    if (raw !== null) mismatches.push({ column, dt, published: raw, computed: null })
    return null
  }
  if (raw !== null && sameObservation(Number(raw), finite)) return raw
  if (raw !== null) mismatches.push({ column, dt, published: raw, computed: numberToken(finite) })
  return numberToken(finite)
}

function crossTokens(series: readonly SeriesPoint[]): Map<string, string | null> {
  const ups = new Set(upwardCrosses(series, 1).map((ts) => utcDate(ts)))
  const byDay = byUtcDay(series)
  const out = new Map<string, string | null>()
  for (const point of series) {
    const dt = utcDate(point.ts)
    if (point.value === null) {
      out.set(dt, null)
      continue
    }
    const previous = byDay.get(dayOf(point.ts) - 1)
    if (previous === undefined || previous === null) {
      out.set(dt, null)
      continue
    }
    out.set(dt, ups.has(dt) ? '1' : '0')
  }
  return out
}

export type IndicatorExport = Readonly<{
  status: ReleaseStatus
  rows: number
  columns: readonly string[]
  mismatches: readonly Mismatch[]
}>

export function indicatorQualityDocument(
  rows: readonly TableRow[],
  meta: { sourceTime: string | null; ingestedAt: string | null; stale: boolean },
  mismatches: readonly Mismatch[] = [],
): string {
  return qualityText({
    dataset: DATASET,
    rows,
    fields: FIELDS,
    sourceTime: meta.sourceTime,
    ingestedAt: meta.ingestedAt,
    stale: meta.stale,
    notes: [
      {
        field: 'rainbow_uses_later_prices',
        kind: 'source-anomaly',
        noteZh:
          '2017-12-31 及之前，rainbow_uses_later_prices 为 1：彩虹拟合用了不晚于 2017-12-31、但晚于当天的价格。这些日期不能当成当时已经知道的结果。0 表示拟合窗口已经全部落在当天之前，这个 0 是标记，不是缺失后补的零。这不是价格预测。',
      },
      ...(mismatches.length === 0
        ? []
        : [
            {
              field: mismatches[0]?.column ?? 'return_7d_pct',
              kind: 'source-anomaly',
              noteZh: `有 ${mismatches.length} 个格子与已发布指标不一致。示例：${mismatches
                .slice(0, 3)
                .map((item) => `${item.column} ${item.dt} 已发布 ${item.published} 现算 ${item.computed ?? 'null'}`)
                .join('；')}`,
            },
          ]),
    ],
  })
}

export function exportBtcIndicatorsDaily(input: {
  dataDir: string
  outRoot: string
  releaseDate: string
  generatedAt: string
  publishedAt: string | null
  confirmPublication?: boolean
  establishBaseline?: boolean
  inputBatchId?: string | null
}): IndicatorExport {
  const price = loadOptional(input.dataDir, 'price')
  if (!price) throw new Error('price.json 不在，拒绝发布估值与周期表')
  const marketCap = loadOptional(input.dataDir, 'market-cap')
  const mvrv = loadOptional(input.dataDir, 'mvrv')
  const supply = loadOptional(input.dataDir, 'supply')
  const revenue = loadOptional(input.dataDir, 'miner-revenue-usd')
  const hashrate = loadOptional(input.dataDir, 'hashrate')
  const addresses = loadOptional(input.dataDir, 'active-addresses')
  const txCount = loadOptional(input.dataDir, 'tx-count')
  const netflow = loadOptional(input.dataDir, 'exchange-netflow')
  const balance = loadOptional(input.dataDir, 'exchange-balance')
  const published = {
    return_7d_pct: loadOptional(input.dataDir, 'price-change-7d'),
    drawdown_ath_pct: loadOptional(input.dataDir, 'drawdown-ath'),
    ahr999: loadOptional(input.dataDir, 'ahr999'),
    rainbow_zone: loadOptional(input.dataDir, 'rainbow-zone'),
    mvrv_zscore: loadOptional(input.dataDir, 'mvrv-zscore'),
    nupl: loadOptional(input.dataDir, 'nupl'),
    realized_price_usd: loadOptional(input.dataDir, 'btc-realized-price'),
    realized_premium_pct: loadOptional(input.dataDir, 'btc-realized-premium'),
    mayer_multiple: loadOptional(input.dataDir, 'mayer-multiple'),
    pi_cycle_ratio: loadOptional(input.dataDir, 'pi-cycle-top'),
    sma_200w_usd: loadOptional(input.dataDir, 'sma-200w'),
    ma_2y_multiple: loadOptional(input.dataDir, 'ma-2y'),
    puell_multiple: loadOptional(input.dataDir, 'puell-multiple'),
    hash_ribbons_ratio: loadOptional(input.dataDir, 'hash-ribbons'),
  }

  const pricePoints = asPoints(price)
  const capPoints = asPoints(marketCap)
  const mvrvPoints = asPoints(mvrv)
  const supplyPoints = asPoints(supply)
  const revenuePoints = asPoints(revenue)
  const hashratePoints = asPoints(hashrate)
  const return7 = indexValues(percentChangeSeries(pricePoints, 7))
  const return30 = indexValues(percentChangeSeries(pricePoints, 30))
  const return90 = indexValues(percentChangeSeries(pricePoints, 90))
  const ath = indexValues(drawdownAthSeries(pricePoints))
  const drawdown90 = indexValues(drawdownSeries(pricePoints, 90))
  const vol30 = indexValues(realizedVolSeries(pricePoints, 30))
  const dcaCost = indexValues(calendarHarmonic(pricePoints, AHR999_DCA_DAYS))
  const ahr = indexValues(ahr999Series(pricePoints))
  const mayerAverage = indexValues(calendarSma(pricePoints, MAYER_WINDOW))
  const mayer = indexValues(mayerSeries(pricePoints))
  const pi = piCycleLines(pricePoints)
  const sma111 = indexValues(pi.fast)
  const sma350 = indexValues(calendarSma(pricePoints, PI_CYCLE_SLOW))
  const slowLine = indexValues(pi.slowTwice)
  const piRatio = indexValues(pi.ratio)
  const piCross = crossTokens(pi.ratio)
  const sma200w = indexValues(sma200wSeries(pricePoints))
  const ma2y = ma2yLines(pricePoints)
  const sma730 = indexValues(ma2y.average)
  const ma2yMultiple = indexValues(ma2y.multiple)
  const ma2yUpper = indexValues(ma2y.upper)
  const revenueAverage = indexValues(calendarSma(revenuePoints, PUELL_WINDOW))
  const puell = indexValues(puellSeries(revenuePoints))
  const hash = hashRibbonLines(hashratePoints)
  const hashFast = indexValues(hash.fast)
  const hashSlow = indexValues(hash.slow)
  const hashRatio = indexValues(hash.ratio)
  const hashCross = crossTokens(hash.ratio)
  const flow7 = indexValues(signedSumSeries(asPoints(netflow), 7))
  const flow30 = indexValues(signedSumSeries(asPoints(netflow), 30))
  const balanceChange = indexValues(percentChangeSeries(asPoints(balance), 30))
  const addressChange = indexValues(percentChangeSeries(asPoints(addresses), 30))
  const txChange = indexValues(percentChangeSeries(asPoints(txCount), 30))
  const zscore = indexValues(mvrvZSeries(capPoints, mvrvPoints))
  const nuplValues = indexValues(nuplSeries(mvrvPoints))
  const realized = realizedPriceSeries(capPoints, mvrvPoints, supplyPoints)
  const realizedByDay = indexValues(realized)
  const premium = indexValues(realizedPremiumSeries(pricePoints, realized))
  const rainbowModel = fitRainbow(pricePoints)

  const days = new Set<string>([
    ...price.byDay.keys(),
    ...(marketCap?.byDay.keys() ?? []),
    ...(mvrv?.byDay.keys() ?? []),
    ...(supply?.byDay.keys() ?? []),
    ...(revenue?.byDay.keys() ?? []),
    ...(hashrate?.byDay.keys() ?? []),
    ...(addresses?.byDay.keys() ?? []),
    ...(txCount?.byDay.keys() ?? []),
    ...(netflow?.byDay.keys() ?? []),
    ...(balance?.byDay.keys() ?? []),
  ])
  const mismatches: Mismatch[] = []
  const computedRows: TableRow[] = [...days].sort().map((dt) => {
    const pricePoint = price.byDay.get(dt)
    const age = pricePoint ? ageDays(pricePoint.ts) : null
    const px = pricePoint?.value ?? null
    const residual =
      rainbowModel && age !== null && age > 0 && px !== null && px > 0
        ? Math.log10(px) - (rainbowModel.a + rainbowModel.b * Math.log10(age))
        : null
    const zone = rainbowModel && age !== null && px !== null ? rainbowZone(px, age, rainbowModel) : null
    const modelPrice =
      rainbowModel && age !== null && age > 0 ? 10 ** (rainbowModel.a + rainbowModel.b * Math.log10(age)) : null
    const cap = marketCap?.byDay.get(dt)?.value ?? null
    const ratio = mvrv?.byDay.get(dt)?.value ?? null
    const derivedCap = cap !== null && ratio !== null && cap > 0 && ratio > 0 ? cap / ratio : null
    const cells: Record<string, string | null> = {
      return_7d_pct: publishedToken('return_7d_pct', dt, return7.get(dt) ?? null, published.return_7d_pct, mismatches),
      return_30d_pct: numberToken(return30.get(dt) ?? null),
      return_90d_pct: numberToken(return90.get(dt) ?? null),
      drawdown_ath_pct: publishedToken('drawdown_ath_pct', dt, ath.get(dt) ?? null, published.drawdown_ath_pct, mismatches),
      drawdown_90d_pct: numberToken(drawdown90.get(dt) ?? null),
      volatility_30d_ann_pct: numberToken(vol30.get(dt) ?? null),
      ahr999: publishedToken('ahr999', dt, ahr.get(dt) ?? null, published.ahr999, mismatches),
      ahr999_dca_cost_200d_usd: numberToken(dcaCost.get(dt) ?? null),
      ahr999_model_price_usd: numberToken(pricePoint ? exponentialValuation(ageDays(pricePoint.ts)) : null),
      rainbow_zone: publishedToken('rainbow_zone', dt, zone, published.rainbow_zone, mismatches),
      rainbow_model_price_usd: numberToken(modelPrice !== null && Number.isFinite(modelPrice) ? modelPrice : null),
      rainbow_residual: numberToken(residual),
      rainbow_standardized_residual: numberToken(residual !== null && rainbowModel ? residual / rainbowModel.sigma : null),
      rainbow_uses_later_prices: dt <= RAINBOW_FIT_UNTIL ? '1' : '0',
      mvrv: mvrv?.byDay.get(dt)?.raw ?? null,
      mvrv_zscore: publishedToken('mvrv_zscore', dt, zscore.get(dt) ?? null, published.mvrv_zscore, mismatches),
      nupl: publishedToken('nupl', dt, nuplValues.get(dt) ?? null, published.nupl, mismatches),
      realized_cap_derived_usd: numberToken(derivedCap),
      realized_price_usd: publishedToken('realized_price_usd', dt, realizedByDay.get(dt) ?? null, published.realized_price_usd, mismatches),
      realized_premium_pct: publishedToken('realized_premium_pct', dt, premium.get(dt) ?? null, published.realized_premium_pct, mismatches),
      sma_200d_usd: numberToken(mayerAverage.get(dt) ?? null),
      mayer_multiple: publishedToken('mayer_multiple', dt, mayer.get(dt) ?? null, published.mayer_multiple, mismatches),
      sma_111d_usd: numberToken(sma111.get(dt) ?? null),
      sma_350d_usd: numberToken(sma350.get(dt) ?? null),
      pi_cycle_slow_line_usd: numberToken(slowLine.get(dt) ?? null),
      pi_cycle_ratio: publishedToken('pi_cycle_ratio', dt, piRatio.get(dt) ?? null, published.pi_cycle_ratio, mismatches),
      pi_cycle_cross: piCross.get(dt) ?? null,
      sma_200w_usd: publishedToken('sma_200w_usd', dt, sma200w.get(dt) ?? null, published.sma_200w_usd, mismatches),
      sma_730d_usd: numberToken(sma730.get(dt) ?? null),
      ma_2y_multiple: publishedToken('ma_2y_multiple', dt, ma2yMultiple.get(dt) ?? null, published.ma_2y_multiple, mismatches),
      ma_2y_upper_band_usd: numberToken(ma2yUpper.get(dt) ?? null),
      issuance_revenue_usd: revenue?.byDay.get(dt)?.raw ?? null,
      issuance_revenue_sma_365d_usd: numberToken(revenueAverage.get(dt) ?? null),
      puell_multiple: publishedToken('puell_multiple', dt, puell.get(dt) ?? null, published.puell_multiple, mismatches),
      hashrate_sma_30d_hs: numberToken(hashFast.get(dt) ?? null),
      hashrate_sma_60d_hs: numberToken(hashSlow.get(dt) ?? null),
      hash_ribbons_ratio: publishedToken('hash_ribbons_ratio', dt, hashRatio.get(dt) ?? null, published.hash_ribbons_ratio, mismatches),
      hash_ribbons_cross: hashCross.get(dt) ?? null,
      exchange_netflow_7d_btc: numberToken(flow7.get(dt) ?? null),
      exchange_netflow_30d_btc: numberToken(flow30.get(dt) ?? null),
      exchange_balance_change_30d_pct: numberToken(balanceChange.get(dt) ?? null),
      active_addresses_change_30d_pct: numberToken(addressChange.get(dt) ?? null),
      tx_count_change_30d_pct: numberToken(txChange.get(dt) ?? null),
    }
    for (const boundary of BOUNDARIES) {
      const priceAtEdge =
        rainbowModel && age !== null ? rainbowBoundaryPrice(age, rainbowModel, boundary.edge) : null
      cells[boundary.name] = numberToken(priceAtEdge)
    }
    return { key: dt, dt, cells }
  })
  const previous = loadCurrentRows(join(input.outRoot, 'btc', DATASET), ['dt'])
  const byDay = new Map(computedRows.map((row) => [row.dt, row]))
  for (const row of previous) {
    if (!byDay.has(row.dt)) byDay.set(row.dt, row)
  }
  const rows = [...byDay.values()].sort((a, b) => (a.dt < b.dt ? -1 : a.dt > b.dt ? 1 : 0))

  const columns = FIELDS.map((field) => field.name)
  const schema = schemaText(DATASET, FIELDS, [])
  const dictionary = dictionaryText({
    title: 'BTC 估值与周期指标',
    grainZh: 'BTC × UTC 自然日',
    primaryKey: 'dt',
    intro: [
      '这张表同时给出最终指标、计算它用到的中间量和事件标记。',
      '公式以 packages/metrics 为准。和已发布 JSON 逐位相同的格子保留原文。',
      '每一天只用公式规定的历史窗口。彩虹图例外：拟合系数冻结在 2012-01-01 至 2017-12-31，窗口内的日期带有未来信息标记。',
      'MVRV、NUPL、已实现价格和成本偏离都从 CapMVRVCur 推导。realized_cap_derived_usd 不是 CapRealUSD 原文。',
      'Pi Cycle 和算力丝带的交叉只在前后两个 UTC 日都有值时判断。上穿不是买入信号。',
      '200 周均线使用周日价格。730 日均线是另一列。',
      '发行收入不包括手续费。交易所标签是启发式。',
      '父数据的许可是 CC BY-NC 4.0，衍生列继承这个限制。',
    ],
    fields: FIELDS,
    excluded: [],
  })
  const upstreamStale = [price, marketCap, mvrv, supply, revenue, hashrate, addresses, txCount, netflow, balance, ...Object.values(published)].some(
    (series) => series?.stale === true,
  )
  const quality = indicatorQualityDocument(
    rows,
    { sourceTime: price.sourceTime, ingestedAt: price.ingestedAt, stale: upstreamStale },
    mismatches,
  )
  const license = licenseText({
    title: 'dws_btc_indicators_daily 数据许可',
    paragraphs: [
      '父序列来自 Coin Metrics Community，许可为 CC BY-NC 4.0。衍生指标继承这个许可。',
      '使用时署名 Coin Metrics。不得用于商业用途。',
      '不得把本数据集声明为 MIT 或 CC0。代码仓库的许可证不覆盖这些数字。',
      '已实现市值是由流通市值和 CapMVRVCur 推导的，不是 Coin Metrics 直接发布的 CapRealUSD。',
    ],
  })
  const dates = rows.map((row) => row.dt)
  const publishedRelease = publishRelease({
    outRoot: input.outRoot,
    dataset: DATASET,
    primaryKey: ['dt'],
    columns,
    storage: storageOf(FIELDS),
    rows,
    deleted: [],
    columnCount: columns.length + 1,
    businessFieldCount: columns.length,
    schemaText: schema,
    dictionaryText: dictionary,
    qualityText: quality,
    licenseText: license,
    sampleText: sampleText(DATASET, rows, FIELDS),
    card: {
      id: DATASET,
      version: 'V0.2.2',
      nameZh: 'BTC 估值与周期指标',
      nameEn: 'BTC valuation and cycle',
      summaryZh: '沿用站内公式的估值、均线、彩虹图和事件标记。拟合窗口内的彩虹值标有未来信息。',
      grainZh: 'BTC × UTC 自然日',
      frequencyZh: '每日。与父指标同一批 UTC 日频快照。',
      license: { name: CC.name, url: CC.url, summaryZh: '非商业使用，必须署名 Coin Metrics。衍生指标继承父数据的许可。' },
      coverage: { start: dates[0] ?? null, end: dates[dates.length - 1] ?? null },
      withheld: [],
    },
    releaseDate: input.releaseDate,
    generatedAt: input.generatedAt,
    publishedAt: input.publishedAt,
    confirmPublication: input.confirmPublication === true,
    establishBaseline: input.establishBaseline === true,
    inputBatchId: input.inputBatchId ?? null,
    upstreamStale,
    pointInTimeZh: '彩虹图在拟合窗口内使用了更晚的价格，行上的 rainbow_uses_later_prices 为 1。其余公式只用窗口内当时看得到的历史。这张表不是逐日保存下来的 point-in-time 快照。',
    lineageNotes: [
      '本表不读 dwd_btc_daily 的文件，只读 public/data。日频表导出失败时，本表不会因此被标成失败或已更新。',
      '任一父序列标记为 stale 时，质量报告的 stale 为 true，已有日期保留。',
    ],
    noteZh: '首次发布按当时的父序列整段重算。不补造更早的每日增量包。',
    noteEn: 'The first release recomputes the whole history from the parent series then available. Earlier daily packages are not invented.',
  })
  return { status: publishedRelease.status, rows: rows.length, columns, mismatches }
}
