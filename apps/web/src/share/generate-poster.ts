import { drawShareCard, type SharePainter } from './draw.js'
import { loadPosterFont } from './fonts.js'
import { loadShareBackground } from './load-background.js'
import { SHARE_HEIGHT, SHARE_WIDTH, type ShareCard } from './types.js'

export async function generatePoster(
  card: ShareCard,
  generatedAt: string,
  signal: AbortSignal,
  previousBackground?: string | null,
): Promise<{ file: File; backgroundId: string | null } | null> {
  const [fontFamily, background] = await Promise.all([
    loadPosterFont(),
    loadShareBackground(signal, previousBackground),
  ])
  if (signal.aborted) return null

  const canvas = document.createElement('canvas')
  canvas.width = SHARE_WIDTH
  canvas.height = SHARE_HEIGHT
  try {
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Canvas unavailable')
    drawShareCard(canvasPainter(context), card, { fontFamily, generatedAt, background })
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (signal.aborted) return null
    if (png?.type !== 'image/png' || png.size === 0) throw new Error('PNG unavailable')
    return { file: new File([png], card.filename, { type: png.type }), backgroundId: background?.id ?? null }
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

function canvasPainter(ctx: CanvasRenderingContext2D): SharePainter {
  const numeric = ctx as CanvasRenderingContext2D & { fontVariantNumeric?: string }
  return {
    setFill(color) {
      ctx.fillStyle = color
    },
    setStroke(color) {
      ctx.strokeStyle = color
    },
    setLineWidth(width) {
      ctx.lineWidth = width
    },
    setFont(font) {
      ctx.font = font
      if ('fontVariantNumeric' in numeric) numeric.fontVariantNumeric = 'tabular-nums'
    },
    setTextAlign(align) {
      ctx.textAlign = align
    },
    setTextBaseline(baseline) {
      ctx.textBaseline = baseline
    },
    setLineDash(segments) {
      ctx.setLineDash([...segments])
    },
    setAlpha(alpha) {
      ctx.globalAlpha = alpha
    },
    fillRect(x, y, w, h) {
      ctx.fillRect(x, y, w, h)
    },
    fillText(text, x, y) {
      ctx.fillText(text, x, y)
    },
    measureText(text) {
      return { width: ctx.measureText(text).width }
    },
    beginPath() {
      ctx.beginPath()
    },
    moveTo(x, y) {
      ctx.moveTo(x, y)
    },
    lineTo(x, y) {
      ctx.lineTo(x, y)
    },
    stroke() {
      ctx.stroke()
    },
    fill() {
      ctx.fill()
    },
    save() {
      ctx.save()
    },
    restore() {
      ctx.restore()
    },
    rect(x, y, w, h) {
      ctx.rect(x, y, w, h)
    },
    roundRect(x, y, w, h, r) {
      ctx.beginPath()
      ctx.roundRect(x, y, w, h, r)
    },
    clip() {
      ctx.clip()
    },
    arc(x, y, r) {
      ctx.arc(x, y, r, 0, Math.PI * 2)
    },
    drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh) {
      ctx.drawImage(source as CanvasImageSource, sx, sy, sw, sh, dx, dy, dw, dh)
    },
  }
}
