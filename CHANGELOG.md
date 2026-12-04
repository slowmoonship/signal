# Signal 版本记录

## V1.2.2

- BTC 大事件补充 2008 年以来的精选里程碑和 2010 年以来的官方宏观档案。
- 核实可得时刻并区分原稿解禁安排、SEC 接受时间与批次公开时间。历史新增和修订通过增量记录，延续正式基线。

## V1.2.1

- 首页新增本周与上周事件观察，按 UTC 自然周在浏览器更新。
- 增加中英文事件时间轴、筛选、来源详情及数据集入口。

- 新增第八张业务表 `dwd_btc_major_events`，收录经核实的比特币重大事件和官方经济日历，提供 CSV、Parquet、不可变基线及每日增量。

## V1.1.0

- 首页与价格详情展示 BTC/USD 分钟参考价及 24 小时涨跌幅，行情故障时显示带时间的近期缓存或正式日均参考价。
- 首页和价格详情的海报在点击分享时刷新并冻结报价，标明日频研究、Strategy 披露与海报生成的时间口径。
- 价格详情补充链上成本偏离和 Strategy 持仓估算市值，保留日频研究数据及历史曲线。

## V1.0.0

Signal 的首个稳定产品版本，整合比特币市场研究、开放数据、数据治理和研究工具包。

- 市场研究覆盖比特币三态、市场场景、45 项指标及原创定投等待期，提供指标解释和历史曲线。
- 七张 BTC 表提供 CSV 和 Parquet 全量下载、不可变基线、每日增量和历史修订。数据字典、字段级质量与血缘、许可和 SHA-256 随表分发。
- 五本 Jupyter Notebook、DuckDB SQL 和 Python 工具支持下载校验与增量重建。历史回放和实际生产观测分别记录。
- 首页和指标详情可预览同一张 1920×1080 海报，再放大、换背景、保存、复制或使用系统文件分享。X、Telegram 和 WhatsApp 提供链接分享。
- GitHub Pages 提供公开访问，GitHub Actions 每天 UTC 04:37 计划更新。产品版本与数据集、Schema、公式及增量协议的版本独立维护。

分享预览在开发阶段按 V0.2.9 验收，随 V1.0.0 正式交付。

## 更早版本

[V0.2.8 BTC Open Data 完整版](https://github.com/slowmoonship/signal/releases/tag/v0.2.8) · [V0.2.3 开放数据首发](https://github.com/slowmoonship/signal/releases/tag/v0.2.3) · [历史 Release](https://github.com/slowmoonship/signal/releases)
