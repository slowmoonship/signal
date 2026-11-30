# BTC 估值与周期指标

这张表同时给出最终指标、计算它用到的中间量和事件标记。
公式以 packages/metrics 为准。和已发布 JSON 逐位相同的格子保留原文。
每一天只用公式规定的历史窗口。彩虹图例外：拟合系数冻结在 2012-01-01 至 2017-12-31，窗口内的日期带有未来信息标记。
MVRV、NUPL、已实现价格和成本偏离都从 CapMVRVCur 推导。realized_cap_derived_usd 不是 CapRealUSD 原文。
Pi Cycle 和算力丝带的交叉只在前后两个 UTC 日都有值时判断。上穿不是买入信号。
200 周均线使用周日价格。730 日均线是另一列。
发行收入不包括手续费。交易所标签是启发式。
父数据的许可是 CC BY-NC 4.0，衍生列继承这个限制。

颗粒度：BTC × UTC 自然日。主键：dt。

| 字段 | 类型 | 单位 | 窗口 | 说明 |
| --- | --- | --- | --- | --- |
| return_7d_pct | number | percent | 7 calendar days | 价格相对 7 个 UTC 日前的百分比变化。价格本身已经是变化量的指标不会再被拿来算一次。  |
| return_30d_pct | number | percent | 30 calendar days | 价格相对 30 个 UTC 日前的百分比变化。  |
| return_90d_pct | number | percent | 90 calendar days | 价格相对 90 个 UTC 日前的百分比变化。  |
| drawdown_ath_pct | number | percent | expanding | 相对截至当日最高价的回撤，单位是百分比，0 或负数。  |
| drawdown_90d_pct | number | percent | 90 days | 相对近 90 日窗口内最高价的回撤。窗口外的高点不参与。  |
| volatility_30d_ann_pct | number | percent | 30 returns | 由相邻正价格的对数收益得到的 30 日样本标准差，再乘以 sqrt(365) 变成百分比。  |
| ahr999 | number | index | 200 days | 九神 AHR999：(价格 / 200 日调和定投成本) × (价格 / 指数估值)。  |
| ahr999_dca_cost_200d_usd | number | usd | 200 days | 200 个 UTC 日、每日投入 1 单位的调和平均持仓成本。不是算术平均，也不是几何平均。  |
| ahr999_model_price_usd | number | usd | age | 九神公布的指数估值 10^(5.84·log10(币龄) − 17.01)。系数不在这里重新估计。  |
| rainbow_zone | number | zone | frozen fit | Signal 自有彩虹图的区号，1 到 9。不是第三方彩虹图的区间名称，也不是价格预测。  |
| rainbow_model_price_usd | number | usd | frozen fit | 彩虹拟合线的价格：10^(a + b·log10(币龄))。  |
| rainbow_residual | number | log10 | frozen fit | log10(价格) 减去 log10(拟合价格)。单位是以 10 为底的对数，不是美元。  |
| rainbow_standardized_residual | number | sigma | frozen fit | 对数残差除以拟合窗口残差的样本标准差。区号由它和固定边界决定。  |
| rainbow_uses_later_prices | number | flag | 2017-12-31 | 1 表示这一天落在拟合窗口内，模型用到了不晚于 2017-12-31、但晚于当天的价格。不能把它当成当天已经知道的预测。0 表示拟合窗口已经全部落在当天之前。  |
| rainbow_boundary_neg2_usd | number | usd | frozen fit | 彩虹拟合线 -2 倍样本标准差处的价格，单位美元。  |
| rainbow_boundary_neg1_5_usd | number | usd | frozen fit | 彩虹拟合线 -1.5 倍样本标准差处的价格，单位美元。  |
| rainbow_boundary_neg1_usd | number | usd | frozen fit | 彩虹拟合线 -1 倍样本标准差处的价格，单位美元。  |
| rainbow_boundary_neg0_5_usd | number | usd | frozen fit | 彩虹拟合线 -0.5 倍样本标准差处的价格，单位美元。  |
| rainbow_boundary_0_5_usd | number | usd | frozen fit | 彩虹拟合线 0.5 倍样本标准差处的价格，单位美元。  |
| rainbow_boundary_1_usd | number | usd | frozen fit | 彩虹拟合线 1 倍样本标准差处的价格，单位美元。  |
| rainbow_boundary_1_5_usd | number | usd | frozen fit | 彩虹拟合线 1.5 倍样本标准差处的价格，单位美元。  |
| rainbow_boundary_2_usd | number | usd | frozen fit | 彩虹拟合线 2 倍样本标准差处的价格，单位美元。  |
| mvrv | number | index | point | Coin Metrics CapMVRVCur。流通市值除以已实现市值。本列直接使用已发布指标，不再反推。  |
| mvrv_zscore | number | z | expanding | (市值 − 已实现市值) / 市值自第一条有效观测起的样本标准差。不是对 MVRV 比值做 z-score。  |
| nupl | number | index | point | 1 − 1/MVRV。只在 MVRV 是市值 / 已实现市值时与这个定义相同。  |
| realized_cap_derived_usd | number | usd | point | 由流通市值 / MVRV 得到的已实现市值。这是推导值，不是上游直接给出的 CapRealUSD。  |
| realized_price_usd | number | usd | point | 已实现市值 / 流通量，也就是流通市值 / (MVRV × 流通量)。  |
| realized_premium_pct | number | percent | point | (价格 / 已实现价格 − 1) × 100。  |
| sma_200d_usd | number | usd | 200 days | 含当日在内的 200 个 UTC 日价格算术平均。缺一天则整窗为 null。  |
| mayer_multiple | number | multiple | 200 days | 价格 / 200 日算术平均。  |
| sma_111d_usd | number | usd | 111 days | 111 日价格算术平均。Pi Cycle 的快线。  |
| sma_350d_usd | number | usd | 350 days | 350 日价格算术平均。不是慢线本身。  |
| pi_cycle_slow_line_usd | number | usd | 350 days | 350 日均线乘以 2。  |
| pi_cycle_ratio | number | ratio | 111/350 | 111 日均线 / (2 × 350 日均线)。已发布的 pi-cycle-top 就是这个比值。  |
| pi_cycle_cross | number | flag | previous UTC day | 1 表示这一天向上穿过 1，0 表示前一个 UTC 日和当日都有值但没有上穿。缺日不是交叉。这不是买入信号。  |
| sma_200w_usd | number | usd | 200 ISO weeks | 200 个已完成 ISO 周的周日价格算术平均。周中保持最近一个周日的值。不是 1400 日均线。  |
| sma_730d_usd | number | usd | 730 days | 正好 730 个 UTC 日的算术平均。不按闰年改成 731，也不用 200 周均线代替。  |
| ma_2y_multiple | number | multiple | 730 days | 价格 / 730 日均线。已发布的 ma-2y 就是这个倍数。  |
| ma_2y_upper_band_usd | number | usd | 730 days | 730 日均线的 5 倍。  |
| issuance_revenue_usd | number | usd | calendar day | 矿工发行收入的美元值。不包括手续费。直接使用已发布的 miner-revenue-usd。  |
| issuance_revenue_sma_365d_usd | number | usd | 365 days | 含当日在内的 365 日发行收入算术平均。  |
| puell_multiple | number | multiple | 365 days | 当日发行收入 / 365 日平均。  |
| hashrate_sma_30d_hs | number | H/s | 30 days | 算力的 30 日算术平均，单位 H/s。  |
| hashrate_sma_60d_hs | number | H/s | 60 days | 算力的 60 日算术平均，单位 H/s。  |
| hash_ribbons_ratio | number | ratio | 30/60 | 30 日算力均线 / 60 日算力均线。已发布的 hash-ribbons 就是这个比值。上穿不是买入信号。  |
| hash_ribbons_cross | number | flag | previous UTC day | 1 表示 30 日均线这一天向上穿过 60 日均线，0 表示前后两个 UTC 日都有值但没有上穿。缺日不是交叉。  |
| exchange_netflow_7d_btc | number | btc | 7 days | 含当日在内的 7 日交易所净流入合计，单位 BTC。保留符号，不再换成百分比。  |
| exchange_netflow_30d_btc | number | btc | 30 days | 含当日在内的 30 日交易所净流入合计，单位 BTC。  |
| exchange_balance_change_30d_pct | number | percent | 30 calendar days | 交易所余额相对 30 个 UTC 日前的百分比变化。  |
| active_addresses_change_30d_pct | number | percent | 30 calendar days | 活跃地址数相对 30 个 UTC 日前的百分比变化。地址不是用户。  |
| tx_count_change_30d_pct | number | percent | 30 calendar days | 确认交易笔数相对 30 个 UTC 日前的百分比变化。  |
