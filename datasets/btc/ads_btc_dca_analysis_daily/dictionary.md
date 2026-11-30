# BTC 定投回测统计 · BTC DCA research statistics

定投等待时间按完整起点窗口逐日回算。均值和分位只统计已达标样本。未达标样本为右删失，缺价样本另计。未计手续费、滑点及税。
Daily holding periods are reconstructed over complete start windows. Wait statistics include reached cohorts only, with right-censored and invalid paths reported separately.

颗粒度：UTC 观察日 × 定投研究身份。主键：dt + record_id。

| 字段 | 类型 | 单位 | 窗口 | 说明 |
| --- | --- | --- | --- | --- |
| record_id | text | — | — | 观察日及公式版本，或稳定的生产运行身份。 Stable day and formula identity or production run identity. |
| lookback_days | number | days | — | 候选起点日历窗口。 Calendar start-date window. |
| daily_investment_usd | number | usd | — | 每日投入美元。 Daily investment in USD. |
| target_return_pct | number | percent | — | 首次严格超过的收益率目标。 Return target to exceed strictly. |
| total_cohorts | number | count | — | 窗口内全部起点日。 All candidate start dates in the window. |
| completed_cohorts | number | count | — | 截至观察日已首次超过目标的起点。 Cohorts reaching the target as of the observation date. |
| censored_cohorts | number | count | — | 路径有效且尚未超过目标的起点。 Valid paths that have not attained the return target. |
| invalid_cohorts | number | count | — | 达标前遇到缺价或非正价格的起点。 Cohorts encountering a missing or nonpositive price before attainment. |
| completed_ratio | number | fraction | — | 已达标 / 全部起点，含作废起点在分母。 Reached cohorts divided by all start dates, including invalid starts. |
| max_wait_days | number | days | — | 已达标样本的最长等待天数。 Maximum wait in completed cohorts. |
| min_wait_days | number | days | — | 已达标样本的最短等待天数。 Minimum wait in completed cohorts. |
| mean_wait_days | number | days | — | 已达标样本等待天数的算术平均。 Arithmetic mean wait in completed cohorts. |
| median_wait_days | number | days | — | 已达标样本等待天数的最近秩中位数。 Nearest-rank median wait in completed cohorts. |
| p25_wait_days | number | days | — | 已达标样本等待天数的最近秩 P25。 Nearest-rank P25 wait in completed cohorts. |
| p75_wait_days | number | days | — | 已达标样本等待天数的最近秩 P75。 Nearest-rank P75 wait in completed cohorts. |
| p90_wait_days | number | days | — | 已达标样本等待天数的最近秩 P90。 Nearest-rank P90 wait in completed cohorts. |
| p95_wait_days | number | days | — | 已达标样本等待天数的最近秩 P95。 Nearest-rank P95 wait in completed cohorts. |
| worst_start_date | text | — | — | 最长已达标等待的起点，同值时取最早起点。 Start of the longest completed wait. Ties use the earliest start. |
| worst_passage_date | text | — | — | 最长等待起点的首次达标日。 First attainment day for the longest completed wait. |
| formula_version | text | — | — | 定投计算规则版本。 DCA computation rule version. |
| quality_status | text | — | — | ok、partial（有作废起点）或 no-completion（尚无达标样本）。 OK, partial with invalid cohorts, or no completion. |
| calculation_mode | text | — | — | retrospective 回填，observed 实际生产存档。 Retrospective reconstruction or archived production observation. |
| reference_at | text | — | — | UTC 计算参考时刻。 UTC analysis reference time. |
| calculated_at | text | — | — | 这一修订首次计算的 UTC 时间。 UTC calculation time of this revision. |
| available_at | text | — | — | 生产运行完成计算时的 UTC 时间。历史可得时刻未知，留空。 Time the production result became available. Null when historical availability is unknown. |
| published_at | text | — | — | 行文件不可变。公开时间查对应 Manifest；行内留空。 See the batch manifest for public release time. Immutable rows leave this field null. |
| input_batch | text | — | — | 输入文件内容批次的 SHA-256。 Input file batch SHA-256. |
| production_run_id | text | — | — | GitHub Actions 生产运行 ID。 GitHub Actions production run ID. |
| revision | number | count | — | 相同身份的修订次数，从 1 开始。 Revision of this identity, starting at 1. |
