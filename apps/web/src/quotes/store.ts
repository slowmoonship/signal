export type Quote = Readonly<{
  price: number
  change24h: number | null
  sourceTime: number
}>

export type QuoteProvider = Readonly<{
  source: string
  load: (readJson: (url: URL) => Promise<unknown>) => Promise<Quote | null>
}>

type ReceivedQuote = Quote & Readonly<{ source: string; fetchedAt: number }>
type Issue = 'unavailable' | 'rate-limit' | 'timeout' | 'invalid' | 'stale'
export type QuoteState = Readonly<{
  kind: 'live' | 'cached' | 'daily'
  quote: ReceivedQuote | null
  issue: Issue | null
}>

const POLL_MS = 30_000
const TIMEOUT_MS = 4_000
const LIVE_MS = 90_000
const CACHE_MS = 10 * 60_000
const MAX_BACKOFF_MS = 5 * 60_000

export const DAILY_QUOTE: QuoteState = { kind: 'daily', quote: null, issue: null }

class QuoteHttpError extends Error {
  constructor(readonly status: number, readonly retryAfter: string | null) {
    super(`Quote request failed with HTTP ${status}`)
  }
}

function retryAfterMs(value: string | null, now: number): number {
  if (!value) return 0
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now
  return Number.isFinite(delay) ? Math.max(0, delay) : 0
}

function valid(quote: Quote | null, now: number): quote is Quote {
  return quote !== null && Number.isFinite(quote.price) && quote.price > 0
    && (quote.change24h === null || (Number.isFinite(quote.change24h) && quote.change24h >= -100))
    && Number.isSafeInteger(quote.sourceTime) && quote.sourceTime > 0 && quote.sourceTime <= now + 5_000
}

type PageVisibility = {
  readonly hidden: boolean
  addEventListener: (type: 'visibilitychange', listener: () => void) => void
  removeEventListener: (type: 'visibilitychange', listener: () => void) => void
}

export function createQuoteStore(provider: QuoteProvider, visibility?: PageVisibility) {
  const subscribers = new Set<() => void>()
  let snapshot = DAILY_QUOTE
  let quote: ReceivedQuote | null = null
  let issue: Issue | null = null
  let pending: Promise<QuoteState> | null = null
  let failures = 0
  let retryAt = 0
  let pollAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function publish() {
    const age = quote ? Date.now() - quote.sourceTime : Infinity
    if (quote && age >= CACHE_MS) {
      issue ??= 'stale'
      quote = null
    }
    const kind = quote ? (issue || age >= LIVE_MS || visibility?.hidden ? 'cached' : 'live') : 'daily'
    const shownIssue = issue ?? (age >= LIVE_MS && quote ? 'stale' : null)
    if (snapshot.kind === kind && snapshot.quote === quote && snapshot.issue === shownIssue) return
    snapshot = { kind, quote, issue: shownIssue }
    subscribers.forEach((notify) => notify())
  }

  function schedule() {
    clearTimeout(timer)
    if (!subscribers.size) return
    const nextPoll = visibility?.hidden || pending ? Infinity : Math.max(pollAt, retryAt)
    const expiry = quote ? quote.sourceTime + (snapshot.kind === 'live' ? LIVE_MS : CACHE_MS) : Infinity
    const next = Math.min(nextPoll, expiry)
    if (Number.isFinite(next)) {
      timer = setTimeout(() => {
        publish()
        if (!visibility?.hidden && !pending && Date.now() >= Math.max(pollAt, retryAt)) void refresh()
        else schedule()
      }, Math.min(2_147_483_647, Math.max(0, next - Date.now())))
    }
  }

  function fail(reason: Issue, minimumDelay = 0) {
    issue = reason
    failures += 1
    retryAt = Date.now() + Math.max(minimumDelay, Math.min(MAX_BACKOFF_MS, POLL_MS * 2 ** failures))
  }

  async function request() {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const received = await provider.load(async (url) => {
        const options = {
          signal: controller.signal,
          credentials: 'omit',
          cache: 'no-store',
        } as const
        const response = await fetch(url, options)
        if (!response.ok) throw new QuoteHttpError(response.status, response.headers.get('Retry-After'))
        return response.json().catch((error: unknown) => {
          if (controller.signal.aborted) throw error
          return null
        })
      })
      const fetchedAt = Date.now()
      if (!valid(received, fetchedAt) || (quote && received.sourceTime < quote.sourceTime)) {
        fail('invalid')
        return
      }
      if (fetchedAt - received.sourceTime >= LIVE_MS) {
        fail('stale')
        if (!quote && fetchedAt - received.sourceTime < CACHE_MS) quote = { ...received, source: provider.source, fetchedAt }
        return
      }
      quote = { ...received, source: provider.source, fetchedAt }
      issue = null
      failures = 0
      retryAt = 0
    } catch (error) {
      if (error instanceof QuoteHttpError && error.status === 429) {
        fail('rate-limit', retryAfterMs(error.retryAfter, Date.now()))
      } else {
        fail(controller.signal.aborted ? 'timeout' : 'unavailable')
      }
    } finally {
      clearTimeout(timeout)
    }
  }

  function refresh(): Promise<QuoteState> {
    publish()
    if (pending) return pending
    if (visibility?.hidden || Date.now() < retryAt) return Promise.resolve(snapshot)

    pollAt = Date.now() + POLL_MS
    pending = request().then(() => {
      pending = null
      publish()
      schedule()
      return snapshot
    })
    schedule()
    return pending
  }

  function visibilityChanged() {
    publish()
    if (!visibility?.hidden) void refresh()
    schedule()
  }

  return {
    getSnapshot: () => snapshot,
    refresh,
    subscribe(this: void, notify: () => void) {
      subscribers.add(notify)
      if (subscribers.size === 1) {
        visibility?.addEventListener('visibilitychange', visibilityChanged)
        void refresh()
      }
      return () => {
        subscribers.delete(notify)
        if (subscribers.size === 0) {
          visibility?.removeEventListener('visibilitychange', visibilityChanged)
          clearTimeout(timer)
        }
      }
    },
  }
}
