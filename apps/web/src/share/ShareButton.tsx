'use client'

import { useRef, useState } from 'react'

import { SharePreview } from './SharePreview.js'
import type { ShareCard } from './types.js'

export function ShareButton({ card, label }: { readonly card: ShareCard; readonly label: string }) {
  const [open, setOpen] = useState(false)
  const [unsupported, setUnsupported] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)

  return (
    <>
      <button
        ref={trigger}
        type="button"
        data-share-kind={card.kind}
        className="shrink-0 border border-rule bg-surface px-3 py-1 text-sm text-ink hover:underline"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (typeof HTMLDialogElement === 'undefined' || typeof HTMLDialogElement.prototype.showModal !== 'function') {
            setUnsupported(true)
            return
          }
          setOpen(true)
        }}
      >
        {label}
      </button>
      {unsupported ? <span role="status" className="text-xs text-ink-muted">请用支持海报预览的新版浏览器打开。</span> : null}
      {open ? <SharePreview card={card} trigger={trigger} onDismiss={() => setOpen(false)} /> : null}
    </>
  )
}
