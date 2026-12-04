import {
  AHR999_REFERENCE_HIGH, AHR999_REFERENCE_LOW, computeFeature, FEATURE_SPECS, formatValue, HOME_READ_VERSION, interpretAny, LOCAL_FORMULA_VERSIONS,
  latestKnown, MAX_FEATURE_AGE_DAYS, type FeatureResult, piCrossDay, RAINBOW_FIT_UNTIL, registry,
} from '@slowmoonship/metrics'

import { adsRow, DAY, iso, isFreshRun, lastDay, loadAdsMetrics, metricParents, metricSources, publishAds, timeline, token, type AdsDefinition, type AdsInput } from './ads.js'

const TABLE = {
  id: 'ads_btc_metric_status_daily',
  version: 'V0.2.5',
  nameZh: 'BTC 每日指标判定',
  nameEn: 'BTC daily metric status',
  idField: 'record_id',
  grainZh: 'UTC 观察日 × BTC 指标 × 判定身份',
  method: '以 BTC 指标注册表为范围，先核对父数据许可。按观察日截断现有指标快照，调用 interpretAny 和站内格式化。',
  intro: [
    '沿用指标详情页的状态词和判定依据。市场状态、数据质量和计算限制分别保存。状态词用于描述读数。',
    'Uses the site metric readings and explanations. Market position, data quality and calculation limits are recorded separately.',
  ],
  fields: [
    ['record_id', '指标、日期及规则版本，或指标与生产运行的稳定身份。', 'Stable metric-day-rule identity or production run identity.'],
    ['metric_id', '注册表指标 ID。', 'Metric registry ID.'],
    ['metric_category', '注册表分类。', 'Metric registry category.'],
    ['value', '日读数，缺失保留 NULL。', 'Daily reading. Missing values are null.', 'metric_unit'],
    ['unit', '注册表中的数值单位。', 'Registry unit for the value.'],
    ['formatted_zh', '站内中文显示格式。', 'Chinese site display.'],
    ['formatted_en', '站内英文显示格式。', 'English site display.'],
    ['status_code', '版本化状态词的英文标识。无有效判定时为空。', 'English status word identifier, null when unavailable.'],
    ['status_zh', '原始中文状态词。', 'Original Chinese status word.'],
    ['status_en', '原始英文状态词。', 'Original English status word.'],
    ['basis_kind', '规则的阈值、分位、流向或变化类型。', 'Threshold, percentile, flow or change rule kind.'],
    ['basis_zh', '站内中文判定依据。', 'Chinese site explanation.'],
    ['basis_en', '站内英文判定依据。', 'English site explanation.'],
    ['threshold_lower', '适用时给出实际判定下限。', 'Lower classification boundary if applicable.', 'metric_unit'],
    ['threshold_upper', '适用时给出实际判定上限。', 'Upper classification boundary if applicable.', 'metric_unit'],
    ['reference_value', '适用时给出参考比值或链上平均成本。', 'Applicable reference ratio or realised price.', 'reference_unit'],
    ['comparison_pct', '链上平均成本对应的价格偏离。', 'Price premium relative to the realised price.', 'percent'],
    ['reference_metric_id', '参考的是另一指标时，其注册 ID。', 'Reference metric ID when another metric is used.'],
    ['event_date', 'Pi Cycle 连续上方区间的已确认上穿日。', 'Confirmed Pi Cycle crossing date for the current above-line run.'],
    ['observation_at', '数值观测时间。', 'Value observation time.'],
    ['status_at', '规则依据时间。', 'Status evidence timestamp.'],
    ['quality_status', 'ok、missing、stale、expired 或 limited。', 'OK, missing, stale, expired, or limited.'],
    ['missing_reason', '缺值或无法判定的原因。', 'Reason a value or status cannot be determined.'],
    ['formula_version', '已有本地公式版本，外部序列没有本地公式时为空。', 'Local formula version. Null for sources without one.'],
    ['status_rule_id', '站内判定规则 ID。', 'Site status rule ID.'],
    ['status_rule_version', '站内解释的规则版本。', 'Site interpretation rule version.'],
  ],
} satisfies AdsDefinition

export function exportBtcMetricStatus(input: AdsInput) {
  const { open, price } = loadAdsMetrics(input.dataDir)
  // Separately audited time-of-day and Strategy data are outside this daily BTC series.
  const definitions = registry.byAsset('btc').filter(({ id }) => open.has(id))
  const readDay = timeline(open)
  const rows = [...new Set([...open.values()].flatMap((metric) => [...metric.byDay.keys()]))]
    .sort().flatMap((dt) => records(dt, false))
  if (isFreshRun(input, price)) rows.push(...records(lastDay(price), true))
  return publishAds(input, TABLE, rows, metricSources(open, [...open.keys()]), [
    { name: 'restricted-metrics', zh: '推荐费率、矿池集中度、未经确认许可的时点数据及其间接判定排除。' },
    { name: 'rainbow-fit', zh: '彩虹图在拟合窗结束前留空。回填可能含事后源修订，真实可得时刻未知。' },
  ], [...open.values()].some((metric) => metric.stale))

  function records(dt: string, observed: boolean) {
    const day = readDay(dt, observed)
    const features: Record<string, FeatureResult> = {}
    // The shared interpreter queries only the features required by each reading.
    for (const spec of FEATURE_SPECS) {
      let result: FeatureResult | undefined
      Object.defineProperty(features, spec.id, { get: () => result ??= computeFeature(spec, day) })
    }
    const read = { features, series: day.series }
    return definitions.map((def) => {
      const id = def.id
      const limited = id === 'rainbow-zone' && dt <= RAINBOW_FIT_UNTIL
      const own = day.series[id] ?? []
      const point = observed ? latestKnown(own) : own.at(-1)
      const value = point && (observed || iso(point.ts).slice(0, 10) === dt) ? point.value : null
      const reading = interpretAny(id, read)
      const expired = point !== null && point !== undefined && day.referenceTs - point.ts > MAX_FEATURE_AGE_DAYS * DAY
      const stale = day.stale[id] === true || metricParents(id).some((parent) => day.stale[parent] === true)
      const quality = limited ? 'limited' : stale ? 'stale' : value === null ? 'missing' : expired ? 'expired' : 'ok'
      const status = quality === 'ok' && reading.ok
      // This suffix identifies the retrospective series and survives revisions.
      const recordId = observed ? `observed:${input.production?.id}:${id}` : `${dt}:retrospective:${id}:${HOME_READ_VERSION}`
      const referenceMetric = id === 'btc-realized-premium' ? 'btc-realized-price' : id === 'btc-realized-price' ? id : null
      const reference = referenceMetric === null ? null : day.series[referenceMetric]?.at(-1)
      const premium = id === 'btc-realized-price' ? day.series['btc-realized-premium']?.at(-1) : undefined
      const crossing = status && id === 'pi-cycle-top' ? piCrossDay(own) : null
      return adsRow(input, dt, TABLE.idField, recordId, day.referenceTs, observed, {
        metric_id: id,
        metric_category: def.category,
        value: token(value),
        unit: def.unit,
        formatted_zh: value === null ? null : formatValue(value, def.format, 'zh'),
        formatted_en: value === null ? null : formatValue(value, def.format, 'en'),
        status_code: status ? reading.word.en.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_$/, '') : null,
        status_zh: status ? reading.word.zh : null,
        status_en: status ? reading.word.en : null,
        basis_kind: reading.basisKind,
        basis_zh: status ? reading.basis.zh : null,
        basis_en: status ? reading.basis.en : null,
        threshold_lower: id === 'ahr999' ? String(AHR999_REFERENCE_LOW) : null,
        threshold_upper: id === 'ahr999' ? String(AHR999_REFERENCE_HIGH) : null,
        reference_value: id === 'pi-cycle-top' ? '1' : token(reference?.value),
        comparison_pct: premium && point?.ts === premium.ts ? token(premium.value) : null,
        reference_metric_id: referenceMetric,
        event_date: crossing === null ? null : iso(crossing * DAY).slice(0, 10),
        observation_at: value !== null && point ? iso(point.ts) : null,
        status_at: status && reading.asOf > 0 ? iso(reading.asOf) : null,
        quality_status: quality,
        missing_reason: status ? null : limited ? 'fit-window-incomplete' : quality === 'ok' ? reading.reason : quality,
        formula_version: def.derivation?.kind === 'local' ? LOCAL_FORMULA_VERSIONS[def.derivation.formula] : null,
        status_rule_id: reading.ruleId,
        status_rule_version: reading.ruleVersion,
      })
    })
  }
}
