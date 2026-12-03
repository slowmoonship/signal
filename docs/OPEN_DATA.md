# Signal Open Data

V0.2.3 是 Signal Open Data 的首次公开发布，一次包含 V0.2.0 至 V0.2.3 四张表。
V0.15.0 仍是上一版站点发布，标签保留，不覆盖。
`publishedAt` 在公共下载核对之后才写入。开发期间没有补造每日增量。

## 这一版交付什么

V0.2.8 提供原有四张基础与派生表和三张 ADS 表，并上线治理总览与研究工具包。表名和主键见下文路线图与各表 Schema。

Signal V1.0.0 的公开 `catalog.json` 增加 `productVersion`，供使用者识别站点产品版本。目录 `version`、逐表版本、Schema 和增量协议独立维护。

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

V1.2.0 候选增加事件粒度表 `dwd_btc_major_events`，主键为 `event_id`。日期、来源和修订口径见 [BTC 大事件](BTC_EVENTS.md)。

## 文件

入库的是基线、增量和元数据。最新全量在构建时生成，不提交：

```
datasets/catalog.json
datasets/btc/<表>/
  schema.json
  dictionary.md
  quality.json
  LICENSE.md
  sample.json
  manifest.json
  lineage.json
  baseline/full.csv                   首次基线，写入后不覆盖。重建时用它保住原始文本
  baseline/full.parquet               同一份基线的 Parquet，写入后不覆盖
  daily/YYYY-MM-DD/delta.zip          上线之后才会出现。重建协议仍读这个 ZIP
  daily/YYYY-MM-DD/delta.parquet      同一份增量的下载文件
  full.csv                            构建生成，gitignore
  full.parquet                        构建生成，gitignore
```

七张表均采用这个结构。站点构建先按基线和增量物化 `full.csv` / `full.parquet`，再把 `datasets/` 镜像到 `apps/web/public/datasets/`。镜像不入库。
下载地址挂在 `/signal/datasets/btc/<表>/`。目录页是 `/signal/datasets/`。
全量 CSV、全量 Parquet、每日增量和历史增量列表都还在。全量不入库，不是取消下载。

## 增量

协议名 `signal-opendata-delta-v1`。

- 工作区里的 `full.csv` / `full.parquet` 是当前全量，由基线 CSV 加上全部增量 ZIP 在构建时生成。Git 不保存这两份重复文件。
- `baseline/full.csv` 与 `baseline/full.parquet` 是首次基线，字节不再改写。没有增量时，全量直接复制基线，不重新编码 Parquet。
- 每个发布批次有唯一 `batchId`。基线是 `baseline`。增量是 `YYYY-MM-DD.rN`。
- 增量 ZIP 与增量 Parquet 一旦写好就不覆盖。同一天再次发布写到 `daily/YYYY-MM-DD/rN/`。ZIP 用来重建，Parquet 用来下载。
- 增量是整行替换，也可以带删除。基线加上全部增量可以重建最新全量。
- `generatedAt` 是数据生成时间，`dt` 是数据所属日，`releaseDate` 是增量目录的 UTC 批次日期。基线、当前全量、每个增量的 `publishedAt` 分别记录其有证据的公开时间。导出不写发布时间。现有 `confirm-publication` 使用完成的 Pages 部署记录与公开文件的 SHA-256 确认该批次，保留基线和增量数据字节。无法核实的时间保持为空。首发详情见 [发布审计](OPEN_DATA_V023_AUDIT.md)。
- 来源快照标记为 stale 时，消失的日期和变成空的格子保留上一份有效值。这是暂时缺失，不是向前填充。
- 来源快照是新鲜的，且同一个时间戳仍在、值明确变成 null，才按撤销处理。日期从序列里消失、窗口变短、分页失败或临时缺文件，都先保留上一份有效行，不生成删除。只有另有明确修订证据时才删除。
- 两个交易所父序列都有效、净流入却为空时，按流入减流出补上。不从净流入反推流入或流出。
- 列发生变化时，增量带上全部行，方便把新列重建出来。
- 重复执行且 CSV 与质量报告都没变，状态是 `unchanged`，不重写数据集目录。只补 `publishedAt` 时状态是 `published`，不改基线字节。
- 第一次发布 `isBackfilled: true`，`deltas` 为空。不补造历史上的每日包。
- 逐日 `ingested_at` 没有存过就保持空。每个字段有整段序列的 `sourceTime` 和 `ingestedAt`。
- 质量报告按字段列出覆盖、有效值、空值、零值和最新观测。`issues` 为空只表示没有对账失败。
- 文件是 16 列：主键 `dt` 加 15 个业务字段。

## 许可

数据许可和代码许可分开。`datasets/btc/dwd_btc_daily/LICENSE.md` 只约束数据。

已开放字段来自 Coin Metrics Community，许可是 CC BY-NC 4.0，必须署名 Coin Metrics，不能用于商业用途。
派生字段沿用父数据的约束。

仓库没有把这张表声明成 MIT、CC0 或无条件可商用。
mempool.space 没有公开许可。某列的已发布来源一旦落在它上面，该列整列不进入下载。

## 日更

仍用现有 GitHub Actions（UTC 04:37，北京时间 12:37，运行可以晚于计划时刻）。
采集和体检之后，用同一批 `public/data` 导出四张基础与派生表及三张 ADS 表。导出只读这些快照。
每张表单独成功或失败。失败的表不覆盖自己的旧文件，也不进入当次提交。下游表不读另一张表的产物，只读 `public/data`。

首发先部署供线上下载验收，再以验收的数据提交运行 `confirm-publication`，只更新已有批次的确认元数据。日更的确认记录随下一次静态部署对外可见。

## 路线图

V0.2.0 至 V0.2.3 随 V0.2.3 首次公开，V0.2.4 至 V0.2.8 随 V0.2.8 集中发布。

| 版本 | 内容 | 状态 |
|---|---|---|
| V0.2.0 | BTC 日频基础数据 `dwd_btc_daily` | 随 V0.2.3 首次公开 |
| V0.2.1 | 每日时点采样 `dwd_btc_snapshot_daily`。计划时刻是 04:37 UTC，不是采集时间。哈希、推荐费率、矿池集中度未开放 | 随 V0.2.3 首次公开 |
| V0.2.2 | 估值与周期 `dws_btc_indicators_daily`。公式沿用站内实现。彩虹拟合窗内标有未来信息 | 随 V0.2.3 首次公开 |
| V0.2.3 | 市场特征长表 `dws_btc_market_features_daily`。按观察日截断重算。费率和矿池集中度的数值未开放 | 随 V0.2.3 首次公开 |
| V0.2.4 | 每日市场分析 `ads_btc_market_analysis_daily` | V0.2.8 交付 |
| V0.2.5 | 每日指标判定 `ads_btc_metric_status_daily` | V0.2.8 交付 |
| V0.2.6 | 定投回测统计 `ads_btc_dca_analysis_daily` | V0.2.8 交付 |
| V0.2.7 | 质量与血缘 | V0.2.8 交付 |
| V0.2.8 | Python、DuckDB、Jupyter 示例 | V0.2.8 交付 |
| V0.3.0 | Strategy 候选表 | 候选，未做 |


## 市场分析的观察身份

`ads_btc_market_analysis_daily` 采用 `dt + analysis_id`。回填身份包含规则版本，同一版本发生实质输入修订时递增 revision。实际运行的身份来自 GitHub Actions 的运行 ID，首次写入后冻结。价格成功在该轮采集后才生成 observed。ADS 首发基线由当轮真实输入生成，同时保留 retrospective 与首轮 observed 各自的标签。历史可得时间未知。行内公开时间留空，公开时间以对应批次的 Manifest 为准。

公开分析使用站内三态及场景引擎，输入先通过许可检查。费率及矿池标签不能贡献场景、文字、置信度或证据。拟合窗结束前排除彩虹区号。数据说明中的回放日期约束应用于目前留存的输入，原始上游修订历史仍可能缺失。没有关键价格输入时，三态结果为空。


## 指标判定的覆盖

`ads_btc_metric_status_daily` 从 BTC 注册表选择许可可追溯的指标，沿用详情页的 `interpretAny`。状态判定与原始数值可独立缺失。AHR999 写入实际使用的两个阈值，Pi Cycle 写入参考比值及连续上方区间中已确认的上穿日。链上平均成本记录附有可对齐的价格偏离百分比。推荐费率、矿池集中度与尚未确认本表再分发条件的美股收盘时刻 BTC 被排除。彩虹窗口内的历史判定留空。生产身份含运行 ID 与指标 ID，早期 observed 归档冻结。

## 定投回测统计

`ads_btc_dca_analysis_daily` 使用 BTC 日均参考价、每日 1 美元、3650 起点日与首次严格超过 5% 的判定。等待天数从起投日起算。均值与最近秩分位仅纳入已达标路径；达标比例分母包含窗口内全部起点。右删失和作废分别计数。最长等待最多描述已达标的历史样本，不含费用、滑点和税。

每个起点的首个达标事件或缺价事件共享计算一次。只有观察日已经达到该事件日期时才计入结果，之前按右删失处理。缓存只保留窗口内起点，发布仅含汇总。历史最长等待期每行与站内快照对账。真实生产档案须同时通过价格和站内定投快照的当轮采集判定。

## 质量、血缘与恢复

`/datasets/governance/` 在构建时汇总七表。机器可读的 `governance.json` 包含 Schema 版本和哈希、键、字段质量、业务覆盖、发布时间、许可、输入批次、记录模式和实际依赖。数字空值、真实零值与非法值分别计数。早期覆盖缺口、序列中断、滚动历史不足和数据采集过期可通过同一报告中的字段及来源说明核对。

历史首发基线与上线增量使用不同输入批次。清单分别关联建立基线的提交 078f3be 和首次公开增量的提交 ccb3810 中留存的输入哈希。四份增量的覆盖与更新数来自其不可变 ZIP。

全量文件属于可重建缓存。恢复时核对基线和增量哈希，按主键应用整行修订与撤销，再核对生成文件的哈希。文件交换过程中留下的有效旧目录会被恢复，临时目录不进入静态产物。日更先完成静态构建，再持久化本轮数据，然后部署。另一张表失败时，仍可使用该表上一份有效数据。部署确认校验公开快照与增量后更新清单。


## 研究示例

`/datasets/research/` 提供 Notebook、依赖、Python 下载和重建工具。所有说明与复现命令见 [研究工具包](../examples/README.md)。默认访问正式公共目录。
