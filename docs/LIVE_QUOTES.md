# BTC/USD 盘中行情来源

## 选型与许可

主来源是 Coin Metrics Community API 的 `ReferenceRateUSD`，币种 `btc`、频率 `1m`。这是美元计价的多市场参考价。官方方法优先使用美元市场，必要时按参考汇率换算其他市场成交。Signal 展示的是多市场分钟参考价，时间使用 API 的分钟点 UTC 时间。获取时间由浏览器另行记录。 [分钟参考价定义](https://github.com/coinmetrics/product-docs/blob/master/docs/market-data/reference-rates-overview/reference_rate.md) · [定价方法](https://github.com/coinmetrics/docs-website/blob/master/market-data/methodologies/coin-metrics-prices-methodology.md)

Coin Metrics 的官方社区产品文档把 Reference Rates 列为 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 数据。许可允许非商业分享和改编，要求署名、注明许可及说明修改。页面和海报标注 Coin Metrics 与许可，海报附许可地址，24 小时回报注明由 Signal 计算。没有配置备用源。 [社区产品许可](https://github.com/coinmetrics/product-docs/blob/master/docs/packages/coin-metrics-community-data.md) · [Talos 社区数据说明](https://www.talos.com/insights/updates-to-coin-metrics-community-data)

| 候选 | 请求与口径 | 决策 |
| --- | --- | --- |
| Coin Metrics Community | 无需 Key。官方社区限额 10 请求／6 秒／IP，本地探测也见到不同响应配额，按官方低限额评估。每轮取最新点与其前 24 小时的同分钟点，最多两次小请求。官方文档提示细粒度历史有限。同分钟点缺失、查询失败、时间错位或价格无效时，保留有效的最新报价，24 小时涨跌显示缺值。 | 主源。 [API 说明](https://github.com/coinmetrics/product-docs/blob/master/docs/access-our-data/api/README.md) |
| Bitstamp BTC/USD | 公开 ticker 无需 Key。文档列出 `last`、Unix 秒 `timestamp`、`open_24`、`percent_change_24`，标准限额 400 请求／秒且默认阈值 10,000 请求／10 分钟。 | 当前出口跨站 fetch 失败，另行 HTTP 检查返回 403 防护页。官方再分发说明指向商业数据协议，本次没有获得非商业网站与海报的明确授权。 [API 与许可](https://www.bitstamp.net/api/) |
| Kraken XBT/USD | 公开 ticker 无需 Key。公开 REST 建议每秒最多一次。最新成交价有值，Ticker 无成交时间戳，`o` 是 UTC 当日开盘价。24 小时高低和成交额采用滚动口径。完整需求还需最近成交及 24 小时基准端点。 | 跨域可读。EEA 条款 §11.1 对超出允许用途的价格内容要求事先许可。 [Ticker](https://docs.kraken.com/api-reference/market-data/get-ticker-information) · [限流](https://support.kraken.com/ca/articles/206548367-what-are-the-api-rate-limits-) · [官方条款 §11](https://assets-cms.kraken.com/files/51n36hrp/facade/e7cb2e6758f56b3eaa044d4b0b8097f2d1252a63.pdf#page=19) |
| Coinbase Exchange BTC-USD | 公开 ticker 无需 Key。跨域可读，返回成交价和 ISO 成交时刻。 | 市场数据条款 §3 要求事先取得书面同意才可对第三方展示或分发数据及衍生作品。 [市场数据条款](https://www.coinbase.com/legal/market_data) |
| Bitfinex tBTCUSD | 公开 ticker 无需 Key。ticker 提供日变化百分比，成交时间需查 Trades。REST 限额依端点。 | 当前出口跨站 fetch 失败。 [Ticker](https://docs.bitfinex.com/reference/rest-public-ticker) · [访问要求](https://docs.bitfinex.com/docs/requirements-and-limitations) |

## 实际接口验证

2026-12-01，从本地 HTTP 页面用浏览器执行无凭证跨域 `fetch`，浏览器正常执行 CORS 检查。桌面 Chromium、Pixel 7 视口的 Chromium、iPhone 15 视口的 Linux WebKit 均可读取 Coin Metrics 最新点及前 24 小时点，两次请求均为 HTTP 200。一次记录显示 10:22 UTC 的分钟点为 61,058.08 USD，前一日同分钟为 59,571.18 USD。Kraken、Coinbase 返回 HTTP 200。Bitstamp、Bitfinex 的当前响应缺少允许跨域读取的响应头，WebKit 分别记录到 403 和 200。三个浏览器配置还实际打开了本地站点的首页和价格详情，刷新行情并生成 1920×1080 PNG。iOS／Android 真机及原生分享面板尚未测试。

2026-12-01 14:59 UTC 左右，使用地区 HTTPS 探针，发送带 GitHub Pages Origin 的请求。北京、武汉、东京、新加坡和美国 Buffalo 的探针完整读取最新点和 24 小时前同分钟点，均为 HTTP 200 且返回 `Access-Control-Allow-Origin: *`。上海联通探针拿到了最新点的响应头，下载正文时超时，同分钟历史点正常读取。探针样本反映各次请求的网络可达性，地区浏览器和不同运营商的访问体验仍待实测。 [最新点探针](https://api.globalping.io/v1/measurements/2VkSEF5FtzBsh0ilA00021bcZ) · [同分钟历史点探针](https://api.globalping.io/v1/measurements/22KPf32ciOhY8msiQ00021bcZ)

来源文档未列出 Community API 的逐国家可达性清单。Bitstamp 的服务通知曾列中国在特定开户服务的限制地区，Kraken 也发布了客户服务区域清单。这些清单描述账户服务范围，公开 REST 的区域可达性仍需用当地网络实测。 [Bitstamp 服务通知](https://blog.bitstamp.net/post/the-registration-process-for-mt-gox-creditors-extended/) · [Kraken 地区清单](https://support.kraken.com/articles/where-is-kraken-licensed-or-regulated)

## 模拟验收

`apps/web/test/quotes.test.ts` 用假时钟检查打开即取、30 秒轮询、多组件共享、退到后台与恢复、超时、429、无效价格、缓存过期、失败降级及同分钟比较。`apps/web/test/browser.test.ts` 从静态预览站拦截行情请求，核对分享触发刷新、快照冻结、时间标记、接口故障回退，并逐字节比对预览与下载文件、校验复制和系统分享复用同一个 File。

## V1.2.3 日频口径核查

以下取自核对过的 `origin/main` 快照。Coin Metrics 分钟接口历史响应复核了 2026-12-04 00:32 UTC 的 53,073.11 美元报价。

| 展示或判定 | UTC 截止 | 输入与结果 |
| --- | --- | --- |
| 链上平均成本 | 2026-12-02 | 52,799.39 美元，同日流通市值 ÷ (MVRV × 流通量) |
| 日频链上成本偏离 | 2026-12-02 | 同日 PriceUSD 58,913.25 美元 ÷ 成本 − 1，得到 +11.58%，首页显示 +11.6% |
| 实时链上成本偏离 | 2026-12-04 00:32 | 53,073.11 美元 ÷ 最近可用的 12 月 2 日成本 − 1，约 +0.52% |
| 链上平均成本状态 | 2026-12-02 | 原判定取 12 月 3 日 52,984.74 美元与 12 月 2 日成本混比，显示接近。现改为成本当日的 58,913.25 美元，得到「成本上」。缺同日价格时显示缺数据 |
| MVRV | 2026-12-02 | Coin Metrics 日频 CapMVRVCur，流通市值 ÷ 已实现市值，1.11579 |
| NUPL | 2026-12-02 | 以同日 MVRV 计算 1 − 1 / MVRV，0.10378 |
| 价格 7 日变化 | 2026-12-03 | PriceUSD 相对 2026-11-26 的日均值变化，−12.30% |
| 价格状态 | 2026-12-03 | 最新日均价在近 365 日价格历史中的分位档 |

日频偏离的截止日取最后有效点。该快照的序列级 `sourceTime` 为 12 月 1 日，反映采集发布时的保守父序列时间，不能替代最新有效数据点的日期。日报算法与表数据继续使用原日频输入。

### 共享判定版本与历史记录

`realized-price-v2` / `home-read-v2` 仅用于链上平均成本状态。首页、详情、海报和每日指标判定沿用同一解释器。正式成本公式、日频成本偏离公式、市场三态及市场分析规则沿用原版本。每日指标判定的 retrospective 主键保持稳定。此次迁移保留输出等价的旧行及其血缘，实际变动通过增量更新并写入新规则版本。新增生产观测使用当次运行的规则，既有 observed 行保留原内容和版本。
