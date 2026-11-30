# BTC 市场分析特征

特征数量是 33，来自 FEATURE_SPECS，不把历史说法写死。
每个历史日期只使用截至该日的观测重新计算。分位也只用该日当时看得到的历史。
失败行保留，取值是 null。不会把缺失填成 0，也不会把失败写成 mid。
calculation_mode 全部是 retrospective。available_at 为空，因为真实可得时间没有被保存。
这张表不能单独被说成满足严格的 point-in-time 回测。
推荐费率和矿池集中度的行在，数值不在。难度和区块权重是账本事实的变换。
其余父数据是 Coin Metrics CC BY-NC 4.0。算力均线上穿不是买入信号。

颗粒度：UTC 观察日 × feature_id。主键：dt, feature_id。

| 字段 | 类型 | 单位 | 窗口 | 说明 |
| --- | --- | --- | --- | --- |
| feature_id | text | — | — | 特征注册表里的稳定 id。数量以 FEATURE_SPECS 为准。  |
| metric_id | text | — | — | 这个特征读取的指标 id。  |
| feature_kind | text | — | — | ownValue、percentChange、signedSum、levelPercentile、drawdown、realizedVol、trend 或 direct。  |
| window_days | number | — | — | 观察窗口的天数。  |
| history_days | number | — | — | 分位所对照的历史长度。方向和绝对档不用分位。  |
| observed_value | number | — | — | 特征函数返回的观测量。失败或未获许可时为 null，不用 0 代替。  |
| percentile | number | — | — | 相对该观察日之前的历史窗口的分位。不足或这个特征本身不分位时为 null。  |
| band | text | — | — | 成功时沿用特征函数的 low、mid、high。失败时为 null，不把缺失写成 mid。  |
| direction | text | — | — | 有符号合计用 inflow、outflow、flat。趋势用 up、down、flat。其他特征没有方向。  |
| previous_direction | text | — | — | 只对有符号合计填写上一个不重叠窗口的方向。  |
| quality_status | text | — | — | ok，或 missing、stale、insufficient-history、expired、uncomputable、withheld-license。  |
| failure_reason | text | — | — | 失败或未开放时的原因。成功时为 null。  |
| source_time | text | — | — | 成功时是观测量 asOf 的 UTC 时间。失败时为 null。  |
| available_at | text | — | — | 生产环境没有保存特征快照，无法恢复真实可得时间，因此为 null。  |
| feature_version | text | — | — | signal-features-v1  |
| calculation_mode | text | — | — | retrospective 表示用截至当天的序列事后重建。它不是当时存档的 observed 快照，也不能单独当成严格的 point-in-time 回测。  |

## 未开放

- fees.rate7：推荐费率未确认再分发许可。
- mining.pool30：矿池集中度未确认再分发许可，标签也是启发式。
