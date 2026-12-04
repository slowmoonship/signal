import { formatSignedPercent, formatValue, MISSING, SITE_LOCALE } from '@slowmoonship/metrics'

import type { QuoteState } from './store.js'

function quoteTime(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19).replace('T', ' ')} UTC`
}

export function quoteDisplay(state: QuoteState) {
  const { quote, kind } = state
  if (!quote) return null
  const timeIso = new Date(quote.sourceTime).toISOString()
  return {
    shortTime: kind === 'cached' ? timeIso.slice(0, 16).replace('T', ' ') + ' UTC' : timeIso.slice(11, 16) + ' UTC',
    label: kind === 'live' ? 'BTC/USD 实时报价（分钟参考价）' : 'BTC/USD 缓存报价（非实时）',
    price: usd(quote.price),
    change: quote.change24h === null ? MISSING : percentage(quote.change24h),
    time: quoteTime(quote.sourceTime),
    timeIso,
    fetchedAt: quoteTime(quote.fetchedAt),
    source: quote.source,
  }
}

export function usd(value: number) {
  return formatValue(value, { kind: 'usd' }, 'en') ?? MISSING
}

export function percentage(percentPoints: number) {
  return formatSignedPercent(percentPoints, SITE_LOCALE) ?? MISSING
}
