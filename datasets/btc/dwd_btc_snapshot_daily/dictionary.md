# BTC 每日时点采样

每一行是一天的计划采样，不是 UTC 自然日的汇总。
scheduled_at 永远是当天 04:37:00Z。它是采集计划，也是历史回填使用的理论时刻。
observed_at 保持为空：逐行采集时间没有保存，不能用区块时间代替。
难度、权重、交易笔数的时间戳不同，就在各自的时间列写明，并把 block_fields_aligned 标成 split。split 时不要把三列读成同一个区块。
推荐费率只在 Signal 开始采样后才有，且许可未确认，不进入本表。矿池集中度同样不进入。

颗粒度：BTC 主网 × 每日计划采样。主键：dt。

| 字段 | 类型 | 单位 | 窗口 | 说明 |
| --- | --- | --- | --- | --- |
| scheduled_at | text | — | point | 计划采样时刻。GitHub Actions 的 cron 是每天 04:37 UTC。历史回填用的也是这个理论时刻，它不是当天的真实采集时间。  |
| observed_at | text | — | point | 逐行真实采集时间没有保存。历史回填不能把区块时间或计划时刻写成采集时间，所以这一列保持为空。序列级 ingestedAt 写在质量报告里。  |
| block_timestamp | text | — | point | 难度读数所在区块的时间。没有难度时用权重，再没有才用交易笔数。这是区块自己的时间，不是采集时间。  |
| block_height | number | count | point | 只在回填缓存里存在与该区块时间戳完全相同、且没有第二个高度的记录时填写。对不上就空着，不推测。  |
| difficulty | number | difficulty | point | 该区块的挖矿难度，沿用 Blockstream 对 nBits 的读数。  |
| block_weight_wu | number | wu | point | 该次采样读到的区块权重，单位是 weight unit。  |
| block_weight_timestamp | text | — | point | 权重读数的区块时间。与 block_timestamp 相同则留空，避免用同一个时间假装两次读取是同一区块。  |
| block_tx_count | number | count | point | 该次采样读到的区块交易笔数。源文件没有这一天时留空。  |
| block_tx_timestamp | text | — | point | 交易笔数读数的区块时间。与 block_timestamp 相同，或当天没有交易笔数时留空。  |
| block_fields_aligned | text | — | point | aligned 表示难度、权重、交易笔数里已经有的时间戳相同。split 表示它们不是同一个区块。block_timestamp 属于难度读数；没有难度时才改用权重，再没有才用交易笔数。block_weight_wu 在 block_weight_timestamp 为空时属于 block_timestamp 那一区块，否则属于 block_weight_timestamp。block_tx_count 同样：block_tx_timestamp 为空就属于 block_timestamp，否则属于它自己的时间。缺交易笔数本身不构成 split。  |

## 未开放

- block_hash：已发布的 JSON 和本地回填缓存都没有保存区块哈希。本轮不为了补哈希再请求 Blockstream。
- recommended_hour_fee_sat_vb：推荐费率来自 mempool.space，站点没有确认公开再分发许可。只存在真实采样，也不能用成交费率回填。因此整列不开放。
- mining_pool_hhi：矿池集中度使用 mempool.space 的矿池标签，标签是启发式，且没有确认再分发许可。滚动窗口、未知矿池的处理留在指标说明里，数值不开放。
