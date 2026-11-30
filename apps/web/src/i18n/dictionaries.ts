/**
 * UI 文案字典（ADR-008：自建 i18n，不引入 next-intl）。
 *
 * **V0.1 起只有中文**（ADR-021）：站点不提供英文界面，页头没有语言切换，
 * `/en` 也不再生成——因此这个文件里只有一份字典，
 * 也不再需要 `isLocale` / `otherLocale` 这类查表函数。
 *
 * 指标自己的文案仍在 `packages/metrics` 的定义里（那里保留 en/zh 双语，
 * 便于将来恢复），本文件只放**页面框架**的词条——两者不得互相重复。
 *
 * 组件里禁止写死文案：一律 `t()` 或直接取指标定义里的 `{ en, zh }`。
 */

import { type HomeGroupKey, type MetricCategory } from '@slowmoonship/metrics'

export type Dictionary = Readonly<{
  siteTitle: string
  tagline: string
  index: string
  categories: Readonly<Record<MetricCategory, string>>
  /** 首页表格的展示分组名。与注册表分类不是一回事。 */
  homeGroups: Readonly<Record<HomeGroupKey, string>>
  updatedAt: string
  sourceTime: string
  ingestedAt: string
  stale: string
  staleExplanation: string
  /** 快照过期横幅（首页）。日更站点的数据不是实时的，过期时必须自己说出来。 */
  snapshotOutdated: string
  snapshotOutdatedNote: string
  noData: string
  noDataHint: string
  invalidFile: string
  change7d: string
  changeWindow: string
  whatItMeasures: string
  /** 详情页：状态是按哪条规则来的 */
  whyThisStatus: string
  /** 详情页：百分位的完整说法。首页不放这个。 */
  historyRank: string
  readingDisclaimer: string
  howItIsCalculated: string
  /** 估值模型单独说清它不能被当成什么 */
  limits: string
  dataSource: string
  history: string
  historyFrom: string
  historyUnknownStart: string
  mayBeRevised: string
  warnings: string
  methodNotDerived: string
  computedLocally: string
  derivation: string
  labelConfidence: Readonly<Record<'verified' | 'heuristic' | 'unknown', string>>
  labelConfidenceNote: string
  /** 数据许可的标签（详情页"数据来源"块） */
  licenseLabel: string
  labelHeuristicNote: string
  chartNoData: string
  chartSinglePoint: string
  chartWindow: string
  chartLatest: string
  fixtureBanner: string
  unitNote: string
  /** 页脚品牌署名 */
  footerBrand: string
  skipToContent: string
  notFoundTitle: string
  notFoundBody: string
  backToIndex: string
  /** 首页左栏 */
  heroTitle: string
  heroSubtitle: string
  heroExplanation: string
  heroStatReached: string
  heroStatUnreached: string
  heroStatMedian: string
  heroStatP90: string
  heroDays: string
  marketRead: string
  marketReadUnknown: string
  /** 价格数据故障时的状态词（不是"震荡"） */
  marketReadFault: string
  /** 链上数据缺失时的补充说明 */
  marketReadOnchainMissing: string
  /** 十年价格走势 */
  sparklineNoData: string
  sparklineNoHighlight: string
  sparklineHighlight: string
  sparklineAria: string
  /** 首页表格表头 */
  colCategory: string
  colMetric: string
  colValue: string
  colChange: string
  colStatus: string
  colBasis: string
  statusPending: string
  statusInvalid: string
  dataNoValue: string
  statusShortHistory: string
  /** 观测覆盖率披露 */
  coverage: string
  coverageIncluded: string
  coverageCensored: string
  coverageInvalidated: string
  /** 等待天数分布 */
  distribution: string
  distributionCount: string
  distributionMin: string
  distributionP50: string
  distributionP90: string
  distributionP99: string
  distributionMax: string
  /** 天数的单位 */
  daysUnit: string
  /** 未计入的成本 */
  excludedCosts: string
  navOverview: string
  navCatalog: string
  navDatasets: string
  datasetsTitle: string
  datasetsIntro: string
  /** 全站只有一个分享按钮，文案就这一句 */
  share: string
  /** 海报还在画的时候，按钮上的临时文字 */
  shareBusy: string
  /** 分享卡副标题。比站点 tagline 短，卡片上放得下 */
  shareSubtitle: string
  /** 分享卡上的价格名。指标定义里的名字是「价格」，离开页面后不够用 */
  sharePrice: string
  shareStatus: string
  shareNoHistory: string
  shareHistory: string
  shareDaily: string
  /** 点与点之间隔了多日，不是日频曲线 */
  shareSparse: string
  shareAsOf: string
  viewAllMetrics: string
  catalogTitle: string
  catalogCount: string
  catalogShown: string
  searchPlaceholder: string
  filterAll: string
  noSearchHits: string
  quoteClose: string
  quoteRegular: string
  quotePre: string
  quotePost: string
  betaDemoTitle: string
  betaPathTitle: string
  alignedCloses: string
  betaBlocked: string
}>

const zh: Dictionary = {
  siteTitle: 'Signal',
  tagline: '比特币市场与链上指标目录',
  index: '目录',
  categories: {
    market: '市场',
    onchain: '链上活动',
    exchange: '交易所',
    fees: '费用与区块',
    mining: '矿工与安全',
    valuation: '估值与周期',
    strategy: 'Strategy',
  },
  homeGroups: {
    marketOverview: '市场行情',
    valuationAnchors: '估值',
    cycle: '牛熊周期',
    exchangeFlows: '资金流向',
    onchainActivity: '链上活动',
    strategy: 'Strategy',
  },
  updatedAt: '更新于',
  sourceTime: '来源时间',
  ingestedAt: '采集时间',
  stale: '抓取失败',
  snapshotOutdated: '数据快照已过期',
  snapshotOutdatedNote: '本站是每日抓取后生成的静态快照，不提供实时数据。',
  staleExplanation:
    '最近一次抓取未成功。下列数值是上一份有效快照，原样保留，未做任何修改。',
  noData: '暂无数据',
  noDataHint: '该指标尚未采集到任何快照。',
  invalidFile: '发布文件未通过校验',
  change7d: '7 日',
  changeWindow: '7 日变化',
  whatItMeasures: '这个数说明了什么',
  whyThisStatus: '为什么是这个状态',
  historyRank: '历史位置',
  readingDisclaimer: '上面是读数的归类，不是买卖建议。历史上处在类似区间，不保证以后还这样走。',
  howItIsCalculated: '怎么算出来的',
  limits: '模型边界',
  dataSource: '数据来源',
  history: '历史口径',
  historyFrom: '可得起点',
  historyUnknownStart: '起点未知',
  mayBeRevised: '数据源可能重算历史值。',
  warnings: '备注',
  methodNotDerived: '由数据源直接给出，Signal 不做任何运算。',
  computedLocally: '由 Signal 依据该响应中的原始数据算出——数据源发布的是构成这个数的各项，而不是这个数本身。',
  derivation: '由 Signal 计算',
  labelConfidence: {
    verified: '已核实',
    heuristic: '启发式标注',
    unknown: '不清楚',
  },
  labelConfidenceNote: '标注可信度',
  licenseLabel: '许可：',
  labelHeuristicNote: '实体标签是数据源自己的归类方式，不是链上可查的事实。',
  chartNoData: '这份快照里没有可用数值。',
  chartSinglePoint:
    '该指标每天只采样一次，因此这份快照只有一个点。历史自开始采集之日起每天增加一个点。',
  chartWindow: '显示区间',
  chartLatest: '最新',
  fixtureBanner: 'Fixture 数据 —— 本地合成的开发用数据，不是真实市场数据。',
  unitNote: '数值为日频、UTC。缺失的日期留空，不会用零填充。',
  footerBrand: 'slowmoonship-慢月船',
  skipToContent: '跳到正文',
  notFoundTitle: '未找到',
  notFoundBody: '没有这个指标。',
  backToIndex: '返回目录',

  heroTitle: '定投赚 5%，最长等多久？',
  heroSubtitle: '历史已达标样本中的最长等待',
  heroExplanation: '每天定额买入、累计收益首次达到 +5% 所需天数，取已达标起点中的最大值；过去十年的每一个起始日都按同一套规则回测，仍有起点至今未达标，单独计数。',
  heroStatReached: '已达标起点',
  heroStatUnreached: '尚未达标',
  heroStatMedian: '中位等待',
  heroStatP90: '九成等待',
  heroDays: '天',
  marketRead: '市场状态',
  marketReadUnknown: '部分输入缺失或已过期。',
  marketReadFault: '数据故障',
  marketReadOnchainMissing: '链上数据缺失，仅依据价格趋势',

  sparklineNoData: '价格历史不足，无法绘制走势图。',
  sparklineNoHighlight: '当前快照里没有可用的最长等待区间。',
  sparklineHighlight: '回测中等待最久的一段',
  sparklineAria: 'BTC 十年价格走势，高亮为回测中等待最久的一段',

  colCategory: '分类',
  colMetric: '指标',
  colValue: '当前值',
  colChange: '7 日',
  colStatus: '当前状态',
  colBasis: '判定依据',
  statusPending: '待更新',
  statusInvalid: '文件异常',
  dataNoValue: '暂无数据',
  statusShortHistory: '历史不足',

  coverage: '观测覆盖',
  coverageIncluded: '个起点达标',
  coverageCensored: '个起点在窗口内未达标',
  coverageInvalidated: '个起点因缺价作废',

  distribution: '等待天数分布',
  distributionCount: '个已达标起点',
  distributionMin: '最短',
  distributionP50: '中位',
  distributionP90: '九成',
  distributionP99: '九十九',
  distributionMax: '最长',
  daysUnit: '天',
  excludedCosts: '未计入手续费、滑点与税。',
  navOverview: '市场概览',
  navCatalog: '指标库',
  navDatasets: '数据集下载',
  datasetsTitle: 'Signal Open Data',
  datasetsIntro:
    '可下载的 BTC 日频数据。数值沿用站内已经发布的口径。数据许可与代码许可分开，当前这张表按 CC BY\u2011NC 4.0 再分发，供非商业使用。',
  share: '分享',
  shareBusy: '生成中…',
  shareSubtitle: '比特币市场与链上指标',
  sharePrice: 'BTC 价格',
  shareStatus: '当前状态',
  shareNoHistory: '历史不足',
  shareHistory: '历史区间',
  shareDaily: '日线',
  shareSparse: '披露日',
  shareAsOf: '截至',
  viewAllMetrics: '查看全部指标 →',
  catalogTitle: '完整指标库',
  catalogCount: '共 {n} 项',
  catalogShown: '显示 {shown} / {total} 项',
  searchPlaceholder: '搜索指标',
  filterAll: '全部',
  noSearchHits: '没有匹配的指标',
  quoteClose: '最新收盘价',
  quoteRegular: '交易时间内报价',
  quotePre: '盘前报价',
  quotePost: '盘后报价',
  betaDemoTitle: '相同金额对比',
  betaPathTitle: '同期价格路径',
  alignedCloses: '已对齐的收盘',
  betaBlocked: '窗口不够，不发布弹性倍数。',
}

/**
 * 站点界面只有中文（ADR-021）。
 *
 * 取字典不需要传语言：全站只有一份文案，传一个 locale 进来只会让人以为
 * 还能切语言。语言参数仍然保留在组件 props 里——它决定取指标定义的哪一份文案
 * （`.zh`），那是数据层的接口，与界面语言是两回事。
 */
export function getDictionary(): Dictionary {
  return zh
}
