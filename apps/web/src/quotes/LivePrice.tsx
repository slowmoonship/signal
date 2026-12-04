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

type Fallback = Readonly<{ value: string; day: string | null }>

export function LivePrice(props:
  | { readonly mode: 'compact'; readonly fallback: Fallback }
  | { readonly mode?: 'detail'; readonly cost?: PricePoint | null; readonly holdings?: PricePoint | null }
) {
  const state = useQuote()
  const display = quoteDisplay(state)
  const issue = state.issue ? ISSUE_TEXT[state.issue] : null

  if (props.mode === 'compact') {
    const cached = state.kind === 'cached'
    return (
      <div data-live-price={state.kind} className="font-mono tabular-nums">
        <p className="whitespace-nowrap leading-5">
          {cached || !display ? <span className="mr-1 text-[10px] text-ink-muted">{cached ? '缓存' : '日均'}</span> : null}
          {display?.price ?? props.fallback.value}
          <span className="sr-only"> {display?.label ?? '日均参考价'} {issue}</span>
        </p>
        <p className={`min-h-4 text-[9px] leading-4 text-ink-muted sm:text-[10px] ${cached ? '' : 'whitespace-nowrap'}`}>
          {display ? (
            <>
              <span className="whitespace-nowrap">24h {display.change}</span>
              {' · '}
              <time className={cached ? undefined : 'whitespace-nowrap'} dateTime={display.timeIso}>
                <span aria-hidden="true">{display.shortTime}</span>
                <span className="sr-only">{display.time}</span>
              </time>
            </>
          ) : props.fallback.day ? <time dateTime={props.fallback.day}>{props.fallback.day} UTC</time> : null}
        </p>
      </div>
    )
  }

  const { cost, holdings } = props
  if (!display && !issue) return null

  return (
    <div data-live-price={state.kind} className="mt-5 break-words font-mono tabular-nums">
      {display ? (
        <>
          <p className="text-xs text-ink-muted">{display.label}</p>
          <p className="text-2xl text-ink sm:text-3xl">
            {display.price}{' '}
            <span className="ml-3 text-sm">24小时涨跌 {display.change}</span>
          </p>
          <div className="text-xs text-ink-muted">
            <p>报价 <time dateTime={display.timeIso}>{display.time}</time></p>
            <p>获取 {display.fetchedAt}</p>
            <p>
              <a className="underline" href={QUOTE_METHOD_URL}>{display.source}</a>
              {' · '}
              <a className="underline" href={QUOTE_LICENSE_URL}>{QUOTE_LICENSE}</a>
              {' · 24h 由 Signal 按前一日同分钟报价计算'}
            </p>
          </div>
        </>
      ) : null}
      {issue ? <p className="text-xs text-ink-muted">{issue}</p> : null}
      {state.kind === 'live' && state.quote ? (
        <div className="mt-3 space-y-1 text-xs text-ink-muted">
          {cost && cost.value > 0 ? (
            <p>实时估算 · 链上成本偏离 {percentage((state.quote.price / cost.value - 1) * 100)}（成本数据 {formatUtcDay(cost.ts)} UTC）</p>
          ) : null}
          {holdings && holdings.value >= 0 ? (
            <p>盘中估算 · Strategy 持仓市值 {usd(state.quote.price * holdings.value)}（{holdings.filedOn ? `披露 ${holdings.filedOn}` : `持仓数据 ${formatUtcDay(holdings.ts)} UTC`}）</p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
