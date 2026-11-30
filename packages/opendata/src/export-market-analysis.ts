import {
  classifyRegime, FEATURE_DATASET_VERSION, FEATURE_SPECS, marketSentence, readMarketScenario,
  REGIME_RULE_VERSION, RAINBOW_FIT_UNTIL,
} from '@slowmoonship/metrics'

import { adsFeatures, adsRow, isFreshRun, lastDay, loadAdsMetrics, metricSources, publishAds, timeline, token, type AdsDefinition, type AdsInput } from './ads.js'

const VERSION = `public-input-v1/${REGIME_RULE_VERSION}/scenario-v1/${FEATURE_DATASET_VERSION}`
const TABLE = {
  id: 'ads_btc_market_analysis_daily',
  version: 'V0.2.4',
  nameZh: 'BTC 每日市场分析',
  nameEn: 'BTC daily market analysis',
  idField: 'analysis_id',
  grainZh: 'UTC 观察日 × 分析身份',
  method: '读取 public/data 快照，先审计特征父指标许可，再按日截断并调用 computeAllFeatures、classifyRegime 和 readMarketScenario。',
  intro: [
    '市场三态和场景由站内规则在获准公开的特征范围内重算。置信度描述当前证据，震荡也可表示方向分化。',
    'Analysis uses the site rules within the public-input scope. Confidence describes evidence and range can include conflicting directions.',
  ],
  fields: [
    ['analysis_id', 'UTC 日期及规则范围，或真实生产运行的稳定身份。', 'Stable daily rule identity or production run identity.'],
    ['rule_version', '公开特征范围、三态、场景及特征规则版本。', 'Public scope, regime, scenario and feature rule versions.'],
    ['market_regime', '牛市 bull、熊市 bear、震荡 range，未知时为空。', 'Bull, bear, range, or null when unknown.'],
    ['regime_status', '三态规则可判定性。', 'Regime rule availability.'],
    ['confidence', '规则的证据等级。', 'Evidence confidence grade.'],
    ['regime_rule_id', '三态判定规则 ID。', 'Regime rule ID.'],
    ['scenario_rule_id', '公开输入的场景规则 ID。', 'Scenario rule ID for public inputs.'],
    ['scenario_status', '场景判断可用性。', 'Scenario availability.'],
    ['price_direction', '多窗口价格方向。', 'Multi-window price direction.'],
    ['onchain_direction', '链上活跃度变化的方向。', 'Direction of on-chain activity change.'],
    ['price_change_7d_pct', '7 日价格涨跌幅。', 'Seven-day price change.', 'percent'],
    ['price_change_30d_pct', '30 日价格涨跌幅。', 'Thirty-day price change.', 'percent'],
    ['price_change_90d_pct', '90 日价格涨跌幅。', 'Ninety-day price change.', 'percent'],
    ['active_addresses_change_30d_pct', '活跃地址数 30 日变化。', 'Thirty-day active address change.', 'percent'],
    ['active_addresses_percentile', '活跃地址变化在截至该观察日的历史分布中的分位。', 'Percentile of activity change in its trailing distribution.', 'fraction'],
    ['active_addresses_band', '活跃度变化分位档。', 'Percentile band of activity change.'],
    ['valid_feature_count', '可用且获准发布的特征数。', 'Number of available public features.', 'count'],
    ['missing_feature_count', '缺失、历史不足、时点限制或许可限制的现有特征数。', 'Number of unavailable, time-restricted or withheld features.', 'count'],
    ['analysis_zh', '场景句，中文。', 'Chinese scenario text.'],
    ['analysis_en', '场景句，英文。', 'English scenario text.'],
    ['basis_zh', '三态判定依据，中文。', 'Chinese regime basis.'],
    ['basis_en', '三态判定依据，英文。', 'English regime basis.'],
    ['also_matched_rule_ids', '场景解释器返回的其他命中规则，JSON 数组。', 'JSON array of other scenario rules matched.'],
    ['evidence_json', '三态证据及场景参与特征，JSON 对象。', 'JSON object with regime and scenario evidence.'],
    ['data_issues_json', '失败特征 ID 到原因的 JSON 对象。', 'JSON object mapping unavailable features to their reasons.'],
    ['quality_status', 'ok、partial 或 unknown。', 'OK, partial, or unknown.'],
  ],
} satisfies AdsDefinition

function direction(band: string | undefined): string | null {
  return band === 'high' ? 'up' : band === 'low' ? 'down' : band === 'mid' ? 'flat' : null
}

export function exportBtcMarketAnalysis(input: AdsInput) {
  const { open, price } = loadAdsMetrics(input.dataDir)
  const relevant = new Set(FEATURE_SPECS.map((spec) => spec.metricId))
  const permitted = new Map([...open].filter(([id]) => relevant.has(id)))
  const readDay = timeline(permitted)
  const save = (dt: string, observed: boolean) => {
    const day = readDay(dt, observed)
    // A missing daily reference price cannot become a range classification.
    if (!observed && !(Number(price.byDay.get(dt)?.value) > 0)) day.series['price'] = []
    const features = adsFeatures(day)
    const regime = classifyRegime(features)
    const scenario = readMarketScenario(features)
    const obs = (id: keyof typeof features) => {
      const feature = features[id]
      return feature.ok ? feature.value : undefined
    }
    const active = obs('onchain.addresses30')
    const unavailable = FEATURE_SPECS.flatMap(({ id, metricId }) => {
      const feature = features[id]
      if (feature.ok) return []
      const reason = !permitted.has(metricId) ? 'withheld-license-or-source'
        : metricId === 'rainbow-zone' && dt <= RAINBOW_FIT_UNTIL ? 'fit-window-incomplete' : feature.reason.reason
      return [[id, reason]]
    })
    const id = observed ? `observed:${input.production?.id}` : `${dt}:retrospective:${VERSION}`
    return adsRow(input, dt, TABLE.idField, id, day.referenceTs, observed, {
      rule_version: VERSION,
      market_regime: regime.regime,
      regime_status: regime.status,
      confidence: regime.confidence,
      regime_rule_id: regime.ruleId,
      scenario_rule_id: scenario.scenarioId,
      scenario_status: scenario.status,
      price_direction: direction(obs('price.trend')?.band),
      onchain_direction: direction(active?.band),
      price_change_7d_pct: token(obs('price.7d')?.observed),
      price_change_30d_pct: token(obs('price.30d')?.observed),
      price_change_90d_pct: token(obs('price.90d')?.observed),
      active_addresses_change_30d_pct: token(active?.observed),
      active_addresses_percentile: token(active?.percentile),
      active_addresses_band: token(active?.band),
      valid_feature_count: String(FEATURE_SPECS.length - unavailable.length),
      missing_feature_count: String(unavailable.length),
      analysis_zh: marketSentence(scenario, features, 'zh'),
      analysis_en: marketSentence(scenario, features, 'en'),
      basis_zh: regime.basis.zh,
      basis_en: regime.basis.en,
      also_matched_rule_ids: JSON.stringify(scenario.alsoMatched),
      evidence_json: JSON.stringify({ regime: regime.evidence, scenario: scenario.participants }),
      data_issues_json: JSON.stringify(Object.fromEntries(unavailable)),
      quality_status: regime.status === 'unknown' ? 'unknown' : unavailable.length ? 'partial' : 'ok',
    })
  }
  const rows = [...price.byDay.keys()].sort().map((dt) => save(dt, false))
  if (isFreshRun(input, price)) {
    const dt = lastDay(price)
    rows.push(save(dt, true))
  }
  return publishAds(input, TABLE, rows, metricSources(permitted, [...permitted.keys()]), [
    { name: 'restricted-features', zh: '推荐费率和矿池集中度及其间接场景证据排除。缺失或许可未经确认的其他来源也被排除。' },
    { name: 'rainbow-fit', zh: '彩虹区号在拟合窗结束前排除。回填的真实数据到达时间未知。' },
  ], [...permitted.values()].some((metric) => metric.stale))
}
