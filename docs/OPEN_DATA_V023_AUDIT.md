# V0.2.3 首发增量审计

Pages 部署 [8161913316](https://api.github.com/repos/slowmoonship/signal/deployments/8161913316/statuses) 于 2026-11-30 09:32:10 UTC 记录 success。该次运行日志记录了包含四份增量的提交 ccb3810，部署前已推送。随后公开目录、基线、当前 CSV/Parquet 和增量 ZIP/Parquet 均按 SHA-256 核对通过。原 09:36:11.873 UTC 是稍后的人工确认时刻。新确认记录采用部署成功时间，精确到 GitHub 记录的秒，保留文件原字节。[运行日志](https://github.com/slowmoonship/signal/actions/runs/46390517729/job/141754456600)

逐表按主键对比基线 CSV、ZIP 的 rows.csv 和重建全量。四份增量均只有整行更新，未新增或删除主键。每份增量恰好覆盖基线与全量的不同记录。

| 表 | 行数 | 修订 | 变化 |
|---|---:|---:|---|
| 日频基础数据 | 6,540 | 8 | MVRV 7，价格、市值、发行收入、交易所余额各 1 |
| 时点采样 | 425 | 1 | 区块时间、权重、交易笔数各 1 |
| 估值与周期 | 6,540 | 3,948 | 3,925 行只变动至多 8 ULP，另外 23 行有更大的数值变化 |
| 市场特征 | 215,853 | 657 | 观测值 656（449 个至多 8 ULP），来源时间 1 |

估值表字段计数如下。ULP 列仅用于量化审计中的差异，不是写入时的容差。各行可有多个字段变化。

| 字段 | ≤8 ULP | >8 ULP |
|---|---:|---:|
| rainbow_boundary_neg0_5_usd | 613 | 0 |
| rainbow_boundary_1_usd | 592 | 0 |
| rainbow_boundary_neg1_5_usd | 584 | 0 |
| rainbow_model_price_usd | 585 | 0 |
| rainbow_boundary_2_usd | 593 | 0 |
| rainbow_boundary_neg1_usd | 586 | 0 |
| rainbow_boundary_1_5_usd | 571 | 0 |
| rainbow_boundary_0_5_usd | 554 | 0 |
| rainbow_boundary_neg2_usd | 609 | 0 |
| ahr999_model_price_usd | 584 | 0 |
| ahr999 | 457 | 22 |
| exchange_balance_change_30d_pct, return_7d_pct（各） | 0 | 2 |
| return_30d_pct, return_90d_pct, drawdown_ath_pct, drawdown_90d_pct, rainbow_residual, rainbow_standardized_residual, issuance_revenue_usd（各） | 0 | 1 |
| mvrv, nupl, realized_cap_derived_usd, realized_price_usd, realized_premium_pct（各） | 0 | 7 |
| volatility_30d_ann_pct, ahr999_dca_cost_200d_usd, mvrv_zscore, sma_200d_usd, mayer_multiple, sma_111d_usd, sma_350d_usd, pi_cycle_slow_line_usd, pi_cycle_ratio, sma_200w_usd, sma_730d_usd, ma_2y_multiple, ma_2y_upper_band_usd, issuance_revenue_sma_365d_usd, puell_multiple（各） | 0 | 22 |

用部署前提交 2b64d32 的输入独立重算估值表，重现了 3,940 行旧基线浮点差异，字段集中于两套估值模型及彩虹边界。相同输入下依然出现差异，且 AHR999 模型价只依赖币龄。CI 使用 Node 22.23.5，本地为 22.23.4。旧输入的本地重算对照发布全量时，剩余变化为 AHR999 的 457 行末位差异与 23 行较大差异。价格、市值、发行收入和 MVRV 的修订进入各自滚动或扩展窗口。估值表无元数据变化、空值转换或同一个 binary64 的纯文本改写。比较是在 CSV 与 ZIP 的 CSV 原文中进行，Parquet 没有参与生成这组修订。尚未隔离不同 V8 构建与优化路径的影响，故现有不可变文件全部保留，也未用容差从后续发布中丢弃变化。
