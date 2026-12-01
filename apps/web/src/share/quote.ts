import { quoteDisplay } from '@/quotes/format.js'
import { QUOTE_LICENSE, QUOTE_LICENSE_URL } from '@/quotes/provider.js'
import type { QuoteState } from '@/quotes/store.js'

import type { ShareCard } from './types.js'

export function usesQuote(card: ShareCard): boolean {
  return card.kind === 'home' || card.dailyPriceDay !== undefined
}

export function freezeShareQuote(card: ShareCard, state: QuoteState): ShareCard {
  if (!usesQuote(card)) return card
  const quote = quoteDisplay(state)
  if (!quote) return card
  const shareText = card.kind === 'metric'
    ? `${card.title} · ${quote.label} ${quote.price} · ${quote.source} · ${quote.time} · ${QUOTE_LICENSE} ${QUOTE_LICENSE_URL}`
    : card.shareText
  return { ...card, quote, shareText }
}
