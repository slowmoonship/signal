import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { pretty, sha256 } from './hash.js'
import { replaceDatasetDir, type ReleaseManifest } from './publish.js'

const PUBLIC_ROOT = 'https://slowmoonship.github.io/signal/datasets/'

/** Confirm only the exact snapshot and immutable payloads served by Pages. */
export async function confirmPublication(outRoot: string, when: string, evidence: string, only?: string): Promise<number> {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(when) || !Number.isFinite(Date.parse(when)) || Date.parse(when) > Date.now()) {
    throw new Error('已完成的部署必须提供有效的 UTC 发布时间')
  }
  if (!/^https:\/\/github\.com\/slowmoonship\/signal\/actions\/runs\/\d+(?:\/job\/\d+)?$/.test(evidence)) {
    throw new Error('必须提供已确认的 Pages Actions 部署记录')
  }
  const catalogPath = join(outRoot, 'catalog.json')
  const catalog = JSON.parse(readFileSync(catalogPath, 'utf8')) as {
    datasets: { id: string; status: string; publishedAt?: string | null; baselinePublishedAt?: string | null }[]
  }
  const cards = catalog.datasets.filter((card) => card.status !== 'planned' && (only === undefined || card.id === only))
  if (cards.length === 0) throw new Error('没有可确认的数据集')
  const stamp = <T extends { publishedAt: string | null; generatedAt: string }>(entry: T) => {
    if (entry.publishedAt === null || Date.parse(when) < Date.parse(entry.publishedAt)) {
      if (Date.parse(when) < Date.parse(entry.generatedAt)) throw new Error('部署时间早于数据生成时间')
      return { ...entry, publishedAt: when, publicationEvidence: evidence }
    }
    return entry
  }

  const updates = await Promise.all(cards.map(async (card) => {
    const dir = join(outRoot, 'btc', card.id)
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as ReleaseManifest
    const refs = [manifest.baseline.files.csv, manifest.baseline.files.parquet, manifest.latest.files.csv, manifest.latest.files.parquet]
    for (const delta of manifest.deltas) {
      if (delta.batchId !== manifest.latest.batchId || stamp(delta) === delta) continue
      refs.push(delta)
      if (delta.parquet) refs.push(delta.parquet)
    }
    const publicManifest = await fetch(new URL(`btc/${card.id}/manifest.json`, PUBLIC_ROOT), { signal: AbortSignal.timeout(30_000) })
    if (!publicManifest.ok) throw new Error(`${card.id}：线上 Manifest 无法读取`)
    const online = await publicManifest.json() as ReleaseManifest
    if (online.latest.batchId !== manifest.latest.batchId
      || online.latest.files.csv.sha256 !== manifest.latest.files.csv.sha256
      || online.latest.files.parquet.sha256 !== manifest.latest.files.parquet.sha256) {
      throw new Error(`${card.id}：线上全量与待确认批次不同`)
    }
    // Serial per table bounds memory when checking large text and Parquet files.
    for (const ref of refs) {
      const response = await fetch(new URL(`btc/${card.id}/${ref.path}`, PUBLIC_ROOT), { signal: AbortSignal.timeout(90_000) })
      if (!response.ok || sha256(Buffer.from(await response.arrayBuffer())) !== ref.sha256) {
        throw new Error(`${card.id}/${ref.path}：公开文件校验失败`)
      }
    }
    const files = new Map<string, Buffer>()
    const baseline = stamp(manifest.baseline)
    const latest = stamp(manifest.latest)
    const deltas = manifest.deltas.map((delta) => {
      const stamped = delta.batchId === manifest.latest.batchId ? stamp(delta) : delta
      if (stamped !== delta) {
        const detail = JSON.parse(readFileSync(join(dir, delta.manifestPath), 'utf8')) as Record<string, unknown>
        files.set(delta.manifestPath, Buffer.from(pretty({ ...detail, publishedAt: when, publicationEvidence: evidence })))
      }
      return stamped
    })
    if (baseline === manifest.baseline && latest === manifest.latest && files.size === 0) return null
    files.set('manifest.json', Buffer.from(pretty({ ...manifest, baseline, latest, deltas })))
    const lineagePath = join(dir, 'lineage.json')
    if (existsSync(lineagePath)) {
      const lineage = JSON.parse(readFileSync(lineagePath, 'utf8')) as Record<string, unknown>
      files.set('lineage.json', Buffer.from(pretty({ ...lineage, publishedAt: latest.publishedAt,
        baselinePublishedAt: baseline.publishedAt, publicationEvidence: 'publicationEvidence' in latest ? latest.publicationEvidence : lineage['publicationEvidence'] })))
    }
    return { dir, card, baseline, latest, files }
  }))
  let changed = 0
  for (const update of updates) {
    if (update === null) continue
    const { dir, card, baseline, latest, files } = update
    card.status = 'published'
    card.publishedAt = latest.publishedAt
    card.baselinePublishedAt = baseline.publishedAt
    replaceDatasetDir(dir, files, { path: catalogPath, body: pretty(catalog) }, { replaceBaseline: false, metadataOnly: true })
    changed += 1
  }
  return changed
}
