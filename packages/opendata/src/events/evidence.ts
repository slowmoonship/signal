import { readFileSync } from 'node:fs'

import { eventTypes, validateEvent, type Event, type Evidence } from './model.js'

const publicFields = ['announcedAt', 'availableAt'] as const
export type EvidenceAudit = {
  eventId: string
  evidence: Evidence
  announcedAt?: string | null
  availableAt?: string | null
  filingDate?: string
  primaryDocument?: string
}

export function readEvidenceAudit(path: string): EvidenceAudit[] {
  const input: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (!input || typeof input !== 'object' || !('events' in input) || !Array.isArray(input.events)) {
    throw new Error('Evidence audit must provide an events array')
  }
  const rows = input.events as EvidenceAudit[]
  if (rows.some((row) => !row || typeof row.eventId !== 'string' || !row.evidence)
    || new Set(rows.map((row) => row.eventId)).size !== rows.length) throw new Error('Invalid or duplicate audited event identity')
  return rows
}

export function applyEvidenceAudit(events: readonly Event[], audits: readonly EvidenceAudit[]): Event[] {
  const byId = new Map(events.map((event) => [event.id, event]))
  for (const audit of audits) {
    const old = byId.get(audit.eventId)
    if (!old) throw new Error(`Unknown audited event ${audit.eventId}`)
    if (audit.filingDate && (audit.filingDate !== old.date || !audit.primaryDocument
      || old.type !== 'strategy-disclosure' || audit.evidence.upstreamId !== old.identity)) {
      throw new Error(`Filing evidence does not match event ${old.id}`)
    }
    const proof = new Map(old.evidence.map((e) => [e.url, e]))
    proof.set(audit.evidence.url, audit.evidence)
    const primary = old.evidence[0]?.url
    const evidence = [...proof.values()].sort((a, b) => a.url === primary ? -1 : b.url === primary ? 1 : a.url.localeCompare(b.url))
    const next = { ...old, evidence }
    for (const field of publicFields) {
      const timestamp = audit[field]
      if (timestamp === undefined) continue
      if (timestamp === null) {
        if (audit.evidence.clock?.meaning !== 'stated-embargo') throw new Error('Clearing a clock requires audited embargo evidence')
        delete next[field]
        continue
      }
      const clock = audit.evidence.clock
      const allowed = clock?.meaning === 'public-release'
        || (field === 'announcedAt' && clock?.meaning === 'archived-message-dateline')
      if (!allowed || clock?.at !== timestamp || timestamp.slice(0, 10) !== next.date) {
        throw new Error(`Unsupported ${field} evidence for ${old.id}`)
      }
      next[field] = timestamp
    }
    validateEvent(next)
    if (JSON.stringify(next) !== JSON.stringify(old)) next.revision += 1
    byId.set(next.id, next)
  }
  return [...byId.values()]
}

export function temporalQuality(events: readonly Event[]) {
  const isMacro = (event: Event) => eventTypes[event.type][0] === 'macro'
  const hasFirstValue = (event: Event) => event.values?.some((value) => value.vintage === 'as-released')
  const summarize = (rows: readonly Event[]) => ({
    total: rows.length,
    dated: rows.length,
    occurred: rows.filter((event) => event.status === 'occurred').length,
    occurredAt: rows.filter((event) => event.occurredAt).length,
    announcedAt: rows.filter((event) => event.announcedAt).length,
    availableAt: rows.filter((event) => event.availableAt).length,
    officialEmbargo: rows.filter((event) => event.evidence.some((proof) => proof.clock?.meaning === 'stated-embargo')).length,
    edgarAcceptance: rows.filter((event) => event.evidence.some((proof) => proof.clock?.meaning === 'edgar-acceptance')).length,
    macroWithAsReleasedValue: rows.filter((event) => isMacro(event) && hasFirstValue(event)).length,
    macroWithAvailableAtAndAsReleasedValue: rows.filter((event) => isMacro(event) && event.availableAt && hasFirstValue(event)).length,
    macroSurpriseEligible: 0,
  })
  const categories = [...new Set(events.map((event) => eventTypes[event.type][0]))]
  const proofKinds: Record<string, number> = {}
  for (const event of events) {
    const levels = new Set(event.evidence.map((proof) => {
      if (proof.kind) return proof.kind
      if (proof.source === 'ledger') return 'ledger'
      if (proof.source === 'bitcointalk' || proof.source === 'cryptography') return 'firsthand'
      if (/\/(?:news\/20\d\d\/|newsevents\/press|news\.release\/archives\/)/.test(proof.url)) return 'official-release'
      if (proof.source === 'sec' && new URL(proof.url).pathname.startsWith('/Archives/')) return 'official-archive'
      return 'published-source'
    }))
    for (const level of levels) proofKinds[level] = (proofKinds[level] ?? 0) + 1
  }
  return {
    ...summarize(events),
    historical: summarize(events.filter((event) => event.isBackfilled)),
    byCategory: Object.fromEntries(categories.map((category) =>
      [category, summarize(events.filter((event) => eventTypes[event.type][0] === category))])),
    proofKinds,
  }
}
