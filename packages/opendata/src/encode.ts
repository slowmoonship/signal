/**
 * CSV、Parquet 和增量 ZIP。
 *
 * CSV 的空字段是 NULL，不是 0，也不是字符串 "null"。
 * Parquet 用真正的空值。两边都不再做一次数值格式化。
 */

import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'

import { parquetWriteBuffer } from 'hyparquet-writer'

export type Cell = string | null

export type TableRow = Readonly<{
  /** 联合主键。缺省时等于 dt。长表用它区分同一天的多行。 */
  key?: string
  dt: string
  cells: Readonly<Record<string, Cell>>
}>

export function rowKey(row: Pick<TableRow, 'key' | 'dt'>): string {
  return row.key ?? row.dt
}

export type DeltaRow = Readonly<{
  op: 'upsert' | 'delete'
  key?: string
  dt: string
  cells: Readonly<Record<string, Cell>>
}>

function escapeCell(value: Cell): string {
  if (value === null) return ''
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

function* csvRecords(text: string): Generator<string[]> {
  if (!text.includes('"')) {
    for (const line of text.split(/\r?\n/)) if (line) yield line.split(',')
    return
  }
  const field = /(?:"((?:""|[^"])*)"|([^",\r\n]*))([,\r\n]|$)/y
  let record: string[] = []
  let offset = 0
  while (offset < text.length) {
    field.lastIndex = offset
    const match = field.exec(text)
    if (!match || field.lastIndex === offset) throw new Error('CSV 字段转义不正确')
    record.push(match[1]?.replaceAll('""', '"') ?? match[2] ?? '')
    const delimiter = match[3]
    offset = field.lastIndex
    if (delimiter === ',') continue
    if (delimiter === '\r' && text[offset] === '\n') offset += 1
    yield record
    record = []
  }
  if (record.length) yield [...record, '']
}

export function toCsv(columns: readonly string[], rows: readonly TableRow[]): string {
  const header = ['dt', ...columns].join(',')
  const lines = [header]
  for (const row of rows) {
    lines.push([row.dt, ...columns.map((name) => escapeCell(row.cells[name] ?? null))].join(','))
  }
  return `${lines.join('\n')}\n`
}

export function parseCsv(text: string, keyColumns: readonly string[] = ['dt']): { columns: string[]; rows: TableRow[] } {
  const records = csvRecords(text)
  const first = records.next()
  const header = first.done ? [] : first.value
  if (header[0] !== 'dt') throw new Error('CSV 缺少 dt 列')
  const columns = header.slice(1)
  const rows: TableRow[] = []
  for (const fields of records) {
    if (fields.length !== header.length) throw new Error('CSV 列数与表头不一致')
    const dt = fields[0]
    if (!dt) throw new Error('CSV 有空的日期')
    const cells: Record<string, Cell> = {}
    for (let i = 0; i < columns.length; i += 1) {
      const name = columns[i]
      if (!name) continue
      const field = fields[i + 1] ?? ''
      cells[name] = field === '' ? null : field
    }
    const key = keyColumns.map((name) => (name === 'dt' ? dt : cells[name] ?? '')).join('|')
    rows.push({ key, dt, cells })
  }
  return { columns, rows }
}

export function toDeltaCsv(columns: readonly string[], rows: readonly DeltaRow[], primaryKey: readonly string[] = ['dt']): string {
  const lines = [['op', 'dt', ...columns].join(',')]
  for (const row of rows) {
    const values = columns.map((name) => escapeCell(row.op === 'delete' && !primaryKey.includes(name) ? null : row.cells[name] ?? null))
    lines.push([row.op, row.dt, ...values].join(','))
  }
  return `${lines.join('\n')}\n`
}

export function parseDeltaCsv(text: string, keyColumns: readonly string[] = ['dt']): { columns: string[]; rows: DeltaRow[] } {
  const records = csvRecords(text)
  const first = records.next()
  const header = first.done ? [] : first.value
  if (header[0] !== 'op' || header[1] !== 'dt') throw new Error('增量 CSV 必须以 op,dt 开头')
  const columns = header.slice(2)
  const rows: DeltaRow[] = []
  for (const fields of records) {
    if (fields.length !== header.length) throw new Error('CSV 列数与表头不一致')
    const op = fields[0]
    const dt = fields[1]
    if ((op !== 'upsert' && op !== 'delete') || !dt) throw new Error(`无法识别的增量行：${fields.join(",")}`)
    const cells: Record<string, Cell> = {}
    for (let i = 0; i < columns.length; i += 1) {
      const name = columns[i]
      if (!name) continue
      const field = fields[i + 2] ?? ''
      cells[name] = field === '' ? null : field
    }
    const key = keyColumns.map((name) => (name === 'dt' ? dt : cells[name] ?? '')).join('|')
    rows.push({ op, key, dt, cells })
  }
  return { columns, rows }
}

/** 按主键把增量应用到基线。upsert 替换整行，delete 删掉该日。 */
export function applyDeltas(baseline: readonly TableRow[], deltas: readonly (readonly DeltaRow[])[]): TableRow[] {
  const byDay = new Map<string, TableRow>()
  for (const row of baseline) byDay.set(rowKey(row), row)
  for (const delta of deltas) {
    for (const row of delta) {
      const key = row.key ?? row.dt
      if (row.op === 'delete') byDay.delete(key)
      else byDay.set(key, { key, dt: row.dt, cells: row.cells })
    }
  }
  return [...byDay.values()].sort((a, b) => (rowKey(a) < rowKey(b) ? -1 : rowKey(a) > rowKey(b) ? 1 : 0))
}

/** 每日增量。op 与 key 是字符串；数值列与全量 Parquet 使用同一种存储。 */
export function toDeltaParquet(
  columns: readonly string[],
  rows: readonly DeltaRow[],
  storage: Readonly<Record<string, 'double' | 'string'>> = {},
  codec: 'UNCOMPRESSED' | 'SNAPPY' = 'UNCOMPRESSED',
): Buffer {
  const columnData = [
    { name: 'op', data: rows.map((row) => row.op), type: 'STRING' as const, nullable: false },
    { name: 'key', data: rows.map((row) => row.key ?? row.dt), type: 'STRING' as const, nullable: false },
    { name: 'dt', data: rows.map((row) => row.dt), type: 'STRING' as const, nullable: false },
    ...columns.map((name) => {
      const kind = storage[name] ?? 'double'
      return {
        name,
        data: rows.map((row) => {
          if (row.op === 'delete') return null
          const raw = row.cells[name] ?? null
          if (raw === null) return null
          return kind === 'string' ? raw : Number(raw)
        }),
        type: kind === 'string' ? 'STRING' as const : 'DOUBLE' as const,
        nullable: true as const,
      }
    }),
  ]
  const arrayBuffer = parquetWriteBuffer({
    columnData,
    codec,
    rowGroupSize: 1_000_000,
    createdBy: 'signal-opendata',
  })
  return Buffer.from(arrayBuffer)
}

export function deltaLocation(releaseDate: string, revision: number): {
  zipPath: string
  parquetPath: string
  manifestPath: string
} {
  const dir = revision === 1 ? `daily/${releaseDate}` : `daily/${releaseDate}/r${revision}`
  return {
    zipPath: `${dir}/delta.zip`,
    parquetPath: `${dir}/delta.parquet`,
    manifestPath: `${dir}/manifest.json`,
  }
}

export function toParquet(
  columns: readonly string[],
  rows: readonly TableRow[],
  storage: Readonly<Record<string, 'double' | 'string'>> = {},
  codec: 'UNCOMPRESSED' | 'SNAPPY' = 'UNCOMPRESSED',
): Buffer {
  const columnData = [
    { name: 'dt', data: rows.map((row) => row.dt), type: 'STRING' as const, nullable: false },
    ...columns.map((name) => {
      const kind = storage[name] ?? 'double'
      return {
        name,
        data: rows.map((row) => {
          const raw = row.cells[name] ?? null
          if (raw === null) return null
          return kind === 'string' ? raw : Number(raw)
        }),
        type: kind === 'string' ? 'STRING' as const : 'DOUBLE' as const,
        nullable: true as const,
      }
    }),
  ]
  const arrayBuffer = parquetWriteBuffer({
    columnData,
    codec,
    // 第一版行数是几千，一个行组就够。默认的 1000 行前缀会把同一张表拆成两截。
    rowGroupSize: 1_000_000,
    createdBy: 'signal-opendata',
  })
  return Buffer.from(arrayBuffer)
}

type ZipEntry = Readonly<{ name: string; data: Buffer }>

function dosStamp(): { time: number; date: number } {
  return { time: 0, date: 0 }
}

/** 最小 ZIP。只给每日增量用，文件名由本程序生成。 */
export function zip(entries: readonly ZipEntry[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const compressed = deflateRawSync(entry.data)
    const checksum = crc32(entry.data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(8, 8)
    const stamp = dosStamp()
    local.writeUInt16LE(stamp.time, 10)
    local.writeUInt16LE(stamp.date, 12)
    local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(Buffer.concat([local, name, compressed]))

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(8, 10)
    central.writeUInt16LE(stamp.time, 12)
    central.writeUInt16LE(stamp.date, 14)
    central.writeUInt32LE(checksum, 16)
    central.writeUInt32LE(compressed.length, 20)
    central.writeUInt32LE(entry.data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(Buffer.concat([central, name]))
    offset += local.length + name.length + compressed.length
  }
  const centralDir = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...locals, centralDir, eocd])
}

export function unzip(archive: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>()
  let offset = 0
  while (offset + 4 <= archive.length) {
    const signature = archive.readUInt32LE(offset)
    if (signature !== 0x04034b50) break
    const method = archive.readUInt16LE(offset + 8)
    const compressedSize = archive.readUInt32LE(offset + 18)
    const nameLength = archive.readUInt16LE(offset + 26)
    const extraLength = archive.readUInt16LE(offset + 28)
    const nameStart = offset + 30
    const name = archive.subarray(nameStart, nameStart + nameLength).toString('utf8')
    const dataStart = nameStart + nameLength + extraLength
    const compressed = archive.subarray(dataStart, dataStart + compressedSize)
    const data = method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed)
    out.set(name, data)
    offset = dataStart + compressedSize
  }
  return out
}
