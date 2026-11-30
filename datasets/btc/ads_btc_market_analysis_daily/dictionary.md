# BTC 每日市场分析 · BTC daily market analysis

市场三态和场景由站内规则在获准公开的特征范围内重算。置信度描述当前证据，震荡也可表示方向分化。
Analysis uses the site rules within the public-input scope. Confidence describes evidence and range can include conflicting directions.

颗粒度：UTC 观察日 × 分析身份。主键：dt + analysis_id。

| 字段 | 类型 | 单位 | 窗口 | 说明 |
| --- | --- | --- | --- | --- |
| analysis_id | text | — | — | UTC 日期及规则范围，或真实生产运行的稳定身份。 Stable daily rule identity or production run identity. |
| rule_version | text | — | — | 公开特征范围、三态、场景及特征规则版本。 Public scope, regime, scenario and feature rule versions. |
| market_regime | text | — | — | 牛市 bull、熊市 bear、震荡 range，未知时为空。 Bull, bear, range, or null when unknown. |
| regime_status | text | — | — | 三态规则可判定性。 Regime rule availability. |
| confidence | text | — | — | 规则的证据等级。 Evidence confidence grade. |
| regime_rule_id | text | — | — | 三态判定规则 ID。 Regime rule ID. |
| scenario_rule_id | text | — | — | 公开输入的场景规则 ID。 Scenario rule ID for public inputs. |
| scenario_status | text | — | — | 场景判断可用性。 Scenario availability. |
| price_direction | text | — | — | 多窗口价格方向。 Multi-window price direction. |
| onchain_direction | text | — | — | 链上活跃度变化的方向。 Direction of on-chain activity change. |
| price_change_7d_pct | number | percent | — | 7 日价格涨跌幅。 Seven-day price change. |
| price_change_30d_pct | number | percent | — | 30 日价格涨跌幅。 Thirty-day price change. |
| price_change_90d_pct | number | percent | — | 90 日价格涨跌幅。 Ninety-day price change. |
| active_addresses_change_30d_pct | number | percent | — | 活跃地址数 30 日变化。 Thirty-day active address change. |
| active_addresses_percentile | number | fraction | — | 活跃地址变化在截至该观察日的历史分布中的分位。 Percentile of activity change in its trailing distribution. |
| active_addresses_band | text | — | — | 活跃度变化分位档。 Percentile band of activity change. |
| valid_feature_count | number | count | — | 可用且获准发布的特征数。 Number of available public features. |
| missing_feature_count | number | count | — | 缺失、历史不足、时点限制或许可限制的现有特征数。 Number of unavailable, time-restricted or withheld features. |
| analysis_zh | text | — | — | 场景句，中文。 Chinese scenario text. |
| analysis_en | text | — | — | 场景句，英文。 English scenario text. |
| basis_zh | text | — | — | 三态判定依据，中文。 Chinese regime basis. |
| basis_en | text | — | — | 三态判定依据，英文。 English regime basis. |
| also_matched_rule_ids | text | — | — | 场景解释器返回的其他命中规则，JSON 数组。 JSON array of other scenario rules matched. |
| evidence_json | text | — | — | 三态证据及场景参与特征，JSON 对象。 JSON object with regime and scenario evidence. |
| data_issues_json | text | — | — | 失败特征 ID 到原因的 JSON 对象。 JSON object mapping unavailable features to their reasons. |
| quality_status | text | — | — | ok、partial 或 unknown。 OK, partial, or unknown. |
| calculation_mode | text | — | — | retrospective 回填，observed 实际生产存档。 Retrospective reconstruction or archived production observation. |
| reference_at | text | — | — | UTC 计算参考时刻。 UTC analysis reference time. |
| calculated_at | text | — | — | 这一修订首次计算的 UTC 时间。 UTC calculation time of this revision. |
| available_at | text | — | — | 生产运行完成计算时的 UTC 时间。历史可得时刻未知，留空。 Time the production result became available. Null when historical availability is unknown. |
| published_at | text | — | — | 行文件不可变。公开时间查对应 Manifest；行内留空。 See the batch manifest for public release time. Immutable rows leave this field null. |
| input_batch | text | — | — | 输入文件内容批次的 SHA-256。 Input file batch SHA-256. |
| production_run_id | text | — | — | GitHub Actions 生产运行 ID。 GitHub Actions production run ID. |
| revision | number | count | — | 相同身份的修订次数，从 1 开始。 Revision of this identity, starting at 1. |

## 未开放

- restricted-features：推荐费率和矿池集中度及其间接场景证据排除。缺失或许可未经确认的其他来源也被排除。
- rainbow-fit：彩虹区号在拟合窗结束前排除。回填的真实数据到达时间未知。
