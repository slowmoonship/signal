export const EVENT_DATASET = 'dwd_btc_major_events'

export const categories = {
  macro: ['宏观', 'Macro'], regulation: ['监管', 'Regulation'], etf: ['ETF', 'ETF'],
  corporate: ['企业', 'Corporate'], government: ['政府', 'Government'],
  protocol: ['协议', 'Protocol'], infrastructure: ['基础设施', 'Infrastructure'], security: ['安全', 'Security'],
} as const

export const eventTypes = {
  'fomc-decision': ['macro', 'high'], 'fomc-emergency': ['macro', 'major'],
  'us-cpi': ['macro', 'high'], 'us-payrolls': ['macro', 'high'], 'us-pce': ['macro', 'routine'], 'us-gdp': ['macro', 'high'],
  'regulatory-ruling': ['regulation', 'major'], 'spot-etf-approval': ['etf', 'major'],
  'strategy-disclosure': ['corporate', 'routine'], 'corporate-reserve': ['corporate', 'high'],
  'sovereign-reserve': ['government', 'major'], 'genesis': ['protocol', 'major'],
  'halving': ['protocol', 'major'], 'soft-fork': ['protocol', 'major'],
  'exchange-bankruptcy': ['infrastructure', 'major'], 'exchange-security-disclosure': ['security', 'major'],
  'protocol-publication': ['protocol', 'major'], 'protocol-fork': ['protocol', 'major'],
  'protocol-incident': ['security', 'major'], 'historical-adoption': ['infrastructure', 'high'],
  'market-launch': ['infrastructure', 'high'], 'market-restructuring': ['infrastructure', 'high'],
  'regulatory-policy': ['regulation', 'high'], 'etf-launch': ['etf', 'high'],
  'etf-rule-change': ['etf', 'high'], 'government-disposition': ['government', 'high'],
} as const
export const statuses = ['scheduled', 'occurred', 'postponed', 'cancelled', 'unconfirmed'] as const
export const importanceLevels = ['major', 'high', 'routine'] as const
export type EventType = keyof typeof eventTypes
export type Status = typeof statuses[number]
export type Importance = typeof importanceLevels[number]

export const sources = {
  fed: { name: 'Federal Reserve', hosts: ['www.federalreserve.gov'], license: 'US federal public information (facts only)', modes: ['fomc-decision','fomc-emergency'] },
  bls: { name: 'Bureau of Labor Statistics', hosts: ['www.bls.gov'], license: 'BLS public information (facts only)', modes: ['us-cpi','us-payrolls'] },
  bea: { name: 'Bureau of Economic Analysis', hosts: ['www.bea.gov'], license: 'BEA public information (facts only)', modes: ['us-pce','us-gdp'] },
  sec: { name: 'SEC EDGAR', hosts: ['www.sec.gov'], license: 'US filing and regulatory facts (issuer prose excluded)', modes: ['spot-etf-approval','strategy-disclosure','corporate-reserve','regulatory-policy','etf-launch','etf-rule-change','market-launch','protocol-fork'] },
  courts: { name: 'U.S. Courts / GovInfo', hosts: ['www.govinfo.gov'], license: 'US federal public information (facts only)', modes: ['regulatory-ruling','exchange-bankruptcy','spot-etf-approval'] },
  executive: { name: 'The White House', hosts: ['www.whitehouse.gov'], license: 'US federal public information (facts only)', modes: ['sovereign-reserve'] },
  ledger: { name: 'Bitcoin ledger / Blockstream', hosts: ['blockstream.info'], license: 'Public ledger facts (no source software or prose)', modes: ['genesis','halving','soft-fork','historical-adoption'] },
  doj: { name: 'U.S. Department of Justice', hosts: ['www.justice.gov'], license: 'US federal public information (facts only)', modes: ['exchange-security-disclosure','exchange-bankruptcy','regulatory-ruling','government-disposition'] },
  cryptography: { name: 'Cryptography mailing list original archive', hosts: ['www.metzdowd.com'], license: 'Original correspondence retained by its authors; documented facts only', modes: ['protocol-publication'] },
  bitcointalk: { name: 'Bitcoin Forum author posts', hosts: ['bitcointalk.org'], license: 'Participant facts only; no post text or images redistributed', modes: ['historical-adoption'] },
  'bitcoin-project': { name: 'Bitcoin Core and Bitcoin improvement proposals', hosts: ['bitcoincore.org', 'github.com'], license: 'Project record facts only; document and software licenses remain separate', modes: ['protocol-incident','protocol-fork','soft-fork'] },
  fincen: { name: 'FinCEN', hosts: ['www.fincen.gov'], license: 'US federal regulatory facts', modes: ['regulatory-policy'] },
  'cn-regulators': { name: 'China ministry and regulator publications', hosts: ['www.miit.gov.cn', 'www.csrc.gov.cn', 'www.safe.gov.cn', 'www.ndrc.gov.cn'], license: 'Public regulatory facts only; no third-party site material', modes: ['regulatory-policy'] },
  'japan-fsa': { name: 'Japan Financial Services Agency', hosts: ['www.fsa.go.jp'], license: 'Regulatory facts only; no document or third-party material reproduced', modes: ['regulatory-policy'] },
  'eur-lex': { name: 'EUR-Lex Official Journal', hosts: ['eur-lex.europa.eu'], license: 'EU legislative facts; EUR-Lex source and reuse terms retained', modes: ['regulatory-policy'] },
  fca: { name: 'UK Financial Conduct Authority', hosts: ['www.fca.org.uk'], license: 'Regulatory facts only; FCA source and site terms retained', modes: ['regulatory-policy'] },
  salvador: { name: 'Legislative Assembly of El Salvador', hosts: ['www.asamblea.gob.sv'], license: 'Legislative facts only, original text not reproduced', modes: ['regulatory-policy'] },
  mtgox: { name: 'Mt. Gox court-appointed trustee', hosts: ['www.mtgox.com'], license: 'Trustee report facts only, no document reproduction', modes: ['exchange-bankruptcy','market-restructuring'] },
  cme: { name: 'CME Group', hosts: ['www.cmegroup.com'], license: 'Documented launch facts only; no market feed or text redistribution', modes: ['market-launch','historical-adoption'] },
  cboe: { name: 'Cboe', hosts: ['cdn.cboe.com'], license: 'Documented launch facts only; no market feed or text redistribution', modes: ['market-launch'] },
  paypal: { name: 'PayPal official newsroom', hosts: ['newsroom.paypal-corp.com'], license: 'Company announcement facts only', modes: ['market-launch'] },
  hkex: { name: 'Hong Kong Exchanges and Clearing', hosts: ['www.hkex.com.hk'], license: 'Listing facts only; no market data or exchange content redistribution', modes: ['etf-launch'] },
  tsx: { name: 'Toronto Stock Exchange', hosts: ['www.tsx.com'], license: 'Issuer-reported listing facts only, no document redistribution', modes: ['etf-launch'] },
  bitfinex: { name: 'Bitfinex original statements', hosts: ['blog.bitfinex.com'], license: 'Issuer facts only; no statement or images redistributed', modes: ['exchange-security-disclosure'] },
  ice: { name: 'Intercontinental Exchange', hosts: ['ir.theice.com'], license: 'Exchange announcement facts only', modes: ['market-launch'] },
  fdic: { name: 'Federal Deposit Insurance Corporation', hosts: ['www.fdic.gov'], license: 'US federal agency facts only', modes: ['market-restructuring'] },
  'sec-metadata': { name: 'SEC EDGAR submission metadata', hosts: ['data.sec.gov'], license: 'US federal filing metadata facts only', modes: ['strategy-disclosure'] },
  'sf-fed-study': { name: 'Federal Reserve Bank of San Francisco USMPD', hosts: ['www.frbsf.org'], license: 'Timing corroboration credited to the San Francisco Fed; source site terms apply, no market data redistributed', modes: ['fomc-decision','fomc-emergency'] },
} as const

export type SourceId = keyof typeof sources
export type EventValue = { key: string; value: number; unit: string; vintage: 'as-released' | 'revised' | 'reported' }
const evidenceKinds = ['official-release', 'official-archive', 'official-research', 'ledger', 'firsthand', 'protocol-document'] as const
const clockMeanings = ['public-release', 'stated-embargo', 'edgar-acceptance', 'archived-message-dateline'] as const
export type Evidence = {
  source: SourceId; url: string; upstreamId: string
  kind?: typeof evidenceKinds[number]
  clock?: { at: string; precision: 'minute' | 'second'; meaning: typeof clockMeanings[number] }
}
export type InputEvent = {
  type: EventType; identity: string; entity: string; country?: string
  titleZh: string; titleEn: string; summaryZh: string; summaryEn: string
  date: string; status: Status; scheduledAt?: string; occurredAt?: string; announcedAt?: string; availableAt?: string
  period?: string; values?: EventValue[]; previousValue?: number; curator?: string
  importance?: Importance; importanceReason?: string; evidence: Evidence[]
}
export type Event = InputEvent & {
  id: string; firstSeenAt: string; firstScheduledAt?: string; firstScheduledDate?: string; revision: number; isBackfilled: boolean
}
export const validDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
const validTime = (s: unknown): s is string => typeof s === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().replace('.000Z', 'Z') === s.replace('.000Z', 'Z')
const slug = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/

export function validateEvent(value: unknown): asserts value is InputEvent {
  if (!value || typeof value !== 'object') throw new Error('Event must be an object')
  const event = value as InputEvent
  if (!Object.hasOwn(eventTypes, event.type) || typeof event.identity !== 'string' || !slug.test(event.identity) || !validDate(event.date)
    || !statuses.includes(event.status) || [event.titleZh, event.titleEn, event.summaryZh, event.summaryEn, event.entity]
      .some((s) => typeof s !== 'string' || !s.trim())) throw new Error('Invalid event identity, date, state or bilingual text')
  if (event.country !== undefined && !/^[A-Z]{2}$/.test(event.country)) throw new Error('Invalid country code')
  if (event.importance !== undefined && (!importanceLevels.includes(event.importance) || !event.importanceReason?.trim())) {
    throw new Error('Importance override requires a reason')
  }
  if ([event.scheduledAt, event.occurredAt, event.announcedAt, event.availableAt].some((s) => s !== undefined && !validTime(s))) {
    throw new Error('Event timestamps must use exact UTC precision')
  }
  if ((event.occurredAt && (event.status !== 'occurred' || event.date !== event.occurredAt.slice(0, 10)))
    || (event.status !== 'occurred' && event.scheduledAt && event.date !== event.scheduledAt.slice(0, 10))) {
    throw new Error('Event date conflicts with its state and timestamp')
  }
  if (event.curator !== undefined && !slug.test(event.curator)) throw new Error('Invalid curator identity')
  if (!Array.isArray(event.evidence) || !event.evidence.length) throw new Error('Event requires evidence')
  for (const e of event.evidence) {
    if (!Object.hasOwn(sources, e.source)) throw new Error('Unregistered source')
    const source = sources[e.source]
    const url = new URL(e.url)
    if (url.protocol !== 'https:' || url.username || url.password || !source.hosts.some((host) => host === url.hostname)
      || (url.hostname === 'github.com' && !url.pathname.startsWith('/bitcoin/bips/'))
      || !source.modes.some((type) => type === event.type) || !e.upstreamId?.trim()) throw new Error('Evidence outside audited source scope')
    if (e.kind !== undefined && !evidenceKinds.includes(e.kind)) throw new Error('Unsupported evidence kind')
    if (e.clock && (!validTime(e.clock.at) || !clockMeanings.includes(e.clock.meaning)
      || !['minute', 'second'].includes(e.clock.precision)
      || (e.clock.precision === 'minute' && e.clock.at.slice(17, 19) !== '00'))) throw new Error('Invalid evidence clock')
  }
  if (event.previousValue !== undefined && (!Number.isFinite(event.previousValue) || !event.values?.length)) {
    throw new Error('Previous value requires the comparable release value')
  }
  if (event.values !== undefined && (!Array.isArray(event.values)
    || new Set(event.values.map((v) => v.key)).size !== event.values.length
    || event.values.some((v) => !slug.test(v.key) || !v.unit?.trim() || !Number.isFinite(v.value)
      || !['as-released', 'revised', 'reported'].includes(v.vintage)))) throw new Error('Invalid structured values')
}

function rank(status: Status): number {
  return statuses.indexOf(status) === -1 ? 0 : ({ scheduled: 0, unconfirmed: 1, postponed: 2, occurred: 3, cancelled: 3 })[status]
}

function stable(value: object): string {
  return JSON.stringify(Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))))
}

export function mergeEvents(previous: readonly Event[], incoming: readonly InputEvent[], checkedAt: string) {
  const rows = new Map(previous.map((event) => [event.id, event]))
  let merged = 0
  for (const input of incoming) {
    validateEvent(input)
    if (input.status === 'occurred' && input.date > checkedAt.slice(0, 10)) throw new Error('Future occurred event')
    const id = `${input.type}:${input.identity}`
    const old = rows.get(id)
    const proof = new Map((old?.evidence ?? []).map((e) => [e.url, e]))
    for (const e of input.evidence) proof.set(e.url, { ...proof.get(e.url), ...e })
    const planChanged = old && (old.date !== input.date || old.scheduledAt !== input.scheduledAt)
    const useOld = old && (rank(old.status) > rank(input.status)
      && !(input.status === 'scheduled' && old.status === 'postponed' && planChanged)
      || (old.curator && !input.curator && old.status === 'occurred' && input.status === 'occurred'))
    const chosen = useOld ? old : input
    const important = input.importance ?? old?.importance
    const reason = input.importanceReason ?? old?.importanceReason
    const primary = chosen.evidence[0]?.url
    const evidence = [...proof.values()].sort((a, b) => a.url === primary ? -1 : b.url === primary ? 1 : a.url.localeCompare(b.url))
    const firstScheduledAt = old?.firstScheduledAt ?? old?.scheduledAt ?? input.scheduledAt
    const firstScheduledDate = old?.firstScheduledDate
      ?? (old?.status === 'scheduled' ? old.date : undefined)
      ?? (input.status === 'scheduled' ? input.date : undefined)
    const event: Event = {
      ...chosen, id, firstSeenAt: old?.firstSeenAt ?? checkedAt,
      revision: old?.revision ?? 1,
      isBackfilled: old?.isBackfilled ?? (input.status === 'occurred' && input.date < checkedAt.slice(0, 10)),
      evidence,
      ...(old?.scheduledAt && chosen.scheduledAt === undefined ? { scheduledAt: old.scheduledAt } : {}),
      ...(old?.date === chosen.date && old.announcedAt && chosen.announcedAt === undefined ? { announcedAt: old.announcedAt } : {}),
      ...(old?.date === chosen.date && old.availableAt && chosen.availableAt === undefined ? { availableAt: old.availableAt } : {}),
      ...(firstScheduledAt ? { firstScheduledAt } : {}),
      ...(firstScheduledDate ? { firstScheduledDate } : {}),
      ...(important && reason ? { importance: important, importanceReason: reason } : {}),
      ...(chosen.values === undefined && old?.values ? { values: old.values } : {}),
      ...(chosen.previousValue === undefined && old?.previousValue !== undefined ? { previousValue: old.previousValue } : {}),
    }
    if (old && input.status === 'scheduled' && planChanged && !useOld) {
      event.status = 'postponed'
    }
    if (old) {
      merged += 1
      if (stable(old) !== stable(event)) event.revision += 1
    }
    rows.set(id, event)
  }
  return { events: [...rows.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0), merged }
}

/** Resolve an Eastern wall time using IANA rules, including both offsets around DST. */
export function easternTime(day: string, hour: number, minute: number): string {
  const wall = `${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`
  const format = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/New_York', dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23',
  })
  for (const offset of [4, 5]) {
    const instant = new Date(Date.parse(`${wall}Z`) + offset * 3_600_000)
    if (format.format(instant).replace(' ', 'T') === wall) return instant.toISOString()
  }
  throw new Error(`Ambiguous or non-existent Eastern release time ${wall}`)
}
