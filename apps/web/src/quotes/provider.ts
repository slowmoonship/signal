import type { QuoteProvider } from './store.js'

const ENDPOINT = 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics'
const DAY_MS = 86_400_000

export const QUOTE_LICENSE = 'CC BY-NC 4.0'
export const QUOTE_LICENSE_URL = 'https://creativecommons.org/licenses/by-nc/4.0/'
export const QUOTE_METHOD_URL = 'https://github.com/coinmetrics/product-docs/blob/master/docs/market-data/reference-rates-overview/reference_rate.md'

function rateUrl(endTime?: number): URL {
  const url = new URL(ENDPOINT)
  url.search = new URLSearchParams({
    assets: 'btc',
    metrics: 'ReferenceRateUSD',
    frequency: '1m',
    paging_from: 'end',
    page_size: '1',
  }).toString()
  if (endTime !== undefined) url.searchParams.set('end_time', new Date(endTime).toISOString())
  return url
}

function point(payload: unknown) {
  if (!payload || typeof payload !== 'object' || !('data' in payload) || !Array.isArray(payload.data)) return null
  const row: unknown = payload.data[0]
  if (!row || typeof row !== 'object' || !('asset' in row) || row.asset !== 'btc'
    || !('time' in row) || typeof row.time !== 'string'
    || !('ReferenceRateUSD' in row) || typeof row.ReferenceRateUSD !== 'string') return null

  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00(?:\.0+)?Z$/.test(row.time)
    || !/^\d+(?:\.\d+)?$/.test(row.ReferenceRateUSD)) return null
  const sourceTime = Date.parse(`${row.time.slice(0, 19)}Z`)
  const price = Number(row.ReferenceRateUSD)
  if (!Number.isFinite(sourceTime) || !Number.isFinite(price) || price <= 0) return null
  return { price, sourceTime }
}

export const coinMetricsQuote: QuoteProvider = {
  source: 'Coin Metrics',
  async load(readJson) {
    const latest = point(await readJson(rateUrl()))
    if (!latest) return null

    const comparisonTime = latest.sourceTime - DAY_MS
    // Community history can be unavailable even while the latest quote is valid.
    const comparison = point(await readJson(rateUrl(comparisonTime)).catch(() => null))
    const change = comparison?.sourceTime === comparisonTime
      ? (latest.price / comparison.price - 1) * 100
      : null
    return { ...latest, change24h: change !== null && Number.isFinite(change) ? change : null }
  },
}
