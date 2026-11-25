# Signal Open Data

正式站仍是 V0.15.0。这一份是本地的 V0.2.0，还没有推送、部署或 Release。

## 这一版交付什么

一张可以下载的表：`dwd_btc_daily`（BTC 日频基础数据）。

颗粒度是 BTC 网络 × UTC 自然日。每个日期最多一行，主键是 `dt`。
数值来自站内已经发布的快照，不另写口径。

| 字段 | 来源 | 要分开看的事 |
|---|---|---|
| price_usd | PriceUSD | 日均参考价，不是交易所收盘价 |
| market_cap_usd | CapMrktCurUSD | 沿用已发布市值 |
| circulating_supply_btc | SplyCur | 当日最后一次观测，仍是自然日字段 |
| active_addresses | AdrActCnt | 活跃地址数，不是用户数 |
| tx_count | TxCnt | 自然日交易笔数 |
| block_count | BlkCnt | 自然日出块数 |
| hashrate_hs | HashRate × 10¹² | 单位是 H/s。存储是 JSON 里的 binary64 |
| issuance_btc | IssTotNtv | 矿工发行，不含手续费 |
| issuance_usd | IssTotUSD | 同上，美元 |
| total_fees_btc | FeeTotNtv | 手续费，单独一列 |
| exchange_inflow_btc | FlowInExNtv | 父序列。交易所标签是聚类，不是链上身份 |
| exchange_outflow_btc | FlowOutExNtv | 同上 |
| exchange_netflow_btc | 流入减流出 | 派生。不能从净流入反推两个父序列 |
| exchange_balance_btc | SplyExNtv | 聚类余额 |
| mvrv | CapMVRVCur | 直接采用上游比值，不用它反推已实现市值 |

不纳入：推荐费率、链尖区块权重、链尖交易笔数、链尖难度、矿池集中度、Strategy / MSTR，以及后面的派生表。

空值是空字段，不是 0。各字段保留自己的起点，不补齐，不插值。

## 文件

唯一入库副本：

```
datasets/catalog.json
datasets/btc/dwd_btc_daily/
  full.csv
  full.parquet
  schema.json
  dictionary.md
  quality.json
  LICENSE.md
  sample.json
  manifest.json
  daily/YYYY-MM-DD/delta.zip          上线之后才会出现
```

站点构建时把 `datasets/` 镜像到 `apps/web/public/datasets/`。镜像不入库。
下载地址挂在 `/signal/datasets/btc/dwd_btc_daily/`。目录页是 `/signal/datasets/`。

## 增量

协议名 `signal-opendata-delta-v1`。

- 工作区里的 `full.csv` / `full.parquet` 是当前全量。
- `manifest.baseline` 记下第一次发布的 sha256，之后不改写。基线字节留在引入那个哈希的提交里，不在工作区再放一份。
- 增量包一旦写好就不覆盖。同一天再次发布写到 `daily/YYYY-MM-DD/rN/`。
- 增量是整行替换。删除操作留在协议里，日更不主动删日期。
- 上游少了一天，保留旧行。某个格子新值是空而旧值不是空，保留旧值。这是合并，不是向前填充。
- 列发生变化时，增量带上全部行，方便把新列重建出来。
- 重复执行且 CSV 与质量报告都没变，状态是 `unchanged`，不重写数据集目录。
- 第一次发布 `isBackfilled: true`，`deltas` 为空。不补造历史上的每日包。
- 逐日 `ingested_at` 没有存过就保持空。每个字段有整段序列的 `sourceTime` 和 `ingestedAt`。
- 基线加上之后的增量，可以还原最新全量。

## 许可

数据许可和代码许可分开。`datasets/btc/dwd_btc_daily/LICENSE.md` 只约束数据。

已开放字段来自 Coin Metrics Community，许可是 CC BY-NC 4.0，必须署名 Coin Metrics，不能用于商业用途。
派生字段沿用父数据的约束。

仓库没有把这张表声明成 MIT、CC0 或无条件可商用。
mempool.space 没有公开许可。某列的已发布来源一旦落在它上面，该列整列不进入下载。

## 日更

仍用现有 GitHub Actions（UTC 04:37，北京时间 12:37，运行可以晚于计划时刻）。
采集和体检之后，用同一批 `public/data` 导出。导出不再请求 BTC。
导出失败不让站点更新停下来，也不提交半份 `datasets/`。

这一步只写进工作流，还没有推送，所以线上还没有跑过。

## 路线图

只有 V0.2.0 做了。下面这些都还没有数据文件，页面上标成规划中，没有下载链接。

| 版本 | 内容 | 状态 |
|---|---|---|
| V0.2.0 | BTC 日频基础数据 `dwd_btc_daily`，目录页与详情页 | 本地完成，未发布 |
| V0.2.1 | 每日时点采样 | 待开发 |
| V0.2.2 | 估值与周期 | 待开发 |
| V0.2.3 | 市场分析特征 | 待开发 |
| V0.2.4 | 每日市场分析 | 待开发 |
| V0.2.5 | 每日指标判定 | 待开发 |
| V0.2.6 | 定投回测统计 | 待开发 |
| V0.2.7 | 质量与血缘 | 待开发 |
| V0.2.8 | Python、DuckDB、Jupyter 示例 | 待开发 |
| V0.3.0 | Strategy 候选表 | 候选，未做 |
