'use client'

import { useSyncExternalStore } from 'react'

import { coinMetricsQuote } from './provider.js'
import { createQuoteStore, DAILY_QUOTE } from './store.js'

export const quotes = createQuoteStore(coinMetricsQuote, typeof document === 'undefined' ? undefined : document)

export function useQuote() {
  return useSyncExternalStore(quotes.subscribe, quotes.getSnapshot, () => DAILY_QUOTE)
}
