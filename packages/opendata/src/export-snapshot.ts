/**
 * dwd_btc_snapshot_daily：每天计划采样时刻附近的链尖区块。
 *
 * 难度、权重、交易笔数来自已经发布的 Blockstream 读数。
 * 高度只在本地回填缓存的时间戳完全对上时填上。哈希没有被保存，这一轮不补请求。
 * 推荐费率和矿池集中度没有公开再分发许可，不写进表。
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { type TableRow } from './encode.js'
import { loadCurrentRows } from './materialize.js'
import { publishRelease, type ReleaseStatus } from './publish.js'
import { loadSeries, type LoadedSeries } from './read.js'
import { dictionaryText, licenseText, qualityText, sampleText, schemaText, storageOf, type ExcludedDoc, type FieldDoc } from './table-docs.js'

const DATASET = 'dwd_btc_snapshot_daily'
const PLAN_CLOCK = 'T04:37:00.000Z'

const LEDGER = { name: 'Bitcoin public ledger', url: 'https://bitcoin.org/en/bitcoin-paper' }

const EXCLUDED: readonly ExcludedDoc[] = [
  {
    name: 'block_hash',
    zh: '已发布的 JSON 和本地回填缓存都没有保存区块哈希。本轮不为了补哈希再请求 Blockstream。',
  },
  {
    name: 'recommended_hour_fee_sat_vb',
    zh: '推荐费率来自 mempool.space，站点没有确认公开再分发许可。只存在真实采样，也不能用成交费率回填。因此整列不开放。',
  },
  {
    name: 'mining_pool_hhi',
    zh: '矿池集中度使用 mempool.space 的矿池标签，标签是启发式，且没有确认再分发许可。滚动窗口、未知矿池的处理留在指标说明里，数值不开放。',
  },
]

const FIELDS: readonly FieldDoc[] = [
  field('scheduled_at', 'string', '计划采样时刻。GitHub Actions 的 cron 是每天 04:37 UTC。历史回填用的也是这个理论时刻，它不是当天的真实采集时间。', 'point'),
  field('observed_at', 'string', '逐行真实采集时间没有保存。历史回填不能把区块时间或计划时刻写成采集时间，所以这一列保持为空。序列级 ingestedAt 写在质量报告里。', 'point'),
  field('block_timestamp', 'string', '难度读数所在区块的时间。没有难度时用权重，再没有才用交易笔数。这是区块自己的时间，不是采集时间。', 'point'),
  field('block_height', 'double', '只在回填缓存里存在与该区块时间戳完全相同、且没有第二个高度的记录时填写。对不上就空着，不推测。', 'point'),
  field('difficulty', 'double', '该区块的挖矿难度，沿用 Blockstream 对 nBits 的读数。', 'point'),
  field('block_weight_wu', 'double', '该次采样读到的区块权重，单位是 weight unit。', 'point'),
  field('block_weight_timestamp', 'string', '权重读数的区块时间。与 block_timestamp 相同则留空，避免用同一个时间假装两次读取是同一区块。', 'point'),
  field('block_tx_count', 'double', '该次采样读到的区块交易笔数。源文件没有这一天时留空。', 'point'),
  field('block_tx_timestamp', 'string', '交易笔数读数的区块时间。与 block_timestamp 相同，或当天没有交易笔数时留空。', 'point'),
  field('block_fields_aligned', 'string', 'aligned 表示难度、权重、交易笔数里已经有的时间戳相同。split 表示它们不是同一个区块。block_timestamp 属于难度读数；没有难度时才改用权重，再没有才用交易笔数。block_weight_wu 在 block_weight_timestamp 为空时属于 block_timestamp 那一区块，否则属于 block_weight_timestamp。block_tx_count 同样：block_tx_timestamp 为空就属于 block_timestamp，否则属于它自己的时间。缺交易笔数本身不构成 split。', 'point'),
]

function field(name: string, storage: 'double' | 'string', noteZh: string, window: string): FieldDoc {
  return {
    name,
    logicalType: storage === 'string' ? 'text' : 'number',
    unit: name === 'difficulty' ? 'difficulty' : name.endsWith('_wu') ? 'wu' : name.endsWith('_count') || name.endsWith('_height') ? 'count' : null,
    aggregation: 'point',
    window,
    descriptionZh: noteZh,
    noteZh,
    methodologyZh: '读取已经发布的 difficulty、block-weight、block-tx-count。计划时刻固定为当日 04:37:00Z。高度来自本地 data/backfill/blocks.json 的精确时间戳匹配。',
    license: LEDGER,
    sources: [{ provider: 'Bitcoin ledger', metric: 'block header' }, { provider: 'Blockstream Esplora', metric: name }],
    storage,
  }
}

function iso(ts: number): string {
  return new Date(ts * 1000).toISOString()
}

function loadHeightIndex(file: string): Map<number, number> {
  const index = new Map<number, number>()
  if (!existsSync(file)) return index
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (typeof parsed !== 'object' || parsed === null || !Array.isArray((parsed as { blocks?: unknown }).blocks)) return index
  const ambiguous = new Set<number>()
  for (const row of (parsed as { blocks: unknown[] }).blocks) {
    if (!Array.isArray(row) || typeof row[0] !== 'number' || typeof row[1] !== 'number') continue
    const height = row[0]
    const ts = row[1]
    const previous = index.get(ts)
    if (previous === undefined) index.set(ts, height)
    else if (previous !== height) ambiguous.add(ts)
  }
  for (const ts of ambiguous) index.delete(ts)
  return index
}

function loadOptional(dataDir: string, id: string): LoadedSeries | null {
  const file = join(dataDir, `${id}.json`)
  if (!existsSync(file)) return null
  return loadSeries(file, id)
}

function previousRows(datasetDir: string): TableRow[] {
  return loadCurrentRows(datasetDir, ['dt'])
}

export type SnapshotExport = Readonly<{
  status: ReleaseStatus
  rows: number
  columns: readonly string[]
  withheld: readonly string[]
}>

export function snapshotDocuments(
  rows: readonly TableRow[],
  meta: { sourceTime: string | null; ingestedAt: string | null; stale: boolean },
): { schema: string; dictionary: string; quality: string } {
  return {
    schema: schemaText(DATASET, FIELDS, EXCLUDED),
    dictionary: dictionaryText({
      title: 'BTC 每日时点采样',
      grainZh: 'BTC 主网 × 每日计划采样',
      primaryKey: 'dt',
      intro: [
        '每一行是一天的计划采样，不是 UTC 自然日的汇总。',
        'scheduled_at 永远是当天 04:37:00Z。它是采集计划，也是历史回填使用的理论时刻。',
        'observed_at 保持为空：逐行采集时间没有保存，不能用区块时间代替。',
        '难度、权重、交易笔数的时间戳不同，就在各自的时间列写明，并把 block_fields_aligned 标成 split。split 时不要把三列读成同一个区块。',
        '推荐费率只在 Signal 开始采样后才有，且许可未确认，不进入本表。矿池集中度同样不进入。',
      ],
      fields: FIELDS,
      excluded: EXCLUDED,
    }),
    quality: qualityText({
      dataset: DATASET,
      rows,
      fields: FIELDS,
      sourceTime: meta.sourceTime,
      ingestedAt: meta.ingestedAt,
      stale: meta.stale,
      omitStructural: ['observed_at', 'block_weight_timestamp', 'block_tx_timestamp'],
      notes: [
        {
          field: 'block_height',
          kind: 'source-anomaly',
          noteZh: '高度只来自本地回填缓存的精确时间戳。缓存没有、或同一时间戳对应两个高度时留空。之后的导出如果没有缓存，不会把已经写上的高度撤销。',
        },
        {
          field: 'observed_at',
          kind: 'source-anomaly',
          noteZh: '逐行采集时间未被保存。计划时刻和区块时间都不是采集时间，所以这一列保持为空，不补造。',
        },
        {
          field: 'block_fields_aligned',
          kind: 'source-anomaly',
          noteZh: 'block_weight_timestamp 或 block_tx_timestamp 有值，表示该读数不是 block_timestamp 的那个区块。空着表示与 block_timestamp 相同，不是缺测，也不是字段过期。难度值属于 block_timestamp；权重值属于权重时间列，空则与 block_timestamp 相同；交易笔数属于交易时间列，空则与 block_timestamp 相同。',
        },
      ],
    }),
  }
}

export function exportBtcSnapshotDaily(input: {
  dataDir: string
  outRoot: string
  releaseDate: string
  generatedAt: string
  publishedAt: string | null
  confirmPublication?: boolean
  establishBaseline?: boolean
  inputBatchId?: string | null
  cachePath?: string
}): SnapshotExport {
  const difficulty = loadOptional(input.dataDir, 'difficulty')
  const weight = loadOptional(input.dataDir, 'block-weight')
  const tx = loadOptional(input.dataDir, 'block-tx-count')
  if (!difficulty && !weight && !tx) {
    throw new Error('难度、权重、交易笔数三份快照都不在，拒绝发布空的时点表')
  }
  const heights = loadHeightIndex(input.cachePath ?? join(input.dataDir, '..', '..', 'data', 'backfill', 'blocks.json'))
  const columns = FIELDS.map((item) => item.name)
  const explicit = new Set<string>()
  const incoming: TableRow[] = []
  const days = new Set<string>([
    ...(difficulty ? difficulty.byDay.keys() : []),
    ...(weight ? weight.byDay.keys() : []),
    ...(tx ? tx.byDay.keys() : []),
  ])
  for (const dt of [...days].sort()) {
    const block = difficulty?.byDay.get(dt)
    const weightPoint = weight?.byDay.get(dt)
    const txPoint = tx?.byDay.get(dt)
    const blockTs = block?.ts ?? weightPoint?.ts ?? txPoint?.ts
    const cells: Record<string, string | null> = {
      scheduled_at: `${dt}${PLAN_CLOCK}`,
      observed_at: null,
      block_timestamp: blockTs === undefined ? null : iso(blockTs),
      block_height: null,
      difficulty: block?.raw ?? null,
      block_weight_wu: weightPoint?.raw ?? null,
      block_weight_timestamp: weightPoint && blockTs !== undefined && weightPoint.ts !== blockTs ? iso(weightPoint.ts) : null,
      block_tx_count: txPoint?.raw ?? null,
      block_tx_timestamp: txPoint && txPoint.raw !== null && blockTs !== undefined && txPoint.ts !== blockTs ? iso(txPoint.ts) : null,
      block_fields_aligned: null,
    }
    const mark = (name: string) => explicit.add(`${dt}|${name}`)
    mark('scheduled_at')
    mark('observed_at')
    if (blockTs !== undefined) mark('block_timestamp')
    if (block) mark('difficulty')
    if (weightPoint) {
      mark('block_weight_wu')
      mark('block_weight_timestamp')
    }
    if (txPoint) {
      mark('block_tx_count')
      mark('block_tx_timestamp')
    }
    const heightTs = block?.ts ?? weightPoint?.ts
    const height = heightTs === undefined ? undefined : heights.get(heightTs)
    if (height !== undefined) {
      cells['block_height'] = String(height)
      mark('block_height')
    }
    incoming.push({ key: dt, dt, cells })
  }

  const datasetDir = join(input.outRoot, 'btc', DATASET)
  const previous = previousRows(datasetDir)
  const prevByDay = new Map(previous.map((row) => [row.dt, row]))
  const nextByDay = new Map(incoming.map((row) => [row.dt, row]))
  const rows = [...new Set([...prevByDay.keys(), ...nextByDay.keys()])].sort().map((dt) => {
    const old = prevByDay.get(dt)
    const next = nextByDay.get(dt)
    if (!next) return old as TableRow
    if (!old) return next
    const cells: Record<string, string | null> = {}
    for (const name of columns) {
      const value = next.cells[name] ?? null
      const kept = old.cells[name] ?? null
      if (value !== null) cells[name] = value
      else if (explicit.has(`${dt}|${name}`)) cells[name] = null
      else cells[name] = kept
    }
    return { key: dt, dt, cells }
  }).map((row) => {
    const split = (row.cells['block_weight_timestamp'] ?? null) !== null || (row.cells['block_tx_timestamp'] ?? null) !== null
    return {
      key: row.key ?? row.dt,
      dt: row.dt,
      cells: { ...row.cells, block_fields_aligned: split ? 'split' : 'aligned' },
    }
  })

  const starts = rows.map((row) => row.dt)
  const docs = snapshotDocuments(rows, {
    sourceTime: difficulty?.sourceTime ?? weight?.sourceTime ?? null,
    ingestedAt: difficulty?.ingestedAt ?? weight?.ingestedAt ?? null,
    stale: difficulty?.stale === true || weight?.stale === true || tx?.stale === true,
  })
  const schema = docs.schema
  const dictionary = docs.dictionary
  const quality = docs.quality
  const license = licenseText({
    title: 'dwd_btc_snapshot_daily 数据许可',
    paragraphs: [
      '本表开放的是比特币区块头中的事实：时间、高度、难度、权重和交易笔数。',
      'Blockstream Esplora 是读取路径。Esplora 软件的 MIT 许可不覆盖这些数字，这些数字也不是 CC0。',
      '使用时请保留“来自比特币公共账本”的说明。不要把本表写成 Coin Metrics 的 CC BY-NC，也不要写成代码仓库的许可证。',
      '推荐费率和矿池集中度没有写入本表。',
    ],
  })
  const published = publishRelease({
    outRoot: input.outRoot,
    dataset: DATASET,
    primaryKey: ['dt'],
    columns,
    storage: storageOf(FIELDS),
    rows,
    deleted: [],
    columnCount: columns.length + 1,
    businessFieldCount: columns.length,
    schemaText: schema,
    dictionaryText: dictionary,
    qualityText: quality,
    licenseText: license,
    sampleText: sampleText(DATASET, rows, FIELDS),
    card: {
      id: DATASET,
      version: 'V0.2.1',
      nameZh: 'BTC 每日时点采样',
      nameEn: 'BTC daily chain tip',
      summaryZh: '每天计划采样时刻读到的链尖区块。计划时刻不是采集时间。费率和矿池集中度未开放。',
      grainZh: 'BTC 主网 × 每日计划采样',
      frequencyZh: '每日。计划时刻为 04:37 UTC。逐行采集时间未保存。',
      license: {
        name: LEDGER.name,
        url: LEDGER.url,
        summaryZh: '区块头事实来自比特币公共账本。Blockstream 只是读取路径。不是 MIT，也不是 CC0。',
      },
      coverage: { start: starts[0] ?? null, end: starts[starts.length - 1] ?? null },
      withheld: EXCLUDED.map((item) => item.name),
    },
    releaseDate: input.releaseDate,
    generatedAt: input.generatedAt,
    publishedAt: input.publishedAt,
    confirmPublication: input.confirmPublication === true,
    establishBaseline: input.establishBaseline === true,
    inputBatchId: input.inputBatchId ?? null,
    upstreamStale: difficulty?.stale === true || weight?.stale === true || tx?.stale === true,
    pointInTimeZh: 'scheduled_at 是计划时刻 04:37:00Z，不是采集时间。observed_at 没有保存，保持为空。',
    lineageNotes: [
      '本表不读其他开放数据表。上游快照失败时，这张表保持上一份文件，不标成已更新。',
      '推荐费率和矿池集中度不在列里，也不通过其他字段输出数值。',
    ],
    noteZh: '首次发布包含当时能对齐的全部链尖采样。不补造更早的每日增量包。',
    noteEn: 'The first release contains the chain-tip samples that could be aligned. Earlier daily packages are not invented.',
  })
  return { status: published.status, rows: rows.length, columns, withheld: EXCLUDED.map((item) => item.name) }
}
