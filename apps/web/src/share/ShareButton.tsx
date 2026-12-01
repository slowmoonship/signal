'use client'

import { useRef, useState } from 'react'

import { quotes } from '@/quotes/client.js'

import { freezeShareQuote, usesQuote } from './quote.js'
import { SharePreview } from './SharePreview.js'
import type { ShareCard } from './types.js'

export function ShareButton({ card, label }: { readonly card: ShareCard; readonly label: string }) {
  const [snapshot, setSnapshot] = useState<ShareCard | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [opened, setOpened] = useState(false)
  const locked = useRef(false)
  const [unsupported, setUnsupported] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)

  const generating = snapshot !== null && !opened

  function dismiss() {
    setOpened(false)
    setSnapshot(null)
  }

  async function openWithQuote() {
    locked.current = true
    setPreparing(true)
    try {
      setSnapshot(freezeShareQuote(card, await quotes.refresh()))
    } finally {
      locked.current = false
      setPreparing(false)
    }
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        data-share-kind={card.kind}
        className="shrink-0 border border-rule bg-surface px-3 py-1 text-sm text-ink hover:underline"
        aria-haspopup="dialog"
        aria-expanded={opened}
        aria-disabled={preparing}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && generating) dismiss()
        }}
        onClick={(event) => {
          if (event.detail > 1) return
          if (generating) {
            dismiss()
            return
          }
          if (locked.current || opened) return
          if (typeof HTMLDialogElement === 'undefined' || typeof HTMLDialogElement.prototype.showModal !== 'function') {
            setUnsupported(true)
            return
          }
          if (!usesQuote(card)) {
            setSnapshot(card)
            return
          }
          void openWithQuote()
        }}
      >
        {preparing ? '正在获取行情…' : generating ? '取消生成海报' : label}
      </button>
      {unsupported ? <span role="status" className="text-xs text-ink-muted">请用支持海报预览的新版浏览器打开。</span> : null}
      {snapshot ? <SharePreview card={snapshot} trigger={trigger} onDismiss={dismiss} onOpened={setOpened} /> : null}
    </>
  )
}
