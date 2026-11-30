import { dcaWaitHistory, registry, type DcaWaitResult } from '@slowmoonship/metrics'

import { adsRow, isFreshRun, loadAdsMetrics, metricSources, publishAds, token, type AdsDefinition, type AdsInput } from './ads.js'
import { utcDate } from './read.js'

const METRIC = 'dca-max-wait-days'
const FORMULA = 'dca-max-wait-v1'
const TABLE = {
  id: 'ads_btc_dca_analysis_daily',
  version: 'V0.2.6',
  nameZh: 'BTC 定投回测统计',
  nameEn: 'BTC DCA research statistics',
  idField: 'record_id',
  grainZh: 'UTC 观察日 × 定投研究身份',
  method: '同站内 dcaMaxWait，按日均参考价每日投入 1 美元，首次严格超过目标收益率的日历等待时间。',
  intro: [
    '定投等待时间按完整起点窗口逐日回算。均值和分位只统计已达标样本。未达标样本为右删失，缺价样本另计。未计手续费、滑点及税。',
    'Daily holding periods are reconstructed over complete start windows. Wait statistics include reached cohorts only, with right-censored and invalid paths reported separately.',
  ],
  fields: [
    ['record_id', '观察日及公式版本，或稳定的生产运行身份。', 'Stable day and formula identity or production run identity.'],
    ['lookback_days', '候选起点日历窗口。', 'Calendar start-date window.', 'days'],
    ['daily_investment_usd', '每日投入美元。', 'Daily investment in USD.', 'usd'],
    ['target_return_pct', '首次严格超过的收益率目标。', 'Return target to exceed strictly.', 'percent'],
    ['total_cohorts', '窗口内全部起点日。', 'All candidate start dates in the window.', 'count'],
    ['completed_cohorts', '截至观察日已首次超过目标的起点。', 'Cohorts reaching the target as of the observation date.', 'count'],
    ['censored_cohorts', '路径有效且尚未超过目标的起点。', 'Valid paths that have not attained the return target.', 'count'],
    ['invalid_cohorts', '达标前遇到缺价或非正价格的起点。', 'Cohorts encountering a missing or nonpositive price before attainment.', 'count'],
    ['completed_ratio', '已达标 / 全部起点，含作废起点在分母。', 'Reached cohorts divided by all start dates, including invalid starts.', 'fraction'],
    ['max_wait_days', '已达标样本的最长等待天数。', 'Maximum wait in completed cohorts.', 'days'],
    ['min_wait_days', '已达标样本的最短等待天数。', 'Minimum wait in completed cohorts.', 'days'],
    ['mean_wait_days', '已达标样本等待天数的算术平均。', 'Arithmetic mean wait in completed cohorts.', 'days'],
    ['median_wait_days', '已达标样本等待天数的最近秩中位数。', 'Nearest-rank median wait in completed cohorts.', 'days'],
    ['p25_wait_days', '已达标样本等待天数的最近秩 P25。', 'Nearest-rank P25 wait in completed cohorts.', 'days'],
    ['p75_wait_days', '已达标样本等待天数的最近秩 P75。', 'Nearest-rank P75 wait in completed cohorts.', 'days'],
    ['p90_wait_days', '已达标样本等待天数的最近秩 P90。', 'Nearest-rank P90 wait in completed cohorts.', 'days'],
    ['p95_wait_days', '已达标样本等待天数的最近秩 P95。', 'Nearest-rank P95 wait in completed cohorts.', 'days'],
    ['worst_start_date', '最长已达标等待的起点，同值时取最早起点。', 'Start of the longest completed wait. Ties use the earliest start.'],
    ['worst_passage_date', '最长等待起点的首次达标日。', 'First attainment day for the longest completed wait.'],
    ['formula_version', '定投计算规则版本。', 'DCA computation rule version.'],
    ['quality_status', 'ok、partial（有作废起点）或 no-completion（尚无达标样本）。', 'OK, partial with invalid cohorts, or no completion.'],
  ],
} satisfies AdsDefinition

export function exportBtcDcaAnalysis(input: AdsInput) {
  const { open, price } = loadAdsMetrics(input.dataDir)
  const derivation = registry.get(METRIC).derivation
  if (derivation?.kind !== 'dcaMaxWait') throw new Error('定投指标注册表没有回测配置')
  const { windowDays, thresholdPercent } = derivation
  const points = [...price.byDay.values()].sort((a, b) => a.ts - b.ts)
  const published = open.get(METRIC)
  if (!published) throw new Error('找不到可用的站内定投窗口作为对账输入')
  const rows = []
  let last: { ts: number; result: DcaWaitResult } | undefined
  let compared = 0
  for (const summary of dcaWaitHistory(points, thresholdPercent, windowDays)) {
    const dt = utcDate(summary.ts)
    const existing = published.byDay.get(dt)
    if (existing) {
      if (existing.value !== summary.result.maxDays) throw new Error(`${dt} 定投最长等待期与站内快照不一致`)
      compared += 1
    }
    last = summary
    rows.push(save(summary.ts, summary.result, false))
  }
  if (compared === 0) throw new Error('定投窗口没有可对账日期')
  console.log(`定投最长等待期逐日对账 ${compared} 行`)
  if (last && isFreshRun(input, price) && isFreshRun(input, published)) rows.push(save(last.ts, last.result, true))
  return publishAds(input, TABLE, rows, metricSources(open, ['price']), [], price.stale || published.stale)

  function save(ts: number, result: DcaWaitResult, observed: boolean) {
    const dt = utcDate(ts)
    const stats = result.distribution
    const id = observed ? `observed:${input.production?.id}` : `${dt}:retrospective:${FORMULA}`
    return adsRow(input, dt, TABLE.idField, id, ts, observed, {
      lookback_days: String(windowDays), daily_investment_usd: '1', target_return_pct: String(thresholdPercent),
      total_cohorts: String(windowDays),
      completed_cohorts: String(result.included),
      censored_cohorts: String(result.censored),
      invalid_cohorts: String(result.invalidated),
      completed_ratio: String(result.included / windowDays),
      max_wait_days: token(result.maxDays),
      min_wait_days: token(stats?.min),
      mean_wait_days: token(stats?.mean),
      median_wait_days: token(stats?.p50),
      p25_wait_days: token(stats?.p25),
      p75_wait_days: token(stats?.p75),
      p90_wait_days: token(stats?.p90),
      p95_wait_days: token(stats?.p95),
      worst_start_date: result.worstStartTs === null ? null : utcDate(result.worstStartTs),
      worst_passage_date: result.firstPassageTs === null ? null : utcDate(result.firstPassageTs),
      formula_version: FORMULA,
      quality_status: result.included === 0 ? 'no-completion' : result.invalidated > 0 ? 'partial' : 'ok',
    })
  }
}
