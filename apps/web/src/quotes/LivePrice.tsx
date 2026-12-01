'use client'

import { formatUtcDay } from '@/lib/format-time'

import { useQuote } from './client.js'
import { percentage, quoteDisplay, usd } from './format.js'
import { QUOTE_LICENSE, QUOTE_LICENSE_URL, QUOTE_METHOD_URL } from './provider.js'
import type { QuoteState } from './store.js'

export type PricePoint = Readonly<{ value: number; ts: number; filedOn: string | undefined }>

const ISSUE_TEXT = {
  unavailable: '行情接口暂不可用',
  'rate-limit': '行情接口限流',
  timeout: '行情请求超时',
  invalid: '行情数据异常',
  stale: '报价已过实时有效期',
} satisfies Record<NonNullable<QuoteState['issue']>, string>

export function LivePrice({
  fallback,
  cost,
  holdings,
}: {
  readonly fallback?: { value: string; day: string | null }
  readonly cost?: PricePoint | null
  readonly holdings?: PricePoint | null
}) {
  const state = useQuote()
  const display = quoteDisplay(state)
  const issue = state.issue ? ISSUE_TEXT[state.issue] : null
  const detail = fallback === undefined
  if (!display && detail && !issue) return null

  return (
    <div data-live-price={state.kind} className={detail ? 'mt-5 break-words font-mono tabular-nums' : 'wrap-anywhere'}>
      {display ? (
        <>
          <p className="text-xs text-ink-muted">{display.label}</p>
          <p className={detail ? 'text-2xl text-ink sm:text-3xl' : 'text-ink'}>
            {display.price}{' '}
            <span className={detail ? 'ml-3 text-sm' : 'block text-xs'}>24小时涨跌 {display.change}</span>
          </p>
          <div className="text-xs text-ink-muted">
            <p>报价 <time dateTime={display.timeIso}>{display.time}</time></p>
            {detail ? (
              <>
                <p>获取 {display.fetchedAt}</p>
                <p>
                  <a className="underline" href={QUOTE_METHOD_URL}>{display.source}</a>
                  {' · '}
                  <a className="underline" href={QUOTE_LICENSE_URL}>{QUOTE_LICENSE}</a>
                </p>
              </>
            ) : <p>{display.source} · <a className="underline" href={QUOTE_LICENSE_URL}>{QUOTE_LICENSE}</a></p>}
          </div>
        </>
      ) : fallback ? (
        <>
          <p className="text-xs text-ink-muted">日均参考价</p>
          <p>{fallback.value}</p>
          {fallback.day ? <p className="text-xs text-ink-muted">{fallback.day} UTC</p> : null}
        </>
      ) : null}
      {issue ? <p className="text-xs text-ink-muted">{issue}</p> : null}
      {detail && state.kind === 'live' && state.quote ? (
        <div className="mt-3 space-y-1 text-xs text-ink-muted">
          {cost && cost.value > 0 ? (
            <p>盘中估算 · 链上成本偏离 {percentage((state.quote.price / cost.value - 1) * 100)}（成本数据 {formatUtcDay(cost.ts)} UTC）</p>
          ) : null}
          {holdings && holdings.value >= 0 ? (
            <p>盘中估算 · Strategy 持仓市值 {usd(state.quote.price * holdings.value)}（{holdings.filedOn ? `披露 ${holdings.filedOn}` : `持仓数据 ${formatUtcDay(holdings.ts)} UTC`}）</p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
