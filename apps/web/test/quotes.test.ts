import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { coinMetricsQuote } from '../src/quotes/provider.js'
import { createQuoteStore } from '../src/quotes/store.js'

const NOW = Date.parse('2026-12-01T10:00:00Z')
const DAY = 86_400_000

function payload(price: string, time: number) {
  return { data: [{ asset: 'btc', ReferenceRateUSD: price, time: new Date(time).toISOString() }] }
}

function visibility() {
  const target = new EventTarget()
  return {
    hidden: false,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    change(hidden: boolean) {
      this.hidden = hidden
      target.dispatchEvent(new Event('visibilitychange'))
    },
  }
}

function successfulFetch() {
  return vi.fn(async (url: URL) => {
    const end = url.searchParams.get('end_time')
    const minute = Math.floor(Date.now() / 60_000) * 60_000
    return Response.json(end ? payload('50000', Date.parse(end)) : payload('62500', minute))
  })
}

describe('Coin Metrics 分钟参考价', () => {
  it('只比较相隔正好 24 小时的 UTC 分钟点', async () => {
    const read = vi.fn(async (url: URL) => {
      const end = url.searchParams.get('end_time')
      expect(url.searchParams.get('frequency')).toBe('1m')
      if (!end) return payload('62500', NOW)
      expect(Date.parse(end)).toBe(NOW - DAY)
      return payload('50000', NOW - DAY)
    })
    expect(await coinMetricsQuote.load(read)).toEqual({ price: 62500, change24h: 25, sourceTime: NOW })
    read.mockResolvedValueOnce(payload('62500', NOW)).mockResolvedValueOnce(payload('50000', NOW - DAY - 60_000))
    expect((await coinMetricsQuote.load(read))?.change24h).toBeNull()
  })

  it.each(['0', '-1', 'Infinity', '1e7', ' '])('拒绝无效价格 %j', async (price) => {
    expect(await coinMetricsQuote.load(async () => payload(price, NOW))).toBeNull()
  })
})

describe('浏览器行情状态（模拟网络与时钟）', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('打开即获取，多订阅者与分享刷新共用进行中的请求，前台每 30 秒轮询', async () => {
    const fetch = successfulFetch()
    vi.stubGlobal('fetch', fetch)
    const store = createQuoteStore(coinMetricsQuote, visibility())
    const first = vi.fn()
    const second = vi.fn()
    const stopFirst = store.subscribe(first)
    const stopSecond = store.subscribe(second)
    const pending = store.refresh()

    expect(store.refresh()).toBe(pending)
    expect(await pending).toMatchObject({ kind: 'live', quote: { price: 62500, change24h: 25, sourceTime: NOW, fetchedAt: NOW } })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(29_999)
    expect(fetch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledTimes(4)
    stopFirst()
    stopSecond()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it.each([
    ['缺少同分钟点', () => Promise.resolve(Response.json({ data: [] }))],
    ['查询失败', () => Promise.reject(new Error('Network blocked'))],
    ['HTTP 查询失败', () => Promise.resolve(new Response(null, { status: 403 }))],
    ['时间不对齐', () => Promise.resolve(Response.json(payload('50000', NOW - DAY - 60_000)))],
    ['基准价格无效', () => Promise.resolve(Response.json(payload('0', NOW - DAY)))],
  ] as const)('基准%s时仍展示最新价格', async (_name, comparison) => {
    vi.stubGlobal('fetch', successfulFetch().mockResolvedValueOnce(Response.json(payload('62500', NOW))).mockImplementationOnce(comparison))
    const store = createQuoteStore(coinMetricsQuote)
    expect(await store.refresh()).toMatchObject({
      kind: 'live', quote: { price: 62500, change24h: null, sourceTime: NOW },
    })
  })

  it('基准超时仍展示报价，分享刷新在总时限内返回', async () => {
    const fetch = successfulFetch()
    vi.stubGlobal('fetch', (url: URL, options: { signal: AbortSignal }) => {
      if (!url.searchParams.has('end_time')) return fetch(url)
      return new Promise<Response>((_resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true })
      })
    })
    const pending = createQuoteStore(coinMetricsQuote).refresh()
    await vi.advanceTimersByTimeAsync(4_000)
    expect(await pending).toMatchObject({ kind: 'live', quote: { price: 62500, change24h: null } })
  })

  it('连续 HTTP 200 返回同一时间戳也会从实时报价退为缓存并过期', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: URL) => Response.json(
      url.searchParams.has('end_time') ? payload('50000', NOW - DAY) : payload('62500', NOW),
    )))
    const page = visibility()
    const store = createQuoteStore(coinMetricsQuote, page)
    const stop = store.subscribe(() => {})
    expect((await store.refresh()).kind).toBe('live')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(store.getSnapshot()).toMatchObject({ kind: 'live', quote: { sourceTime: NOW, fetchedAt: NOW + 60_000 } })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(store.getSnapshot()).toMatchObject({ kind: 'cached', issue: 'stale' })
    page.change(true)
    await vi.advanceTimersByTimeAsync(510_000)
    page.change(false)
    expect(await store.refresh()).toMatchObject({ kind: 'daily', quote: null })
    stop()
  })

  it('后台暂停，过期缓存自动回退，回前台立即恢复', async () => {
    const fetch = successfulFetch()
    vi.stubGlobal('fetch', fetch)
    const page = visibility()
    const store = createQuoteStore(coinMetricsQuote, page)
    const stop = store.subscribe(() => {})
    await store.refresh()
    page.change(true)
    expect(store.getSnapshot().kind).toBe('cached')
    await vi.advanceTimersByTimeAsync(600_000)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(store.getSnapshot()).toMatchObject({ kind: 'daily', quote: null })
    page.change(false)
    expect((await store.refresh()).kind).toBe('live')
    expect(fetch).toHaveBeenCalledTimes(4)
    stop()
  })

  it('超时中止请求，返回最近有效的缓存；无近期缓存时显示日频', async () => {
    const fetch = successfulFetch()
    vi.stubGlobal('fetch', fetch)
    const store = createQuoteStore(coinMetricsQuote)
    await store.refresh()
    const delayed = vi.fn((_url: URL, options: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true })
    }))
    vi.stubGlobal('fetch', delayed)
    const pending = store.refresh()
    await vi.advanceTimersByTimeAsync(4_000)
    expect(await pending).toMatchObject({ kind: 'cached', issue: 'timeout', quote: { price: 62500, fetchedAt: NOW } })
    await vi.advanceTimersByTimeAsync(596_000)
    const next = store.refresh()
    await vi.advanceTimersByTimeAsync(4_000)
    expect(await next).toMatchObject({ kind: 'daily', issue: 'timeout', quote: null })
  })

  it('遵守 429 Retry-After，分享点击也不跳过退避', async () => {
    const fetch = successfulFetch().mockResolvedValueOnce(new Response(null, {
      status: 429, headers: { 'Retry-After': '120' },
    }))
    vi.stubGlobal('fetch', fetch)
    const store = createQuoteStore(coinMetricsQuote)
    const stop = store.subscribe(() => {})
    expect(await store.refresh()).toMatchObject({ kind: 'daily', issue: 'rate-limit' })
    await vi.advanceTimersByTimeAsync(119_999)
    await store.refresh()
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(store.getSnapshot().kind).toBe('live')
    expect(fetch).toHaveBeenCalledTimes(3)
    stop()
  })

  it('拒绝无效价格和倒退时间，不覆盖有效缓存', async () => {
    const fetch = successfulFetch()
    vi.stubGlobal('fetch', fetch)
    const store = createQuoteStore(coinMetricsQuote)
    await store.refresh()
    fetch.mockResolvedValueOnce(Response.json(payload('0', NOW)))
    expect(await store.refresh()).toMatchObject({ kind: 'cached', issue: 'invalid', quote: { price: 62500 } })
    await vi.advanceTimersByTimeAsync(60_000)
    fetch.mockResolvedValueOnce(Response.json(payload('99999', NOW - 60_000)))
    fetch.mockResolvedValueOnce(Response.json(payload('50000', NOW - DAY - 60_000)))
    expect(await store.refresh()).toMatchObject({ kind: 'cached', issue: 'invalid', quote: { price: 62500 } })
  })

  it('陈旧时间戳和接口故障只显示缓存或日频', async () => {
    const fetch = successfulFetch()
      .mockResolvedValueOnce(Response.json(payload('62500', NOW - 120_000)))
      .mockResolvedValueOnce(Response.json(payload('50000', NOW - DAY - 120_000)))
    vi.stubGlobal('fetch', fetch)
    const store = createQuoteStore(coinMetricsQuote)
    expect(await store.refresh()).toMatchObject({ kind: 'cached', issue: 'stale' })
    await vi.advanceTimersByTimeAsync(600_000)
    fetch.mockRejectedValueOnce(new TypeError('Network blocked'))
    expect(await store.refresh()).toMatchObject({ kind: 'daily', issue: 'unavailable', quote: null })
  })
})
