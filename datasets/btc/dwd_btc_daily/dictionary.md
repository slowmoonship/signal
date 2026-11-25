# dwd_btc_daily

中文名：BTC 日频基础数据。

English name: BTC daily fundamentals.

颗粒度：BTC 网络 × UTC 自然日。每个日期一行。主键是 `dt`。

列数：16。其中主键 dt 1 列，业务字段 15 列。

Grain: one row per UTC calendar day of the BTC network. Primary key: `dt`.

Columns: 16. One is the primary key dt, and 15 are business fields.

## 口径边界

- `price_usd` 是日均参考价，不是交易所收盘价。
- `issuance_btc` 与 `issuance_usd` 是矿工发行收入，不含手续费。手续费在 `total_fees_btc`。
- `active_addresses` 是去重地址数，不是真实用户数。
- 交易所流入、流出、净流入和持币量使用数据商的地址聚类，不是可直接验证的链上事实。
- 本表是自然日统计。流通量取当日最后观测，仍不是时点采样表。
- 缺失是空值。`0` 只在上游真的给出 0 时出现。不插值，不向前填充，不把空写成 0。
- 历史起点按各字段的实际覆盖保留，不对齐成同一个第一天。

## Boundaries

- `price_usd` is a daily reference average, not an exchange close.
- `issuance_btc` and `issuance_usd` are miner issuance and exclude fees. Fees are `total_fees_btc`.
- `active_addresses` counts addresses, not people.
- Exchange inflow, outflow, netflow and balance use the provider’s address clusters. Those labels are not directly verifiable chain facts.
- This table is a calendar-day aggregate. Circulating supply is the last observation of that day, and it is still not the point-in-time table.
- Missing values are null. Zero appears only when the upstream value is zero. There is no interpolation, forward fill, or null-as-zero.
- Each field keeps its own first date.

## 字段

### price_usd

UTC 自然日内参考交易所美元报价的算术平均，是日均参考价，不是交易所收盘价，也不是美股收盘时刻的价格。

Arithmetic mean of reference-exchange USD quotes inside the UTC day. A daily reference average, not an exchange close and not the US-equity-close print.

Coin Metrics 依据其参考交易所行情聚合出的 00:00–24:00 UTC 区间内全部美元报价的算术平均。既不是收盘价，也不是成交量加权价。

Arithmetic mean of the reference-exchange USD quotes within 00:00–24:00 UTC, aggregated by Coin Metrics from its reference exchange feed. It is not a closing price and not a volume-weighted average.

- 单位 / unit: usd
- 聚合 / aggregation: mean
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics PriceUSD https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### market_cap_usd

沿用 Coin Metrics 已发布的流通市值，不用本表的价格和流通量重算。

Coin Metrics circulating market cap as published. Not recomputed from this table’s price and supply.

由 Coin Metrics 给出，为流通量 × 该 UTC 自然日最后观测价格。此处原样展示：Signal 不用自己的供应量与价格序列重算，因此末位数字可能与"流通量 × 价格"略有出入。

Published by Coin Metrics as circulating supply × price at the last observation of the UTC day. Shown here unmodified: Signal does not recompute it from its own supply and price series, so it may differ in the last digits from Supply × Price.

- 单位 / unit: usd
- 聚合 / aggregation: last
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics CapMrktCurUSD https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=CapMrktCurUSD&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### circulating_supply_btc

该 UTC 日的最后观测，不是日均。它仍按自然日对齐，不是后续时点采样表里的采样。

Last observation of the UTC day, not a daily mean. It is still aligned to the calendar day and is not the later point-in-time table.

区块补贴产出的累计计数，取自数据源的日频序列，按每个 UTC 自然日的最后观测值记录。这是"存在多少枚币"的计数，不是估值。

Cumulative count of block subsidy outputs, taken from the source’s daily series and reported as the last observation of each UTC day. This is a count of coins that exist, not a valuation.

- 单位 / unit: btc
- 聚合 / aggregation: last
- 窗口 / window: point
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics SplyCur https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=SplyCur&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### active_addresses

当日出现在交易输入或输出中的去重地址数，不是真实用户数。

Distinct addresses that appeared in a transaction input or output that day. Not a count of people.

按 UTC 自然日统计的去重地址数：某地址当日只要出现在任一确认交易的输入或输出中，当天就计一次。它不区分该地址当日转的是 1 聪还是一大笔余额。

Distinct address count per UTC day: an address counts once for the day if it appears as an input or an output address in any transaction confirmed that day. Reported by the source as a daily count. One address is still one address whether it moved one satoshi or a large balance.

- 单位 / unit: count
- 聚合 / aggregation: sum
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics AdrActCnt https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=AdrActCnt&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### tx_count

当日确认的交易笔数，不是转账的 BTC 数量。

Confirmed transactions that day, not the amount of BTC moved.

确认时间落在该 UTC 自然日内的交易笔数。不含未确认交易，也不含被内存池丢弃的交易。它不是 BTC 转账量，也不是未花费输出个数。

Count of transactions whose confirmation falls inside the UTC day. Excludes unconfirmed transactions and transactions that were dropped from the mempool. Not transaction volume in BTC, and not the number of unspent outputs.

- 单位 / unit: count
- 聚合 / aggregation: sum
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics TxCnt https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=TxCnt&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### block_count

区块时间戳落在该 UTC 日的区块数。

Blocks whose timestamp falls in the UTC day.

区块时间戳落在该 UTC 自然日内的区块数。长期来看每天接近 144 个；偏低说明有区块没挖出来，或该日在边界处被截断。

Count of blocks whose block timestamp falls inside the UTC day. Long-run this sits near 144 per day; a shortfall means blocks were missed or the day was cut short at the boundary.

- 单位 / unit: blocks
- 聚合 / aggregation: sum
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics BlkCnt https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=BlkCnt&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### hashrate_hs

上游 HashRate 以 TH/s 发布，Signal 乘以 10¹² 后记为 H/s。这是单位换算，不是另一条序列。超过 2^53 的值与站内 JSON 一样，只保留二进制双精度能表示的值。

The upstream HashRate is in TH/s. Signal multiplies by 10^12 and stores H/s. Values above 2^53 keep the same binary64 value as the site JSON.

取数据源算力估计的日均值，并换算为每秒哈希次数：该数据源以 TH/s 发布，Signal 乘以 10¹²——原始值大约是十亿这个数量级，只有换算之后才能与其他算力口径比较。该估计本身是模型推导的：由出块难度所隐含的工作量与实际出块间隔反推算力，因此一段运气特别好或特别差的出块会让它偏移。它与 mempool.space 的难度调整预估不是同一口径——后者假设未来一个调整周期内算力恒定。

Daily mean of the source’s hashrate estimate, converted to hashes per second. The source reports TH/s, so Signal multiplies by 10¹² — the value as published is roughly a billion, and only after conversion is it comparable with other hashrate figures. The estimate itself is model-based: it infers hashrate from the work implied by block difficulty and the observed block interval, so a stretch of unusually lucky or unlucky blocks shifts it. Not the same measure as mempool.space’s difficulty-adjustment projection, which assumes a fixed hashrate over the coming retarget window.

- 单位 / unit: hashrate
- 聚合 / aggregation: mean
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics HashRate https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=HashRate&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### issuance_btc

矿工发行收入，只计区块补贴，不含交易手续费。

Miner issuance: block subsidy only. Transaction fees are not included.

该 UTC 自然日挖出的每个区块的补贴之和：2012-11-28 减半前每块 50 BTC，其后 25，2016-07-09 后 12.5，2020-05-11 后 6.25，2024-04-20 后 3.125。每个区块只计一次补贴，与其中打包了多少笔交易无关。

Sum of the subsidy of every block mined in the UTC day: 50 BTC per block before the 2012-11-28 halving, 25 until 2016-07-09, 12.5 until 2020-05-11, 6.25 until 2024-04-20, and 3.125 since. One subsidy per block no matter how many transactions the block carries.

- 单位 / unit: btc
- 聚合 / aggregation: sum
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics IssTotNtv https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=IssTotNtv&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### issuance_usd

发行收入的美元计价，同样不含手续费。不是矿工总收入。

Issuance valued in USD. Fees are excluded. This is not total miner revenue.

该 UTC 自然日的发行量 × 同日美元日均价，由数据源聚合给出。这里用的是与"价格"指标相同的日均价，因此并不是逐个区块在其出块时刻的估值。

Issued BTC for the UTC day × the daily mean USD price for the same day, aggregated by the source. It uses the same daily mean price as the Price metric, so it is not a valuation of each block at the moment it was mined.

- 单位 / unit: usd
- 聚合 / aggregation: sum
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics IssTotUSD https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=IssTotUSD&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### total_fees_btc

当日交易手续费合计，单位 BTC。不与发行收入相加。

Sum of transaction fees that day, in BTC. Not added to issuance.

该 UTC 自然日确认的每笔交易 fee 字段求和，单位 BTC（数据源以 BTC 而非聪计价）。按交易计一次：一笔含多个输出的交易也只付一次手续费。不含区块补贴。

Sum of the fee field of every transaction confirmed that UTC day, in BTC — the source reports fees in BTC, not satoshis. Counted once per transaction: a transaction with many outputs still pays its fee once. Excludes the block subsidy.

- 单位 / unit: btc
- 聚合 / aggregation: sum
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics FeeTotNtv https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=FeeTotNtv&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### exchange_inflow_btc

数据商标成交易所地址的当日流入。聚类标签不是可直接验证的链上事实。不能由净流入反推。

BTC the provider labels as flowing into exchange addresses that day. The cluster is not an on-chain fact. It is not inferred from netflow.

- 单位 / unit: btc
- 聚合 / aggregation: sum
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics FlowInExNtv https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=FlowInExNtv&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### exchange_outflow_btc

数据商标成交易所地址的当日流出。聚类标签不是可直接验证的链上事实。不能由净流入反推。

BTC the provider labels as flowing out of exchange addresses that day. The cluster is not an on-chain fact. It is not inferred from netflow.

- 单位 / unit: btc
- 聚合 / aggregation: sum
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics FlowOutExNtv https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=FlowOutExNtv&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### exchange_netflow_btc

FlowInExNtv − FlowOutExNtv。任一父序列当天缺失则为空。正数表示按该聚类净流入。

FlowInExNtv minus FlowOutExNtv. A missing parent makes the day null. Positive means net inflow under that clustering.

FlowInExNtv(t) − FlowOutExNtv(t)，按 UTC 自然日求和，单位 BTC，由 Signal 用两条已发布的上游序列相减得到。哪些地址算交易所地址，由数据商自己的聚类决定，因此"交易所"与"其他持有者"的划分沿用该数据商的归类方式，而非链上可查的事实。任一序列当天缺失，该天记为 null。

FlowInExNtv(t) − FlowOutExNtv(t), summed over the UTC day, in BTC. Computed by Signal from two published source series. Which addresses count as exchange addresses is the source provider’s own clustering, so the split between "exchange" and "other holder" follows that provider’s classification rather than anything the chain itself records. Where either series is missing a day, that day is null.

- 单位 / unit: btc
- 聚合 / aggregation: sum
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics FlowInExNtv https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=FlowInExNtv&frequency=1d；Coin Metrics FlowOutExNtv https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=FlowOutExNtv&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### exchange_balance_btc

数据商标成交易所地址的持币量。聚类标签不是可直接验证的链上事实。

Balance the provider attributes to exchange addresses. The cluster is not an on-chain fact.

数据源标注为交易所的地址余额之和，取每个 UTC 自然日的最后观测值，单位 BTC。地址归属来自数据商的聚类标注；数据商修订地址表时归属会变，早期数值也会被一并重述。

Sum of the balances of the source’s exchange-labelled addresses, as the last observation of each UTC day, in BTC. Address-to-exchange attribution comes from the provider’s cluster labels; it changes when the provider revises its address list, and such revisions also restate earlier values.

- 单位 / unit: btc
- 聚合 / aggregation: last
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics SplyExNtv https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=SplyExNtv&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

### mvrv

Coin Metrics 的 CapMVRVCur。免 key 层不提供已实现市值本身，本列不反推那个数。

Coin Metrics CapMVRVCur. The free tier does not publish realised cap itself, and this column does not invent it.

由 Coin Metrics 以 CapMVRVCur 给出：流通量 × 当前价格，除以已实现市值。已实现市值按每枚币最后一次移动时的价格逐枚累加，因此这个比值回答的是今天的价格离持有者实际付出的成本有多远，而不是价格还能涨到多高。免 key 接口不返回 CapRealUSD 本身。链上平均成本用流通市值除以 CapMVRVCur 再除以流通量，就是这个定义，不是市场价格的均线。

Published by Coin Metrics as CapMVRVCur: circulating supply × current price, divided by realised cap. Realised cap is accumulated as supply times price at the time each coin is last moved, so the ratio answers "how far is today’s price from what holders actually paid", not "how high can price go". The free API does not return CapRealUSD itself. The dollar cost published as btc-realized-price is circulating market cap divided by CapMVRVCur and by circulating supply, which is that definition. It is not a moving average of the market price.

- 单位 / unit: index
- 聚合 / aggregation: last
- 窗口 / window: calendar-day-utc
- 存储类型 / storage: double，空值在 CSV 中是空字段，在 Parquet 中是 null
- 来源 / source: Coin Metrics CapMVRVCur https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=CapMVRVCur&frequency=1d
- 许可 / license: CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/
- 商业使用 / commercial use: 不允许 / not allowed

## 未开放

以下字段因来源或父序列限制，没有放进下载文件。

无。


## 本版本不纳入

- 推荐费率 / Recommended fee rate
- 链尖区块权重 / Chain-tip block weight
- 链尖区块交易笔数 / Chain-tip block transaction count
- 链尖区块难度 / Chain-tip difficulty
- 矿池集中度 / Pool concentration
- Strategy 与 MSTR / Strategy and MSTR
- 估值与周期的派生指标、市场特征、每日判定和定投回测 / Derived valuation, market features, daily readings, and DCA backtests
