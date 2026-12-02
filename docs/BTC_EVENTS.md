# BTC 大事件 / Bitcoin Major Events

`dwd_btc_major_events` 按稳定 `event_id` 保存独立事件。来源、日期和数值都可以核对。重要程度按事件类型确定，人工覆盖需要理由。类型等级没有使用事后价格变化。历史采用精选收录，各类别覆盖不同。

## 来源审计

| 来源 | 实际入口与格式 | 首版覆盖及维护 | 许可与访问 |
| --- | --- | --- | --- |
| Federal Reserve | [FOMC 会议日历 HTML](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm) | 自动读取 2021 年起的目录。只有目录链接政策声明且日期已到才视为发生。未来保留日期级计划。紧急政策从官方声明人工登记。 | 实测 HTTP 200，无 Key。每轮一次；未发现固定公开配额。[Fed 复用说明](https://www.federalreserve.gov/disclaimer.htm) |
| BEA | [完整日程 HTML](https://www.bea.gov/news/schedule/full) | 自动读取日程内 PCE 和 GDP 初值／第二及第三次估计；档案链接用于判定已发布。日历时刻是计划时间。实际公布值首版按核过的档案补录。 | 实测 HTTP 200，无 Key。每轮一次；未发现固定公开配额。[BEA 复用说明](https://www.bea.gov/index.php/help/faq/145) |
| BLS | [公开 ICS](https://www.bls.gov/schedule/news_release/bls.ics)、[发布档案](https://www.bls.gov/bls/newsrels.htm) | 适配器读取 CPI 和就业计划、时区及明确的取消状态。当前候选用经核实的官方日历与新闻稿人工补齐近期事件。 | 本地 ICS HTTP 403。无 Key，每轮一次，失败保留；不会绕过限流或访问控制。[BLS 复用说明](https://www.bls.gov/opub/copyright-information.htm) |
| Strategy / SEC | [EDGAR submissions JSON](https://data.sec.gov/submissions/CIK0001050446.json)，生产本地输入 `public/data/strategy-btc-holdings.json` 的 `disclosures[]` | 每个 accession 取申报中最新持仓所属日。同一文件有多个所属日仍只有一次披露。 | 本地 submissions HTTP 403。复用现有 Strategy 快照，避免额外请求。SEC 上限 10 请求／秒；只收申报事实，保留原链接与 accession。[SEC 访问规则](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data) |
| Bitcoin 账本 | [Blockstream Esplora](https://github.com/Blockstream/esplora/blob/master/API.md) 的区块高度及区块 JSON | 七个高度实测取到哈希与 Unix 秒。创世、减半和两次软分叉由人工核对。时间为区块头时刻。 | 无 Key。仅记录哈希、高度、时刻与补贴等账本事实，原始服务与软件各自保留许可。 |
| 政府、裁判、监管与公司 | 见各行原始证据 URL | 精选行政命令、监管裁决、ETP 审批、重大申报和破产／事故披露，人工维护。 | 只再分发事实与 Signal 自写摘要。个别 SEC/公司页面可访问性随出口变化。 |

GitHub PR 的 CI 在隔离目录实际采集并记录各来源 HTTP 状态、解析行数、最新日期、新增和修订数。生产日更记录相同的采集统计。SEC submissions 探测仅用于核对可达性，正式企业记录继续从 Strategy 披露快照提取。

## 口径与修订

- 计划、实际发生、公告、首次整理、信息可得和公开时间各有定义。官方仅公布日期时使用日期级精度。美国 Eastern 的日程按 `America/New_York` 转为 UTC。
- 计划超过时刻后可在页面标记待确认。实际发生需要已发布声明、确认档案或人工证据。取消要有来源。日期或时间变动保存原计划，同一个 `event_id` 的后续状态走增量。
- 宏观 `reference_period` 表示统计期。GDP 的每一次独立新闻发布是一个事件，值标记初值或修订。后续更正同一次新闻发布时使用相同身份。CPI、就业和 PCE 的公开数值仅覆盖已经核对过的公告。
- 官方公告事实及可访问时间有不同的取证条件。未核实时对应字段为空。官方日程读到的计划时刻不作为实际可得时间。数据集中没有市场预期值。
- `first_seen_at` 是这次实际整理时间。初次本地候选全量留空 `published_at`。正式实际公开时间由基线或增量 Manifest 的哈希核验记录提供，避免回写不可变 CSV。
- 人工补录编辑 `data/events/curated.json`，保留稳定的 `type`、`identity`、整理身份和已审计的证据。月份发布以统计月份为身份。FOMC 的常规会议以结束月份为身份，跨月改期可用人工记录维持原身份。法规、企业和协议事件使用文件身份、事件别名或区块高度。
- 每次日更独立处理来源失败，保留已有事件。状态不由空列表删除。公共集合与原创摘要使用 CC BY 4.0，源材料按各自规则。

## 实际覆盖

逐类型日期和数量、来源状态、重要等级、时间精度、来源去重及字段缺失数随 [quality.json](../datasets/btc/dwd_btc_major_events/quality.json) 提供。宏观日历覆盖窗口随上游变化，交易所、监管、政府持仓和安全历史均为精选。首版没有完整的历史 BLS 公告归档连接，也没有可用的市场预期来源。数据缺口不能用来推断当时没有事件。此表适合历史回顾和探索性研究。严格的 point-in-time 研究须筛选具有可靠 `available_at` 的记录，并按该时刻对齐。

### V1.2.0 候选基线

| 检查项 | 实测结果 |
| --- | --- |
| 颗粒度 | 222 个唯一事件，38 个字段 |
| 日期范围（UTC） | 2009-01-03 至 2027-11-17，末端为计划日期 |
| 类别 | 宏观 80、企业 130、协议 7。监管、ETF、政府、基础设施、安全各 1 |
| 重要程度 | 重大 13、重要 68、定期 141 |
| 状态和整理 | 已发生及历史回填 209，计划 13。自动 201，人工 21。合并重复记录 8 |
| 证据 | 8 个来源类别。来源链接缺失 0 |
| 时间精度 | 日期级 211，秒级 11。公告时间缺失 219，可得时间缺失 219 |
| 发布记录 | 222 行的 `published_at` 为空。候选基线尚无发布时间及正式增量 |
| 全量大小 | CSV 188,601 字节，Parquet 31,159 字节 |

### V1.2.1 页面与联合验收

首页事件模块和 `/events/` 读取同一张候选表生成的索引。浏览器用 UTC 时钟切换本周及上周，历史目录可按日期、类别、重要程度、状态和标题或主体筛选。过期而未核实的计划进入待确认。采集异常和失去新鲜度的索引显示覆盖提示。事件页提供中英文，并链接官方来源、CSV、Parquet 和字段字典。

- **真实来源**。初次候选采集约 1.9 秒。Fed 收到 54 条，BEA 收到 21 条，已有 Strategy 快照去重后得到 129 条。BLS ICS 与直接请求 SEC submissions 在本地均返回 HTTP 403。初次整理另核对 7 个区块高度和人工事件的原始证据。
- **隔离模拟**。从计划基线开始，模拟来源失败后保留原行，再通过同一主键写入移期及取消增量。CSV 和 Parquet 可精确重建，候选基线和生产记录未写入模拟数据。
- **开放数据**。从静态预览实际下载 8 张表的 CSV 和 Parquet 共 16 份。按清单校验 SHA-256，DuckDB 对照字段及数据类型、行数、唯一且非空的主键及 NULL，并逐行比较两种格式。研究工具包用基线和全部增量重建 8 张 CSV，哈希均匹配。原七表的已发布基线、增量和正式行情快照逐文件比较无差异。
- **工程和浏览器**。通过 typecheck、lint、test、metrics:validate、data:verify、opendata:materialize 和 build。638 项测试含 32 项真实 Chromium 用例。新增用例覆盖周切换、跨年、筛选和证据展开，并使用 320、375、1440px 视口确认布局。另以隔离页面响应验证取消与无事件两种状态。真实 Coin Metrics 请求取得相隔 24 小时的分时点，分享再次请求行情且 1920×1080 PNG 下载与预览哈希一致。设备覆盖为 Linux Chromium。
- **静态容量**。619 个文件共 364,601,157 字节（347.71 MiB）。事件采集沿用每日 UTC 04:37 更新，继续通过现有 Pages 架构服务。
