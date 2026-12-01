'use client'

import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react'

import { getDictionary } from '@/i18n/dictionaries.js'

import { deliverShareFile, platformShareLinks } from './deliver.js'
import { generatePoster } from './generate-poster.js'
import { ShareIcon } from './ShareIcon.js'
import { SHARE_HEIGHT, SHARE_WIDTH, type ShareCard } from './types.js'

import styles from './SharePreview.module.css'

type PreparedPoster = { file: File; backgroundId: string | null; url: string }

const platforms = [
  { key: 'x', name: 'X' },
  { key: 'telegram', name: 'Telegram' },
  { key: 'whatsapp', name: 'WhatsApp' },
] as const

export function SharePreview({
  card,
  trigger,
  onDismiss,
  onOpened,
}: {
  readonly card: ShareCard
  readonly trigger: RefObject<HTMLButtonElement | null>
  readonly onDismiss: () => void
  readonly onOpened: (open: boolean) => void
}) {
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const request = useRef<AbortController | null>(null)
  const previewUrl = useRef<string | null>(null)
  const sharing = useRef(false)
  // The card is a read-only snapshot from the page. Keep it and its timestamp for this opening.
  const [snapshot] = useState(() => ({ card, generatedAt: new Date().toISOString(), url: pageShareUrl() }))
  const [poster, setPoster] = useState<PreparedPoster | null>(null)
  const [busy, setBusy] = useState(true)
  const [firstGenerationFinished, setFirstGenerationFinished] = useState(false)
  const [generationFailed, setGenerationFailed] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const [message, setMessage] = useState('')
  const [showLink, setShowLink] = useState(false)

  const generate = useCallback(async (current?: string | null) => {
    if (request.current) return
    const abort = new AbortController()
    request.current = abort
    setBusy(true)
    setGenerationFailed(false)
    setMessage('')
    setShowLink(false)
    try {
      const next = await generatePoster(snapshot.card, snapshot.generatedAt, abort.signal, current)
      if (!next || abort.signal.aborted) return
      const url = URL.createObjectURL(next.file)
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
      previewUrl.current = url
      setPoster({ ...next, url })
    } catch {
      if (!abort.signal.aborted) setGenerationFailed(true)
    } finally {
      if (!abort.signal.aborted) {
        request.current = null
        setBusy(false)
        setFirstGenerationFinished(true)
      }
    }
  }, [snapshot])

  useEffect(() => {
    void generate()
    return () => {
      request.current?.abort()
      request.current = null
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
      previewUrl.current = null
    }
  }, [generate])

  useEffect(() => {
    const element = dialog.current
    if (!firstGenerationFinished || !element) return
    const opener = trigger.current
    const { scrollX, scrollY } = window
    const body = document.body
    const previousTop = body.style.getPropertyValue('--share-scroll-top')
    element.showModal()
    onOpened(true)
    body.style.setProperty('--share-scroll-top', `-${scrollY}px`)
    document.documentElement.classList.add('share-preview-open')
    closeButton.current?.focus({ preventScroll: true })
    return () => {
      element.close()
      document.documentElement.classList.remove('share-preview-open')
      if (previousTop) body.style.setProperty('--share-scroll-top', previousTop)
      else body.style.removeProperty('--share-scroll-top')
      if (opener?.isConnected) {
        window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' })
        opener.focus({ preventScroll: true })
      }
    }
  }, [firstGenerationFinished, onOpened, trigger])

  const ready = !busy && poster !== null
  const links = platformShareLinks(snapshot.url, snapshot.card.shareText)

  async function shareFile(wechat = false) {
    if (!ready || sharing.current) return
    setMessage('')
    sharing.current = true
    const result = await deliverShareFile(poster.file, navigator)
    sharing.current = false
    if (previewUrl.current === poster.url && (result === 'unsupported' || result === 'failed')) {
      const reason = result === 'unsupported' ? '当前浏览器无法通过系统分享传送图片。' : '系统分享未完成。'
      setMessage(reason + (wechat ? '请复制或保存图片，再到微信发送。' : '请复制或保存图片。'))
    }
  }

  async function copyImage() {
    if (!ready) return
    try {
      if (
        typeof navigator.clipboard?.write !== 'function' ||
        typeof ClipboardItem === 'undefined' ||
        (typeof ClipboardItem.supports === 'function' && !ClipboardItem.supports('image/png'))
      ) throw new Error('PNG clipboard unavailable')
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': poster.file })])
      if (previewUrl.current === poster.url) setMessage('已复制海报图片。')
    } catch {
      if (previewUrl.current === poster.url) setMessage('无法复制 PNG。请选择「保存图片」，也可长按海报尝试保存。')
    }
  }

  async function copyLink() {
    if (!ready) return
    try {
      await navigator.clipboard.writeText(snapshot.url)
      setShowLink(false)
      setMessage('已复制页面链接。')
    } catch {
      setShowLink(true)
      setMessage('无法自动复制，请选择下方链接手动复制。')
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      className={styles.dialog}
      data-share-preview
      data-zoomed={zoomed}
      onCancel={(event) => {
        event.preventDefault()
        onDismiss()
      }}
    >
      <div className={styles.panel}>
        <header className={styles.header}>
          <h2 id={title}>分享海报</h2>
          <button ref={closeButton} type="button" className={styles.close} aria-label="关闭分享预览" onClick={onDismiss}>
            <ShareIcon name="close" />
          </button>
        </header>

        <div className={styles.imageViewport}>
          {poster ? (
            <button
              type="button"
              className={styles.poster}
              aria-label={zoomed ? '恢复完整预览' : '放大查看海报'}
              aria-pressed={zoomed}
              onClick={() => setZoomed(!zoomed)}
            >
              <img data-share-png src={poster.url} width={SHARE_WIDTH} height={SHARE_HEIGHT} alt="当前分享海报" />
            </button>
          ) : (
            <div className={styles.placeholder}>{busy ? getDictionary().shareBusy : '海报预览暂不可用'}</div>
          )}
        </div>

        <div className={styles.toolbar}>
          <button
            type="button"
            className={styles.textButton}
            aria-disabled={!ready}
            onClick={() => { if (ready) void generate(poster.backgroundId) }}
          >
            换一张背景
          </button>
          {busy && poster ? <span role="status">正在更换背景…</span> : null}
          {busy && !poster ? <span className="sr-only" role="status">正在生成海报</span> : null}
          {generationFailed ? (
            <span role="status">
              {poster ? '更换背景失败。' : '海报生成失败。'}
              <button type="button" className={styles.textButton} onClick={() => void generate(poster?.backgroundId)}>
                重试
              </button>
            </span>
          ) : null}
          {poster ? (
            <button type="button" className={styles.zoomControl} aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
              <ShareIcon name="zoom" />{zoomed ? '恢复预览' : '放大查看'}
            </button>
          ) : null}
        </div>

        <div className={styles.actions} role="group" aria-label="社交平台">
          <button type="button" className={styles.action} disabled={!ready} onClick={() => void shareFile(true)}>
            <ShareIcon name="wechat" />
            <span>微信<small>经系统分享</small></span>
          </button>
          {platforms.map(({ key, name }) => (
            <a
              key={key}
              className={styles.action}
              href={ready ? links[key] : undefined}
              aria-disabled={!ready}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ShareIcon name={key} />
              <span>{name}<small>链接分享</small></span>
            </a>
          ))}
        </div>

        <div className={styles.actions} role="group" aria-label="通用分享操作">
          <a className={styles.action} href={ready ? poster.url : undefined} download={poster?.file.name} aria-disabled={!ready}>
            <ShareIcon name="save" />保存图片
          </a>
          <button type="button" className={styles.action} disabled={!ready} onClick={() => void copyImage()}>
            <ShareIcon name="copy" />复制图片
          </button>
          <button type="button" className={styles.action} disabled={!ready} onClick={() => void copyLink()}>
            <ShareIcon name="link" />复制链接
          </button>
          <button type="button" className={styles.action} disabled={!ready} onClick={() => void shareFile()}>
            <ShareIcon name="share" />更多分享
          </button>
        </div>

        {message ? <p className={styles.message} role="status">{message}</p> : null}
        {showLink ? (
          <input className={styles.linkField} aria-label="可手动复制的页面链接" readOnly value={snapshot.url}
            onFocus={(event) => event.currentTarget.select()} />
        ) : null}
      </div>
    </dialog>
  )
}

function pageShareUrl(): string {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  const url = new URL(canonical?.href || window.location.href)
  if (!canonical) {
    url.search = ''
    url.hash = ''
  }
  return url.href
}
