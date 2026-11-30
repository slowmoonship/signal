# BTC 每日指标判定 · BTC daily metric status

沿用指标详情页的状态词和判定依据。市场状态、数据质量和计算限制分别保存。状态词用于描述读数。
Uses the site metric readings and explanations. Market position, data quality and calculation limits are recorded separately.

颗粒度：UTC 观察日 × BTC 指标 × 判定身份。主键：dt + record_id。

| 字段 | 类型 | 单位 | 窗口 | 说明 |
| --- | --- | --- | --- | --- |
| record_id | text | — | — | 指标、日期及规则版本，或指标与生产运行的稳定身份。 Stable metric-day-rule identity or production run identity. |
| metric_id | text | — | — | 注册表指标 ID。 Metric registry ID. |
| metric_category | text | — | — | 注册表分类。 Metric registry category. |
| value | number | metric_unit | — | 日读数，缺失保留 NULL。 Daily reading. Missing values are null. |
| unit | text | — | — | 注册表中的数值单位。 Registry unit for the value. |
| formatted_zh | text | — | — | 站内中文显示格式。 Chinese site display. |
| formatted_en | text | — | — | 站内英文显示格式。 English site display. |
| status_code | text | — | — | 版本化状态词的英文标识。无有效判定时为空。 English status word identifier, null when unavailable. |
| status_zh | text | — | — | 原始中文状态词。 Original Chinese status word. |
| status_en | text | — | — | 原始英文状态词。 Original English status word. |
| basis_kind | text | — | — | 规则的阈值、分位、流向或变化类型。 Threshold, percentile, flow or change rule kind. |
| basis_zh | text | — | — | 站内中文判定依据。 Chinese site explanation. |
| basis_en | text | — | — | 站内英文判定依据。 English site explanation. |
| threshold_lower | number | metric_unit | — | 适用时给出实际判定下限。 Lower classification boundary if applicable. |
| threshold_upper | number | metric_unit | — | 适用时给出实际判定上限。 Upper classification boundary if applicable. |
| reference_value | number | reference_unit | — | 适用时给出参考比值或链上平均成本。 Applicable reference ratio or realised price. |
| comparison_pct | number | percent | — | 链上平均成本对应的价格偏离。 Price premium relative to the realised price. |
| reference_metric_id | text | — | — | 参考的是另一指标时，其注册 ID。 Reference metric ID when another metric is used. |
| event_date | text | — | — | Pi Cycle 连续上方区间的已确认上穿日。 Confirmed Pi Cycle crossing date for the current above-line run. |
| observation_at | text | — | — | 数值观测时间。 Value observation time. |
| status_at | text | — | — | 规则依据时间。 Status evidence timestamp. |
| quality_status | text | — | — | ok、missing、stale、expired 或 limited。 OK, missing, stale, expired, or limited. |
| missing_reason | text | — | — | 缺值或无法判定的原因。 Reason a value or status cannot be determined. |
| formula_version | text | — | — | 已有本地公式版本，外部序列没有本地公式时为空。 Local formula version. Null for sources without one. |
| status_rule_id | text | — | — | 站内判定规则 ID。 Site status rule ID. |
| status_rule_version | text | — | — | 站内解释的规则版本。 Site interpretation rule version. |
| calculation_mode | text | — | — | retrospective 回填，observed 实际生产存档。 Retrospective reconstruction or archived production observation. |
| reference_at | text | — | — | UTC 计算参考时刻。 UTC analysis reference time. |
| calculated_at | text | — | — | 这一修订首次计算的 UTC 时间。 UTC calculation time of this revision. |
| available_at | text | — | — | 生产运行完成计算时的 UTC 时间。历史可得时刻未知，留空。 Time the production result became available. Null when historical availability is unknown. |
| published_at | text | — | — | 行文件不可变。公开时间查对应 Manifest；行内留空。 See the batch manifest for public release time. Immutable rows leave this field null. |
| input_batch | text | — | — | 输入文件内容批次的 SHA-256。 Input file batch SHA-256. |
| production_run_id | text | — | — | GitHub Actions 生产运行 ID。 GitHub Actions production run ID. |
| revision | number | count | — | 相同身份的修订次数，从 1 开始。 Revision of this identity, starting at 1. |

## 未开放

- restricted-metrics：推荐费率、矿池集中度、未经确认许可的时点数据及其间接判定排除。
- rainbow-fit：彩虹图在拟合窗结束前留空。回填可能含事后源修订，真实可得时刻未知。
