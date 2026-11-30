/**
 * dwd_btc_daily 的列。
 *
 * 列名是这张表的契约。取值必须来自已经发布的指标，或已经落盘的父序列。
 * 不在这里的指标（费率、链尖区块、Strategy）留到后续版本，不塞进这张日频宽表。
 */

export type ColumnKind = 'metric' | 'source'

export type ColumnSpec = Readonly<{
  name: string
  kind: ColumnKind
  /** 注册表 id，或父序列 id。 */
  id: string
  logicalType: 'usd' | 'btc' | 'count' | 'blocks' | 'hashrate' | 'index'
  /** 和注册表口径一致的补充说明。空字符串表示完全沿用指标定义。 */
  noteZh: string
  noteEn: string
}>

export const DWD_COLUMNS: readonly ColumnSpec[] = [
  {
    name: 'price_usd',
    kind: 'metric',
    id: 'price',
    logicalType: 'usd',
    noteZh: 'UTC 自然日内参考交易所美元报价的算术平均，是日均参考价，不是交易所收盘价，也不是美股收盘时刻的价格。',
    noteEn: 'Arithmetic mean of reference-exchange USD quotes inside the UTC day. A daily reference average, not an exchange close and not the US-equity-close print.',
  },
  {
    name: 'market_cap_usd',
    kind: 'metric',
    id: 'market-cap',
    logicalType: 'usd',
    noteZh: '沿用 Coin Metrics 已发布的流通市值，不用本表的价格和流通量重算。',
    noteEn: 'Coin Metrics circulating market cap as published. Not recomputed from this table’s price and supply.',
  },
  {
    name: 'circulating_supply_btc',
    kind: 'metric',
    id: 'supply',
    logicalType: 'btc',
    noteZh: '该 UTC 日的最后观测，不是日均。它仍按自然日对齐，不是后续时点采样表里的采样。',
    noteEn: 'Last observation of the UTC day, not a daily mean. It is still aligned to the calendar day and is not the later point-in-time table.',
  },
  {
    name: 'active_addresses',
    kind: 'metric',
    id: 'active-addresses',
    logicalType: 'count',
    noteZh: '当日出现在交易输入或输出中的去重地址数，不是真实用户数。',
    noteEn: 'Distinct addresses that appeared in a transaction input or output that day. Not a count of people.',
  },
  {
    name: 'tx_count',
    kind: 'metric',
    id: 'tx-count',
    logicalType: 'count',
    noteZh: '当日确认的交易笔数，不是转账的 BTC 数量。',
    noteEn: 'Confirmed transactions that day, not the amount of BTC moved.',
  },
  {
    name: 'block_count',
    kind: 'metric',
    id: 'block-count',
    logicalType: 'blocks',
    noteZh: '区块时间戳落在该 UTC 日的区块数。',
    noteEn: 'Blocks whose timestamp falls in the UTC day.',
  },
  {
    name: 'hashrate_hs',
    kind: 'metric',
    id: 'hashrate',
    logicalType: 'hashrate',
    noteZh: '上游 HashRate 以 TH/s 发布，Signal 乘以 10¹² 后记为 H/s。这是单位换算，不是另一条序列。超过 2^53 的值与站内 JSON 一样，只保留二进制双精度能表示的值。',
    noteEn: 'The upstream HashRate is in TH/s. Signal multiplies by 10^12 and stores H/s. Values above 2^53 keep the same binary64 value as the site JSON.',
  },
  {
    name: 'issuance_btc',
    kind: 'metric',
    id: 'miner-revenue',
    logicalType: 'btc',
    noteZh: '矿工发行收入，只计区块补贴，不含交易手续费。',
    noteEn: 'Miner issuance: block subsidy only. Transaction fees are not included.',
  },
  {
    name: 'issuance_usd',
    kind: 'metric',
    id: 'miner-revenue-usd',
    logicalType: 'usd',
    noteZh: '发行收入的美元计价，同样不含手续费。不是矿工总收入。',
    noteEn: 'Issuance valued in USD. Fees are excluded. This is not total miner revenue.',
  },
  {
    name: 'total_fees_btc',
    kind: 'metric',
    id: 'fees-total',
    logicalType: 'btc',
    noteZh: '当日交易手续费合计，单位 BTC。不与发行收入相加。',
    noteEn: 'Sum of transaction fees that day, in BTC. Not added to issuance.',
  },
  {
    name: 'exchange_inflow_btc',
    kind: 'source',
    id: 'FlowInExNtv',
    logicalType: 'btc',
    noteZh: '数据商标成交易所地址的当日流入。聚类标签不是可直接验证的链上事实。不能由净流入反推。',
    noteEn: 'BTC the provider labels as flowing into exchange addresses that day. The cluster is not an on-chain fact. It is not inferred from netflow.',
  },
  {
    name: 'exchange_outflow_btc',
    kind: 'source',
    id: 'FlowOutExNtv',
    logicalType: 'btc',
    noteZh: '数据商标成交易所地址的当日流出。聚类标签不是可直接验证的链上事实。不能由净流入反推。',
    noteEn: 'BTC the provider labels as flowing out of exchange addresses that day. The cluster is not an on-chain fact. It is not inferred from netflow.',
  },
  {
    name: 'exchange_netflow_btc',
    kind: 'metric',
    id: 'exchange-netflow',
    logicalType: 'btc',
    noteZh: 'FlowInExNtv − FlowOutExNtv。任一父序列当天缺失则为空。正数表示按该聚类净流入。',
    noteEn: 'FlowInExNtv minus FlowOutExNtv. A missing parent makes the day null. Positive means net inflow under that clustering.',
  },
  {
    name: 'exchange_balance_btc',
    kind: 'metric',
    id: 'exchange-balance',
    logicalType: 'btc',
    noteZh: '数据商标成交易所地址的持币量。聚类标签不是可直接验证的链上事实。',
    noteEn: 'Balance the provider attributes to exchange addresses. The cluster is not an on-chain fact.',
  },
  {
    name: 'mvrv',
    kind: 'metric',
    id: 'mvrv',
    logicalType: 'index',
    noteZh: 'Coin Metrics 的 CapMVRVCur。免 key 层不提供已实现市值本身，本列不反推那个数。',
    noteEn: 'Coin Metrics CapMVRVCur. The free tier does not publish realised cap itself, and this column does not invent it.',
  },
]

export const EXCLUDED_FROM_DWD: readonly { zh: string; en: string }[] = [
  { zh: '推荐费率', en: 'Recommended fee rate' },
  { zh: '链尖区块权重', en: 'Chain-tip block weight' },
  { zh: '链尖区块交易笔数', en: 'Chain-tip block transaction count' },
  { zh: '链尖区块难度', en: 'Chain-tip difficulty' },
  { zh: '矿池集中度', en: 'Pool concentration' },
  { zh: 'Strategy 与 MSTR', en: 'Strategy and MSTR' },
  { zh: '估值与周期的派生指标、市场特征、每日判定和定投回测', en: 'Derived valuation, market features, daily readings, and DCA backtests' },
]

/** 目录页上的后续表。只有中文名和版本，不预留一个点下去会 404 的表名。 */
export const PLANNED_DATASETS: readonly {
  version: string
  nameZh: string
  summaryZh: string
}[] = [
  {
    version: 'V0.2.1',
    nameZh: 'BTC 每日时点采样',
    summaryZh: '链尖区块和收盘时刻这一类时点读数。不和自然日汇总放在同一张表。',
  },
  {
    version: 'V0.2.2',
    nameZh: 'BTC 估值与周期指标',
    summaryZh: '彩虹图、均线和同类公式的输出。按它们自己的颗粒度发布。',
  },
  {
    version: 'V0.2.3',
    nameZh: 'BTC 市场分析特征',
    summaryZh: '供市场分析使用的特征，不进入这张基础日频表。',
  },
  {
    version: 'V0.2.4',
    nameZh: 'BTC 每日市场分析',
    summaryZh: '每日市场状态与场景说明。',
  },
  {
    version: 'V0.2.5',
    nameZh: 'BTC 每日指标判定',
    summaryZh: '各指标当日的位置判定。判定不是数据质量，也不是买卖建议。',
  },
  {
    version: 'V0.2.6',
    nameZh: 'BTC 定投回测统计',
    summaryZh: '定投等待期的历史统计。描述过去的等待，不构成买卖建议。',
  },
]

/**
 * 已核对允许再分发的数据许可。
 * 不在这张表里的许可一律不开放，包括“上游没写许可”。
 */
export const REDISTRIBUTABLE_LICENSES: Readonly<
  Record<string, { url: string; attribution: string; commercialUse: 'prohibited' }>
> = {
  'CC BY-NC 4.0': {
    url: 'https://creativecommons.org/licenses/by-nc/4.0/',
    attribution: 'Coin Metrics',
    commercialUse: 'prohibited',
  },
}
