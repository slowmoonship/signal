/**
 * 真实浏览器验收测试。
 *
 * 这一组是**真的点**：真的加载页面、真的点、真的看 URL 变了没有。
 *
 * 为什么要它：V0.1 上线前最严重的一个问题是
 * "点击页面任意位置都会跳到矿工收入详情页"——
 * 那类 bug 在源码断言与单元测试里都是全绿的，
 * 只有把指针放到页面上按下去才会现形。
 *
 * **可用性**：本文件在缺浏览器或缺预览服务时**整体跳过**，
 * 不会让 CI 变红。因此 `npm run test` 仍然是自包含的；
 * 想要这组断言生效，需要：
 *   - 一个可用的 Chromium（`CHROMIUM_PATH` 环境变量，或下面的候选路径）；
 *   - 一个跑着的预览服务（`SIGNAL_BASE_URL`，默认 http://127.0.0.1:4310）。
 *   - playwright-core（`PLAYWRIGHT_CORE_PATH`，或 node_modules 里的常规位置）。
 *
 * 页面内的取数用**字符串**形式的表达式传给 `page.evaluate`：
 * 本测试工程没有 DOM lib，写成 TS 回调会引入一堆 `document` 类型错误，
 * 而那段代码本来就是在浏览器里跑的，字符串反而更贴近它的运行环境。
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { BASE_PATH } from '../src/lib/base-path.js'
import type { EventIndex } from '../src/lib/events.js'

const BASE_URL = process.env['SIGNAL_BASE_URL'] ?? 'http://127.0.0.1:4310'
/**
 * 站点挂在子路径下（GitHub Pages 项目站点）。
 *
 * 预览服务器把 out/ 挂在 /signal 上，与线上部署的形状一致——
 * 在这里测根路径，等于测了一个线上不存在的地址。
 */
const SITE = `${BASE_URL}${BASE_PATH}`

/** playwright-core 的候选位置。装在项目里最省事，其次是机器上已有的位置。 */
const PLAYWRIGHT_CANDIDATES = [
  process.env['PLAYWRIGHT_CORE_PATH'],
  '/home/alex/.local/share/paseo-server-browser/node_modules/playwright-core/index.mjs',
].filter((p): p is string => typeof p === 'string' && p.length > 0)

/** Chromium 可执行文件的候选位置。 */
const CHROMIUM_CANDIDATES = [
  process.env['CHROMIUM_PATH'],
  '/home/alex/.cache/ms-playwright/chromium_headless_shell-1246/chrome-headless-shell-linux64/chrome-headless-shell',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter((p): p is string => typeof p === 'string' && p.length > 0)

function firstExisting(paths: readonly string[]): string | null {
  for (const p of paths) if (existsSync(p)) return p
  return null
}

const playwrightPath = firstExisting(PLAYWRIGHT_CANDIDATES)
const chromiumPath = firstExisting(CHROMIUM_CANDIDATES)

/** 预览服务在不在。用一个短超时的请求探一下。 */
async function serverReachable(): Promise<boolean> {
  try {
    const res = await fetch(`${SITE}/`, { signal: AbortSignal.timeout(4000) })
    return res.status === 200
  } catch {
    return false
  }
}

const reachable = await serverReachable()
const available = Boolean(playwrightPath && chromiumPath) && reachable

if (!available) {
  // 说清楚缺什么，别让人以为"测试通过"就是"浏览器里点过了"
  const missing = [
    playwrightPath ? null : 'playwright-core',
    chromiumPath ? null : 'chromium',
    reachable ? null : `preview server (${BASE_URL})`,
  ].filter((x): x is string => x !== null)
  console.warn(`[browser.test] 跳过真实浏览器测试，缺少：${missing.join(', ')}`)
}

type Box = { x: number; y: number; width: number; height: number }

type Locator = {
  locator: (selector: string) => Locator
  first: () => Locator
  innerText: () => Promise<string>
  count: () => Promise<number>
  boundingBox: () => Promise<Box | null>
  waitFor: (opts?: { state?: 'visible' | 'hidden'; timeout?: number }) => Promise<void>
  getAttribute: (name: string) => Promise<string | null>
  click: (opts?: { timeout?: number; clickCount?: number }) => Promise<void>
  fill: (value: string) => Promise<void>
  hover: () => Promise<void>
  selectOption: (value: string) => Promise<unknown>
}

type ResponseLike = { status: () => number; url: () => string }

type Download = {
  suggestedFilename: () => string
  saveAs: (path: string) => Promise<void>
}

type ConsoleMessage = {
  type: () => string
  text: () => string
}

type Page = {
  on: {
    (event: 'response', handler: (res: ResponseLike) => void): void
    (event: 'console', handler: (msg: ConsoleMessage) => void): void
    (event: 'pageerror', handler: (err: Error) => void): void
    (event: 'download', handler: () => void): void
  }
  route: (url: string, handler: (route: {
    abort: () => Promise<void>
    request: () => { url: () => string }
    fulfill: (response: { status?: number; json?: unknown; headers?: Record<string, string> }) => Promise<void>
  }) => unknown) => Promise<void>
  waitForEvent: (event: 'download', opts?: { timeout?: number }) => Promise<Download>
  waitForTimeout: (ms: number) => Promise<void>
  waitForFunction: (expression: string, arg?: unknown, opts?: { timeout?: number }) => Promise<unknown>
  setViewportSize: (size: { width: number; height: number }) => Promise<void>
  keyboard: { press: (key: string) => Promise<void> }
  clock: { install: (options: { time: Date }) => Promise<void>; fastForward: (ms: number) => Promise<void> }
  goto: (
    url: string,
    opts?: { waitUntil?: string; timeout?: number },
  ) => Promise<{ status: () => number } | null>
  locator: (sel: string) => Locator
  url: () => string
  evaluate: (expression: string) => Promise<unknown>
  emulateMedia: (opts: { colorScheme: 'light' | 'dark' }) => Promise<void>
  mouse: { click: (x: number, y: number) => Promise<void> }
  waitForURL: (url: string, opts?: { timeout?: number }) => Promise<void>
  close: () => Promise<void>
}

type Browser = {
  newPage: (opts?: { viewport?: { width: number; height: number }; timezoneId?: string }) => Promise<Page>
  close: () => Promise<void>
}

async function launch(): Promise<Browser> {
  const mod = (await import(playwrightPath as string)) as {
    chromium: { launch: (o: unknown) => Promise<Browser> }
  }
  return mod.chromium.launch({ executablePath: chromiumPath as string })
}

const TIMEOUT = 60_000

/** 打开首页。 */
async function openHome(browser: Browser, width = 1366): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 768 } })
  await page.goto(`${SITE}/`, { waitUntil: 'networkidle', timeout: TIMEOUT })
  return page
}

/**
 * 点一个链接并等地址真的变了。
 *
 * Next 的 `<Link>` 走客户端路由：click 事件派发完，地址还没变——
 * 真正的跳转要等 RSC payload 回来。点完立刻读 `page.url()` 会读到旧地址，
 * 于是"点 A 却停在原页"会被误判成"链接坏了"。
 */
function trackPage(page: Page): string[] {
  const problems: string[] = []
  page.on('pageerror', (err) => problems.push(String(err)))
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text())
  })
  return problems
}

function pngSize(file: string): { width: number; height: number } {
  const buf = readFileSync(file)
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  expect(buf.byteLength).toBeGreaterThan(8_000)
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

const PREVIEW = 'dialog[data-share-preview][open]'
const POSTER = `${PREVIEW} [data-share-png]`
const OPEN_SHARE = 'button[data-share-kind="home"]'
const CLOSE_SHARE = `${PREVIEW} button[aria-label="关闭分享预览"]`
const SAVE_SHARE = `${PREVIEW} a[download][href]`

async function openPreview(page: Page, selector = OPEN_SHARE, click?: { clickCount?: number }): Promise<void> {
  await page.locator(selector).click({ timeout: TIMEOUT, ...click })
  await page.locator(POSTER).waitFor({ timeout: TIMEOUT })
  await page.waitForFunction(`document.querySelector('${POSTER}')?.naturalWidth === 1920`, null, { timeout: TIMEOUT })
}

async function downloadPoster(page: Page, filename: string, dest: string): Promise<string> {
  const pending = page.waitForEvent('download', { timeout: TIMEOUT })
  await page.locator(SAVE_SHARE).click({ timeout: TIMEOUT })
  const download = await pending
  expect(download.suggestedFilename()).toBe(filename)
  await download.saveAs(dest)
  expect(pngSize(dest)).toEqual({ width: 1920, height: 1080 })
  return createHash('sha256').update(readFileSync(dest)).digest('hex')
}

async function saveShare(
  page: Page,
  selector: string,
  filename: string,
  dest: string,
  click?: { clickCount?: number },
): Promise<string> {
  await openPreview(page, selector, click)
  const hash = await downloadPoster(page, filename, dest)
  await page.locator(CLOSE_SHARE).click()
  return hash
}

async function observeShare(page: Page): Promise<void> {
  await page.evaluate(`
    window.__signalShareMode = 'ok'
    window.__signalShareCalls = []
    window.__signalClipboardCalls = []
    window.__signalCopiedLinks = []
    window.__signalPosterDraws = []
    window.__signalPosterUrls = []
    window.__signalRevokedUrls = []
    const originalCreate = URL.createObjectURL
    URL.createObjectURL = function (file) {
      const url = originalCreate.call(this, file)
      window.__signalPosterUrls.push({ url, file })
      return url
    }
    const originalRevoke = URL.revokeObjectURL
    URL.revokeObjectURL = function (url) {
      window.__signalRevokedUrls.push(url)
      return originalRevoke.call(this, url)
    }
    const texts = []
    const fill = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (this.canvas.width === 1920 && this.canvas.height === 1080) texts.push(text)
      return fill.call(this, text, ...args)
    }
    const originalBlob = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      window.__signalPosterDraws.push(texts.splice(0))
      return originalBlob.apply(this, args)
    }
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: ({ files }) => window.__signalShareMode !== 'unsupported' && files?.[0]?.type === 'image/png',
    })
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: ({ files }) => {
        window.__signalShareCalls.push({ file: files[0], active: navigator.userActivation.isActive })
        if (window.__signalShareMode === 'abort') return Promise.reject(new DOMException('cancelled', 'AbortError'))
        if (window.__signalShareMode === 'refuse') return Promise.reject(new DOMException('blocked', 'NotAllowedError'))
        return Promise.resolve()
      },
    })
    Object.defineProperty(window, 'ClipboardItem', { configurable: true, value: class {
      static supports(type) { return type === 'image/png' && !window.__signalNoPng }
      constructor(items) { this.items = items }
    } })
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      write(items) {
        if (window.__signalCopyRefuse) return Promise.reject(new DOMException('blocked', 'NotAllowedError'))
        window.__signalClipboardCalls.push({ file: items[0].items['image/png'], active: navigator.userActivation.isActive })
        return Promise.resolve()
      },
      writeText(text) {
        if (window.__signalCopyRefuse) return Promise.reject(new DOMException('blocked', 'NotAllowedError'))
        window.__signalCopiedLinks.push(text)
        return Promise.resolve()
      },
    } })
  `)
}

async function verifyExports(page: Page, dest: string, ordinal: number): Promise<string> {
  const blobUrl = await page.locator(POSTER).getAttribute('src')
  expect(await page.locator(SAVE_SHARE).getAttribute('href')).toBe(blobUrl)
  await page.locator(`${PREVIEW} button:text-is("复制图片")`).click()
  await page.locator(`${PREVIEW} button:text-is("更多分享")`).click()
  const result = await page.evaluate(`
    (async () => {
      const current = window.__signalPosterUrls[${ordinal}];
      const share = window.__signalShareCalls[${ordinal}];
      const copy = window.__signalClipboardCalls[${ordinal}];
      const bytes = await fetch(current.url).then(response => response.arrayBuffer());
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
        .map(byte => byte.toString(16).padStart(2, '0')).join('');
      return { hash, sameFile: current.file === copy?.file && current.file === share?.file,
        shareActivation: share?.active, copyActivation: copy?.active,
        width: document.querySelector('${POSTER}').naturalWidth,
        height: document.querySelector('${POSTER}').naturalHeight };
    })()
  `) as { hash: string; sameFile: boolean; shareActivation: boolean; copyActivation: boolean; width: number; height: number }
  expect(result).toMatchObject({ sameFile: true, shareActivation: true, copyActivation: true, width: 1920, height: 1080 })
  expect(await downloadPoster(page, 'signal-home.png', dest)).toBe(result.hash)
  return result.hash
}

async function clickAndWait(page: Page, selector: string, expected: string): Promise<void> {
  await page.locator(selector).first().click({ timeout: TIMEOUT })
  await page.waitForURL(expected, { timeout: TIMEOUT })
}

describe.skipIf(!available)('真实浏览器：首页导航', () => {
  it('点击「价格」进入价格详情页', async () => {
    const browser = await launch()
    try {
      const page = await openHome(browser)
      await clickAndWait(page, `a[href="${BASE_PATH}/metrics/price/"]`, '**/metrics/price/')
      expect(page.url()).toContain('/metrics/price')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('点击「MVRV」进入 MVRV 详情页', async () => {
    const browser = await launch()
    try {
      const page = await openHome(browser)
      await clickAndWait(page, `a[href="${BASE_PATH}/metrics/"]`, '**/metrics/')
      await clickAndWait(page, `a[href="${BASE_PATH}/metrics/mvrv/"]`, '**/metrics/mvrv/')
      expect(page.url()).toContain('/metrics/mvrv')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('点击「AHR999」进入囤币指数详情页', async () => {
    const browser = await launch()
    try {
      const page = await openHome(browser)
      await clickAndWait(page, `a[href="${BASE_PATH}/metrics/ahr999/"]`, '**/metrics/ahr999/')
      expect(page.url()).toContain('/metrics/ahr999')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('页头没有语言切换入口', async () => {
    // V0.1 只有中文（ADR-021）：页头不得出现任何指向另一种语言的链接
    const browser = await launch()
    try {
      const page = await openHome(browser)
      const links = (await page.evaluate(
        `Array.from(document.querySelectorAll('header a')).map((a) => a.getAttribute('href'))`,
      )) as string[]
      expect(links.filter((h) => h && h.includes('/en'))).toEqual([])
      const text = (await page.evaluate(`document.querySelector('header').textContent || ''`)) as string
      expect(text).not.toContain('English')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('/en 不再是公开页面，返回 404', async () => {
    const browser = await launch()
    try {
      for (const path of ['/en', '/en/']) {
        const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
        const res = await page.goto(`${SITE}${path}`, {
          waitUntil: 'domcontentloaded',
          timeout: TIMEOUT,
        })
        expect(res?.status(), `${path} 应当 404`).toBe(404)
        await page.close()
      }
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('/zh 仍然能打开中文首页', async () => {
    // 历史地址不能变成 404：站外已经发出去的链接都指着它
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
      const res = await page.goto(`${SITE}/zh/`, { waitUntil: 'networkidle', timeout: TIMEOUT })
      expect(res?.status()).toBe(200)
      const html = (await page.evaluate(`document.documentElement.lang`)) as string
      expect(html).toBe('zh-CN')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('点击页面空白区域不发生任何跳转', async () => {
    const browser = await launch()
    try {
      const page = await openHome(browser)
      const before = page.url()
      // 三个位置：页脚附近、左边距、正文上方的空白。
      // 旧版的拉伸链接会把整页盖住，这三下全都会跳走。
      await page.mouse.click(20, 700)
      await page.mouse.click(1300, 700)
      await page.mouse.click(700, 120)
      expect(page.url()).toBe(before)
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('指标链接的点击区域不会盖住表格之外的区域', async () => {
    const browser = await launch()
    try {
      const page = await openHome(browser)
      const box = await page.locator(`a[href="${BASE_PATH}/metrics/price/"]`).first().boundingBox()
      expect(box).not.toBeNull()
      if (!box) return
      // 链接框应该紧贴指标名那几个字，而不是横跨整行甚至整页
      expect(box.width).toBeLessThan(220)
      expect(box.height).toBeLessThan(40)
    } finally {
      await browser.close()
    }
  }, TIMEOUT)
})

describe.skipIf(!available)('真实浏览器：排版', () => {
  it('判定依据在 1366 宽度下是单行', async () => {
    const browser = await launch()
    try {
      const page = await openHome(browser)
      const rows = (await page.evaluate(`(() => {
        const cells = Array.from(document.querySelectorAll('td'))
        return cells
          .filter((c) => String(c.className).includes('whitespace-nowrap'))
          .map((c) => {
            const range = document.createRange()
            range.selectNodeContents(c)
            const rects = Array.from(range.getClientRects())
            // 行数 = 不同的 y 坐标个数。
            // 直接数 rect 会把同一个行盒数两遍（Chrome 对单个 inline 元素
            // 会同时返回元素框与文本框），一行也会被数成两行。
            const ys = Array.from(new Set(rects.map((r) => Math.round(r.top))))
            return { text: (c.textContent || '').trim(), lines: ys.length }
          })
      })()`)) as { text: string; lines: number }[]
      expect(rows.length).toBeGreaterThan(0)
      for (const r of rows) {
        expect(r.lines, `判定依据换行了：${r.text}`).toBeLessThanOrEqual(1)
        expect(r.text, `判定依据出现了分位缩写：${r.text}`).not.toMatch(/P\d+/)
      }
      const bases = (await page.evaluate(`(() => {
        return Array.from(document.querySelectorAll('[data-basis]')).map((c) => (c.textContent || '').trim())
      })()`)) as string[]
      expect(bases.length).toBe(22)
      for (const text of bases) expect(text).not.toMatch(/P\d+/)
      const body = (await page.evaluate(`document.body.innerText`)) as string
      expect(body, '首页仍出现分位缩写').not.toMatch(/P\d+/)
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('1366×768 与 375px 都不横向溢出', async () => {
    const browser = await launch()
    try {
      for (const width of [1366, 375]) {
        const page = await openHome(browser, width)
        const overflow = (await page.evaluate(
          'document.documentElement.scrollWidth - document.documentElement.clientWidth',
        )) as number
        expect(overflow, `${width}px 下出现了横向溢出`).toBeLessThanOrEqual(1)
        await page.close()
      }
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('绿色区间背景带存在、贯穿绘图区，且图注是真实日期', async () => {
    const browser = await launch()
    try {
      const page = await openHome(browser)
      const band = (await page.evaluate(`(() => {
        const rect = document.querySelector('svg rect.fill-highlight')
        if (!rect) return null
        const fig = rect.closest('figure')
        return {
          width: Number(rect.getAttribute('width')),
          height: Number(rect.getAttribute('height')),
          y: Number(rect.getAttribute('y')),
          caption: ((fig && fig.querySelector('figcaption')) || {}).textContent || '',
        }
      })()`)) as { width: number; height: number; y: number; caption: string } | null
      expect(band, '页面上没有找到绿色背景带').not.toBeNull()
      if (!band) return
      // 带子必须有面积、有高度（贯穿绘图区），不是一条线
      expect(band.width).toBeGreaterThan(5)
      expect(band.height).toBeGreaterThan(20)
      // 图注里的起止日期必须是真实日期，不能是硬编码的占位
      expect(band.caption).toMatch(/\d{4}-\d{2}-\d{2}/)
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('价格详情的纵轴不出现负刻度', async () => {
    // 价格从 0.086 涨到 134,000，8% 的下边距会把轴推到 −10,000，
    // 于是图上出现一个负价格刻度——那是图在替数据说假话。
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
      await page.goto(`${SITE}/metrics/price/`, {
        waitUntil: 'networkidle',
        timeout: TIMEOUT,
      })
      const ticks = (await page.evaluate(`(() => {
        return Array.from(document.querySelectorAll('svg text'))
          .map((t) => (t.textContent || '').trim())
          .filter((s) => s.length > 0)
      })()`)) as string[]
      // 图上的刻度与两个日期；负号只可能出现在日期里的连字符上
      const numeric = ticks.filter((s) => /^[-\d.,\sKMB]+$/i.test(s) && /\d/.test(s))
      expect(numeric.length).toBeGreaterThan(0)
      for (const t of numeric) {
        expect(t, `纵轴出现了负刻度：${t}`).not.toMatch(/^\s*-/)
      }
    } finally {
      await browser.close()
    }
  }, TIMEOUT)
})

describe.skipIf(!available)('真实浏览器：市场状态与页脚', () => {
  it('市场状态卡片带着三档之一的牛市/熊市/震荡底色', async () => {
    // 颜色必须由规则结果决定，而不是文案里有没有"上涨"两个字。
    // 这里只断言"三档之一"，具体落在哪一档由当时的快照决定。
    const browser = await launch()
    try {
      const page = await openHome(browser)
      const cls = (await page.evaluate(`(() => {
        const section = Array.from(document.querySelectorAll('section')).find((s) =>
          (s.textContent || '').includes('市场状态'),
        )
        return section ? String(section.className) : ''
      })()`)) as string
      expect(cls).toMatch(/bg-market-(bull|bear|range)/)
      const imgs = (await page.evaluate(`(() => {
        const section = Array.from(document.querySelectorAll('section')).find((s) =>
          (s.textContent || '').includes('市场状态'),
        )
        return section ? section.querySelectorAll('img').length : -1
      })()`)) as number
      expect(imgs, '市场状态卡片里不该再有图片').toBe(0)
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('浅色用 day.png，深色用 night.png，图片铺在全站底层', async () => {
    const browser = await launch()
    try {
      const page = await openHome(browser, 1440)
      const read = `(() => {
        const layer = document.querySelector('.site-backdrop')
        const day = document.querySelector('.site-backdrop-day')
        const night = document.querySelector('.site-backdrop-night')
        const card = document.querySelector('section[data-regime]')
        return {
          layer: Boolean(layer),
          fixed: layer ? getComputedStyle(layer).position : '',
          daySrc: day ? day.getAttribute('src') : '',
          nightSrc: night ? night.getAttribute('src') : '',
          dayDisplay: day ? getComputedStyle(day).display : '',
          nightDisplay: night ? getComputedStyle(night).display : '',
          cardImgs: card ? card.querySelectorAll('img').length : -1,
          cover: day ? getComputedStyle(day).objectFit : '',
        }
      })()`
      const light = (await page.evaluate(read)) as {
        layer: boolean
        fixed: string
        daySrc: string
        nightSrc: string
        dayDisplay: string
        nightDisplay: string
        cardImgs: number
        cover: string
      }
      expect(light.layer).toBe(true)
      expect(light.fixed).toBe('fixed')
      expect(light.daySrc).toBe(`${BASE_PATH}/market/day.png`)
      expect(light.nightSrc).toBe(`${BASE_PATH}/market/night.png`)
      expect(light.dayDisplay).not.toBe('none')
      expect(light.nightDisplay).toBe('none')
      expect(light.cardImgs).toBe(0)
      expect(light.cover).toBe('cover')
      for (const src of [light.daySrc, light.nightSrc]) {
        const res = await fetch(`${BASE_URL}${src}`)
        expect(res.status, src).toBe(200)
      }
      await page.emulateMedia({ colorScheme: 'dark' })
      const dark = (await page.evaluate(read)) as { dayDisplay: string; nightDisplay: string }
      expect(dark.dayDisplay).toBe('none')
      expect(dark.nightDisplay).not.toBe('none')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('页脚写着品牌署名，两个社交按钮指向真实账号', async () => {
    const browser = await launch()
    try {
      const page = await openHome(browser)
      const footer = (await page.evaluate(`(() => {
        const f = document.querySelector('footer')
        if (!f) return null
        return {
          text: (f.textContent || '').trim(),
          links: Array.from(f.querySelectorAll('a')).map((a) => ({
            href: a.getAttribute('href'),
            target: a.getAttribute('target'),
            rel: a.getAttribute('rel'),
          })),
        }
      })()`)) as { text: string; links: { href: string | null; target: string | null; rel: string | null }[] } | null
      expect(footer, '页面上没有页脚').not.toBeNull()
      if (!footer) return
      expect(footer.text).toContain('slowmoonship-慢月船')

      const github = footer.links.find((l) => (l.href ?? '').startsWith('https://github.com/'))
      const x = footer.links.find((l) => (l.href ?? '').startsWith('https://x.com/'))
      expect(github?.href).toBe('https://github.com/slowmoonship')
      expect(x?.href).toBe('https://x.com/slowmoonship')
      for (const link of footer.links) {
        expect(link.target).toBe('_blank')
        expect(link.rel).toContain('noopener')
        expect(link.rel).toContain('noreferrer')
      }
    } finally {
      await browser.close()
    }
  }, TIMEOUT)
})

describe.skipIf(!available)('真实浏览器：估值与周期详情页', () => {
  const pages = [
    ['ahr999', 'AHR999', 'log'],
    ['rainbow-zone', '彩虹图', 'log'],
    ['pi-cycle-top', 'Pi Cycle', 'log'],
    ['puell-multiple', 'Puell', 'log'],
    ['mayer-multiple', 'Mayer', 'log'],
    ['nupl', '未实现盈亏', 'linear'],
    ['mvrv', 'MVRV', 'linear'],
    ['mvrv-zscore', 'MVRV Z', 'linear'],
    ['sma-200w', '200周均线', 'log'],
    ['ma-2y', '2年倍数', 'log'],
    ['hash-ribbons', '算力丝带', 'log'],
    ['drawdown-ath', '距历史高点', 'linear'],
  ] as const

  it('经典指标详情图有可见曲线，对数轴不出现假零', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
      for (const [id, title, scale] of pages) {
        const res = await page.goto(`${SITE}/metrics/${id}/`, {
          waitUntil: 'networkidle',
          timeout: TIMEOUT,
        })
        expect(res?.status(), `${id} 应当 200`).toBe(200)
        const heading = (await page.evaluate(`document.querySelector('h1')?.textContent || ''`)) as string
        expect(heading, id).toContain(title)
        const geom = (await page.evaluate(`(() => {
          const lines = Array.from(document.querySelectorAll('polyline[data-chart-line]')).map((el) => {
            const box = el.getBBox()
            const pts = (el.getAttribute('points') || '').trim().split(/\\s+/).filter(Boolean)
            return { width: box.width, height: box.height, n: pts.length }
          })
          const ticks = Array.from(document.querySelectorAll('svg text')).map((t) => (t.textContent || '').trim())
          return {
            lines,
            ticks,
            circles: document.querySelectorAll('svg circle').length,
            zones: Array.from({ length: 9 }, (_, i) => document.querySelectorAll('polygon.fill-rainbow-' + (i + 1)).length),
          }
        })()`)) as {
          lines: { width: number; height: number; n: number }[]
          ticks: string[]
          circles: number
          zones: number[]
        }
        const visible = geom.lines.filter((line) => line.n >= 2 && line.width > 30 && line.height > 1)
        expect(visible.length, `${id} 没有可见曲线`).toBeGreaterThan(0)
        if (scale === 'log') {
          for (const tick of geom.ticks) {
            expect(tick, `${id} 对数刻度写成了 0`).not.toMatch(/^\$?0(\.0+)?$/)
          }
        }
        if (id === 'rainbow-zone') {
          expect(geom.zones.every((count) => count > 0), '彩虹九区没有都画出来').toBe(true)
          const body = (await page.evaluate(`document.body.innerText`)) as string
          expect(body).toMatch(/处于第\d\/9区/)
        }
        if (id === 'pi-cycle-top') expect(geom.circles).toBeGreaterThanOrEqual(4)
      }
    } finally {
      await browser.close()
    }
  }, 120_000)

  it('375 宽的彩虹图和 200 周均线没有横向溢出，曲线仍在', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
      for (const id of ['rainbow-zone', 'sma-200w']) {
        await page.goto(`${SITE}/metrics/${id}/`, { waitUntil: 'networkidle', timeout: TIMEOUT })
        const check = (await page.evaluate(`(() => {
          const line = document.querySelector('polyline[data-chart-line]')
          const box = line ? line.getBBox() : null
          return {
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            width: box ? box.width : 0,
          }
        })()`)) as { overflow: number; width: number }
        expect(check.overflow, `${id} 在 375px 横向溢出`).toBeLessThanOrEqual(1)
        expect(check.width, `${id} 在 375px 没有曲线`).toBeGreaterThan(30)
      }
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('375 宽的首页不横向溢出，分组名还在', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
      await page.goto(`${SITE}/`, { waitUntil: 'networkidle', timeout: TIMEOUT })
      const fits = (await page.evaluate(
        `document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`,
      )) as boolean
      expect(fits).toBe(true)
      const text = (await page.evaluate(`document.body.innerText`)) as string
      expect(text).toContain('AHR999')
      expect(text).toContain('彩虹图')
      expect(text).toContain('估值')
      expect(text).not.toContain('估值与定投')
      expect(text).toContain('牛熊周期')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)
})

describe.skipIf(!available)('真实浏览器：BTC 大事件', () => {
  async function eventIndex(): Promise<EventIndex> {
    const response = await fetch(`${SITE}/datasets/btc/dwd_btc_major_events/events-index.json`)
    expect(response.ok).toBe(true)
    return await response.json() as EventIndex
  }

  it('价格图按需加载事件，按日对齐首个价格点，筛选联动并折叠密集标记', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      const requested: string[] = []
      page.on('response', (res) => {
        if (/events-index\.json|chart-events\//.test(res.url())) requested.push(res.url())
      })
      const index = await eventIndex()
      const historical = index.rows.filter((row) => row.status === 'occurred' && row.date <= new Date().toISOString().slice(0, 10))
      const major = historical.filter((row) => row.importance === 'major')
      await page.goto(`${SITE}/metrics/price/`, { waitUntil: 'networkidle' })
      expect(await page.locator('#price-events [data-chart-line]').count()).toBeGreaterThan(0)
      expect(requested).toEqual([])
      await page.locator('#price-events input[type="checkbox"]').click()
      await page.locator('[data-price-event-chart]').waitFor({ timeout: TIMEOUT })
      expect(await page.locator('[data-visible-events]').getAttribute('data-visible-events')).toBe(String(major.length))
      expect(requested).toHaveLength(1)
      expect(requested[0]).toMatch(/chart-events\/index.json$/)
      const markers = page.locator('[data-price-event-marker]')
      expect(await markers.count()).toBeLessThan(major.length)
      const earlyGroup = markers.first()
      const earliest = major.map((event) => event.date).sort()[0]
      expect(await earlyGroup.getAttribute('data-first')).toBe(earliest)
      await earlyGroup.hover()
      expect(await earlyGroup.getAttribute('title')).toContain(earliest)
      expect(await page.evaluate(`(() => {
        const svg = document.querySelector('[data-price-event-chart] svg')
        const line = svg.querySelector('polyline')
        const firstMarker = document.querySelector('[data-price-event-marker]')
        return Number(line.getAttribute('points').split(',')[0]) / svg.viewBox.baseVal.width
          > parseFloat(firstMarker.style.left) / 100
      })()`)).toBe(true)
      await earlyGroup.click()
      const earlyDetails = page.locator('#price-event-details')
      const earlyEntry = earlyDetails.locator('summary').first()
      if (await earlyEntry.count()) await earlyEntry.click()
      const whitePaper = earlyDetails.locator('[data-price-event-id="protocol-publication:bitcoin-white-paper"]')
      await whitePaper.locator('a').first().waitFor({ timeout: TIMEOUT })
      expect(await whitePaper.innerText()).toContain('同期完整日均参考价 缺失')
      expect(await earlyGroup.getAttribute('title')).toContain(await earlyGroup.getAttribute('data-last'))
      await page.keyboard.press('Escape')
      expect(await earlyDetails.count()).toBe(0)
      await page.locator('label:has-text("重要程度") select').selectOption('')
      expect(await page.locator('[data-visible-events]').getAttribute('data-visible-events')).toBe(String(historical.length))
      await page.locator('label:has-text("事件分类") select').selectOption('corporate')
      await page.locator('label:has-text("重要程度") select').selectOption('routine')
      expect(await page.locator('[data-visible-events]').getAttribute('data-visible-events'))
        .toBe(String(historical.filter((event) => event.importance === 'routine' && event.category === 'corporate').length))
      const allCorporate = Number(await page.locator('[data-visible-events]').getAttribute('data-visible-events'))
      await page.locator('label:has-text("时间范围") select').selectOption('90')
      expect(Number(await page.locator('[data-visible-events]').getAttribute('data-visible-events'))).toBeLessThan(allCorporate)
      await page.locator('label:has-text("价格坐标") select').selectOption('linear')
      expect(await page.locator('[data-price-event-chart] svg[role=img]').getAttribute('aria-label')).toContain('线性')
      await page.locator('#price-events input[type="checkbox"]').click()
      expect(await markers.count()).toBe(0)
      expect(await page.locator('#price-events [data-chart-line]').count()).toBeGreaterThan(0)
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('从时间轴定位事件并在窄屏展开和关闭同日证据，切换语言与深浅主题', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 800 } })
      await page.goto(`${SITE}/events/`, { waitUntil: 'networkidle' })
      expect(await page.locator('a[href$="/metrics/price/#price-events"]').count()).toBe(1)
      await page.locator('input[type="search"]').fill('MiCA')
      const id = 'regulatory-policy:eu-mica-official-journal'
      const record = page.locator(`[data-event-id="${id}"]`)
      await record.locator('a[href$="#price-events"]').click()
      await page.locator('[data-price-event-chart]').waitFor({ timeout: TIMEOUT })
      expect(await page.locator('[data-price-event-marker][data-located]').count()).toBe(1)
      expect(await page.locator('[data-price-event-chart] svg[role=img]').getAttribute('aria-label')).toContain('2023-05-10 – 2023-07-09')
      await page.locator('label:has-text("重要程度") select').selectOption('')
      await page.setViewportSize({ width: 1440, height: 800 })
      const sameDay = '[data-first="2023-06-09"][data-last="2023-06-09"][data-count="2"]'
      // Two June 9 records have one marker at full desktop width.
      await page.locator(sameDay).click({ timeout: 10_000 })
      expect(await page.locator('#price-event-details [data-price-event-id]').count()).toBe(2)
      await page.locator(`[data-price-event-id="${id}"] summary`).click()
      await page.locator(`[data-price-event-id="${id}"] a`).waitFor({ timeout: TIMEOUT })
      const official = await page.locator(`[data-price-event-id="${id}"] a`).first().getAttribute('href')
      const entry = (await eventIndex()).rows.find((row) => row.id === id)
      expect(official).toBe(entry?.sources[0]?.url)
      await page.locator('#price-event-details button').click()
      await page.locator('[data-price-event-chart] button:text-is("English")').click()
      expect(await page.locator('[data-price-event-chart] label').first().innerText()).toContain('Date range')
      for (const [width, theme] of [[320, 'dark'], [375, 'light'], [1440, 'dark']] as const) {
        await page.setViewportSize({ width, height: 800 })
        await page.emulateMedia({ colorScheme: theme })
        expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')).toBe(true)
        await page.locator('[data-price-event-marker][data-located]').click()
        expect(await page.locator('#price-event-details').count()).toBe(1)
        await page.locator('button:text-is("Close event details")').click()
      }
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('历史时间轴接受 2008 年的独立事件，首页只加载近期观察数据', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 800 } })
      await page.goto(`${SITE}/`, { waitUntil: 'networkidle' })
      expect(await page.evaluate('document.documentElement.innerHTML.includes("bitcoin-white-paper")')).toBe(false)
      await page.goto(`${SITE}/events/`, { waitUntil: 'networkidle' })
      await page.locator('input[type="search"]').fill('Bitcoin white paper')
      const record = '[data-event-id="protocol-publication:bitcoin-white-paper"]'
      expect(await page.locator(record).innerText()).toContain('2008-10-31')
      await page.locator(`${record} summary`).click()
      expect(await page.locator(`${record} details[open] a`).first().getAttribute('href')).toMatch(/^https:\/\/www\.metzdowd\.com\//)
      await page.setViewportSize({ width: 1440, height: 900 })
      expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')).toBe(true)
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('本周和上周使用同一数据源，按自然周切换并注明来源异常', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 800 }, timezoneId: 'America/New_York' })
      await page.clock.install({ time: new Date('2026-12-02T12:00:00Z') })
      await page.goto(`${SITE}/`, { waitUntil: 'networkidle' })
      const weekly = '[data-weekly-events]'
      const index = await eventIndex()
      const countBetween = (from: string, to: string) => new Set(index.rows.filter((row) => row.date >= from && row.date < to).map((row) => row.id)).size
      expect(await page.locator(`${weekly} button:has-text("本周")`).innerText()).toBe(`本周 ${countBetween('2026-11-30', '2026-12-07')}`)
      expect(await page.locator(`${weekly} button:has-text("上周")`).innerText()).toBe(`上周 ${countBetween('2026-11-23', '2026-11-30')}`)
      expect(await page.locator(`${weekly} [data-event-week-start]`).getAttribute('data-event-week-start')).toBe('2026-11-30')
      expect(await page.locator(`${weekly} [data-event-status="occurred"]`).count()).toBeGreaterThan(0)
      expect(await page.locator(`${weekly} [data-event-coverage]`).count()).toBe(1)
      await page.locator(`${weekly} button:has-text("上周")`).click()
      expect(await page.locator(`${weekly} [data-event-week-start]`).getAttribute('data-event-week-start')).toBe('2026-11-23')
      const ids = await page.evaluate(`[...document.querySelectorAll('${weekly} [data-event-id]')].map(row => row.dataset.eventId)`) as string[]
      expect(ids.length).toBeGreaterThan(0)
      expect(new Set(ids).size).toBe(ids.length)
      await page.locator(`${weekly} button:has-text("English")`).click()
      expect(await page.locator(`${weekly} h2`).innerText()).toBe('Bitcoin Major Events')
      await clickAndWait(page, `${weekly} a[href="${BASE_PATH}/events/"]`, '**/events/')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('页面停留时跨年周自动切换，超期计划进入待确认', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ timezoneId: 'Asia/Shanghai' })
      await page.clock.install({ time: new Date('2027-01-03T23:59:45Z') })
      await page.goto(`${SITE}/`, { waitUntil: 'networkidle' })
      expect(await page.locator('[data-event-week-start]').getAttribute('data-event-week-start')).toBe('2026-12-28')
      await page.clock.fastForward(20_000)
      await page.locator('[data-event-week-start="2027-01-04"]').waitFor()
      const overdue = await browser.newPage()
      await overdue.clock.install({ time: new Date('2026-12-04T14:00:00Z') })
      await overdue.goto(`${SITE}/events/`, { waitUntil: 'networkidle' })
      await overdue.locator('label:has-text("时间范围") select').selectOption('this')
      const payroll = (await eventIndex()).rows.find((row) => row.id === 'us-payrolls:2026-11')
      expect(payroll).toBeDefined()
      const status = payroll?.status === 'scheduled' ? 'unconfirmed' : payroll?.status
      expect(await overdue.locator(`[data-event-group="history"] [data-event-id="us-payrolls:2026-11"] [data-event-status="${status}"]`).count()).toBe(1)
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('筛选、展开证据、下载入口和深浅主题在 320、375、1440px 可用', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage()
      await page.goto(`${SITE}/events/`, { waitUntil: 'networkidle' })
      const directory = '[data-event-directory]'
      await page.locator(`${directory} button:has-text("English")`).click()
      await page.locator('label:has-text("Date range") select').selectOption('custom')
      await page.locator('label:has-text("Start date") input').fill('2024-01-10')
      await page.locator('label:has-text("End date") input').fill('2024-01-11')
      await page.locator('label:has-text("Category") select').selectOption('etf')
      await page.locator('label:has-text("Importance") select').selectOption('major')
      await page.locator('label:has-text("Status") select').selectOption('occurred')
      await page.locator('input[type="search"]').fill('SEC')
      expect(await page.locator(`${directory} [data-event-id]`).count()).toBe(1)
      await page.locator(`${directory} details summary`).click()
      expect(await page.locator(`${directory} details[open] a`).first().getAttribute('href')).toMatch(/^https:\/\/www\.sec\.gov\//)
      for (const [width, theme] of [[320, 'dark'], [375, 'light'], [1440, 'dark']] as const) {
        await page.setViewportSize({ width, height: 800 })
        await page.emulateMedia({ colorScheme: theme })
        expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')).toBe(true)
      }
      for (const file of ['full.csv', 'full.parquet', 'dictionary.md']) {
        expect(await page.locator(`${directory} a[href$="/${file}"]`).count()).toBe(1)
      }
      await clickAndWait(page, `${directory} a[href="${BASE_PATH}/datasets/dwd_btc_major_events/"]`, '**/datasets/dwd_btc_major_events/')
      expect(await page.locator(`a[href="${BASE_PATH}/events/"]`).count()).toBeGreaterThan(0)
      expect((await page.goto(`${SITE}/datasets/governance/`))?.status()).toBe(200)
      expect(await page.locator(`h2 a[href="${BASE_PATH}/datasets/dwd_btc_major_events/"]`).innerText()).toBe('BTC 大事件')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)
})

describe.skipIf(!available)('真实浏览器：静态导出', () => {
  it('页面引用的每一个资源都能加载（子路径前缀正确）', async () => {
    // 静态导出最典型的故障是资源 URL 少了 basePath：
    // 页面 HTML 出来了，样式和脚本全 404，页面看起来像"没样式"。
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
      const failed: string[] = []
      page.on('response', (res) => {
        const status = res.status()
        if (status >= 400) failed.push(`${status} ${res.url()}`)
      })
      await page.goto(`${SITE}/`, { waitUntil: 'networkidle', timeout: TIMEOUT })
      await page.waitForTimeout(1000)
      expect(failed).toEqual([])
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('原始数据 JSON 可下载', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
      const res = await page.goto(`${SITE}/data/price.json`, {
        waitUntil: 'domcontentloaded',
        timeout: TIMEOUT,
      })
      expect(res?.status()).toBe(200)
      const body = (await page.evaluate('document.body.innerText')) as string
      expect(body).toContain('"metricId"')
      expect(body).toContain('"price"')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('sitemap 与 robots 可访问，且 sitemap 只列规范地址', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
      const res = await page.goto(`${SITE}/sitemap.xml`, {
        waitUntil: 'domcontentloaded',
        timeout: TIMEOUT,
      })
      expect(res?.status()).toBe(200)
      const body = (await page.evaluate('document.body.innerText')) as string
      expect(body).toContain('<urlset')
      expect(body).not.toContain('/en')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('首页和详情分享图都是 1920×1080，背景按需加载', async () => {
    const browser = await launch()
    const dir = process.env['SIGNAL_POSTER_DIR'] ?? mkdtempSync(join(tmpdir(), 'signal-poster-'))
    const keep = Boolean(process.env['SIGNAL_POSTER_DIR'])
    try {
      const home = await openHome(browser, 375)
      const problems = trackPage(home)
      expect(await home.locator('button[data-share-kind]').count()).toBe(1)
      expect(await home.locator('button[data-share-kind]').innerText()).toBe('分享')
      const overflow = (await home.evaluate(
        'document.documentElement.scrollWidth > document.documentElement.clientWidth + 1',
      )) as boolean
      expect(overflow).toBe(false)
      const preloaded = (await home.evaluate(
        `performance.getEntriesByType('resource').map((entry) => entry.name)`,
      )) as string[]
      expect(preloaded.filter((name) => name.includes('/share/backgrounds/') && name.endsWith('.webp'))).toEqual([])

      const catalog = (await home.evaluate(
        `fetch(${JSON.stringify(`${BASE_PATH}/share/backgrounds.json`)}).then((res) => res.json())`,
      )) as { id: string; file: string }[]
      expect(catalog.length).toBeGreaterThan(0)
      for (const item of catalog) {
        const status = (await home.evaluate(
          `fetch(${JSON.stringify(`${BASE_PATH}${item.file}`)}).then((res) => res.status)`,
        )) as number
        expect(status, item.file).toBe(200)
      }

      await saveShare(home, 'button[data-share-kind="home"]', 'signal-home.png', join(dir, 'home-default.png'))
      for (const id of catalog.map((item) => item.id)) {
        await home.evaluate(`window.__signalShareBackground = ${JSON.stringify(id)}`)
        await saveShare(home, 'button[data-share-kind="home"]', 'signal-home.png', join(dir, `home-${id}.png`))
      }

      await home.evaluate(`
        window.__signalToBlob = 0
        const original = HTMLCanvasElement.prototype.toBlob
        HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
          window.__signalToBlob += 1
          return original.call(this, callback, type, quality)
        }
      `)
      await saveShare(home, 'button[data-share-kind="home"]', 'signal-home.png', join(dir, 'home-double.png'), {
        clickCount: 2,
      })
      expect(await home.evaluate('window.__signalToBlob')).toBe(1)

      for (const [id, file] of [
        ['ahr999', 'signal-ahr999.png'],
        ['rainbow-zone', 'signal-rainbow-zone.png'],
        ['strategy-btc-cost', 'signal-strategy-btc-cost.png'],
      ] as const) {
        const detail = await browser.newPage({ viewport: { width: 1366, height: 768 } })
        const detailProblems = trackPage(detail)
        await detail.goto(`${SITE}/metrics/${id}/`, { waitUntil: 'networkidle', timeout: TIMEOUT })
        expect(await detail.locator('button[data-share-kind]').count()).toBe(1)
        await saveShare(detail, 'button[data-share-kind="metric"]', file, join(dir, `${id}.png`))
        expect(detailProblems, id).toEqual([])
        await detail.close()
      }
      expect(problems).toEqual([])
    } finally {
      await browser.close()
      if (!keep) rmSync(dir, { recursive: true, force: true })
    }
  }, 180_000)

  it('预览、保存、复制与系统分享复用同一个文件，换背景保留冻结的数据', async () => {
    const browser = await launch()
    const dir = mkdtempSync(join(tmpdir(), 'signal-share-preview-'))
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
      let price = '61234.56'
      let latestRequests = 0
      await page.route('https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?*', async (route) => {
        const end = new URL(route.request().url()).searchParams.get('end_time')
        if (!end) latestRequests += 1
        await route.fulfill({
          headers: { 'Access-Control-Allow-Origin': '*' },
          json: { data: [{
            asset: 'btc',
            time: end ?? new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString(),
            ReferenceRateUSD: end ? '60000' : price,
          }] },
        })
      })
      await page.goto(`${SITE}/`)
      await page.locator('[data-live-price="live"]').waitFor({ timeout: TIMEOUT })
      expect(await page.locator('[data-live-price="live"]').innerText()).toContain('61,234.56')
      expect(latestRequests).toBe(1)
      price = '62345.67'
      await observeShare(page)
      let downloads = 0
      page.on('download', () => { downloads += 1 })
      await openPreview(page)
      expect(latestRequests).toBe(2)
      const texts = await page.evaluate('window.__signalPosterDraws[0].join(" ")') as string
      expect(texts).toContain('62,345.67')
      expect(texts).toContain('BTC/USD 实时报价')
      expect(texts).toContain('报价 ')
      expect(texts).toContain('日频研究 · 价格截至')
      expect(texts).toContain('Strategy 披露')
      expect(texts).toContain('图片生成')
      expect(texts).toContain('creativecommons.org/licenses/by-nc/4.0/')
      expect(await page.evaluate('document.documentElement.scrollWidth === window.innerWidth')).toBe(true)
      expect(downloads).toBe(0)
      expect(await page.evaluate('window.__signalShareCalls.length')).toBe(0)
      expect(await page.evaluate('window.__signalClipboardCalls.length')).toBe(0)
      const first = await verifyExports(page, join(dir, 'first.png'), 0)
      price = '63456.78'
      await page.evaluate('document.dispatchEvent(new Event("visibilitychange"))')
      await page.waitForFunction('document.querySelector("[data-live-price]")?.textContent.includes("63,456.78")', null, { timeout: TIMEOUT })
      expect(latestRequests).toBe(3)
      const firstUrl = await page.locator(POSTER).getAttribute('src')
      await page.locator(`${PREVIEW} button:text-is("换一张背景")`).click()
      await page.waitForFunction(
        `document.querySelector('${POSTER}')?.src !== ${JSON.stringify(firstUrl)} && document.querySelector('${SAVE_SHARE}')`,
        null, { timeout: TIMEOUT },
      )
      const second = await verifyExports(page, join(dir, 'second.png'), 1)
      expect(first).not.toBe(second)
      const draws = await page.evaluate('window.__signalPosterDraws') as string[][]
      const normalize = (row: string[]) => row.map((line) => line.replace(/(?: · )?图片 (?!生成).*$/, '')).filter(Boolean)
      expect(draws).toHaveLength(2)
      expect(draws[0]).not.toEqual(draws[1])
      expect(draws[0] && normalize(draws[0])).toEqual(draws[1] && normalize(draws[1]))
      expect(draws[0]?.some((line) => line.includes('slowmoonship') && line.includes('Website:'))).toBe(true)
      await page.keyboard.press('Escape')
      expect(await page.evaluate('window.__signalRevokedUrls')).toEqual(await page.evaluate('window.__signalPosterUrls.map(item => item.url)'))
      expect(await page.evaluate(`document.activeElement?.matches('${OPEN_SHARE}')`)).toBe(true)
      expect(downloads).toBe(2)
    } finally {
      await browser.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }, TIMEOUT)

  it('紧凑行情跨越 UTC 午夜轮询，保留时间、署名与缓存标记', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 800 } })
      await page.clock.install({ time: new Date('2026-12-04T23:59:10Z') })
      let requests = 0
      await page.route('https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?*', (route) => {
        const end = new URL(route.request().url()).searchParams.get('end_time')
        if (end) return route.fulfill({ json: { data: [] } })
        requests += 1
        if (requests > 1) return route.abort()
        return route.fulfill({ json: { data: [{ asset: 'btc', time: '2026-12-04T23:59:00Z', ReferenceRateUSD: '53073.11' }] } })
      })
      await page.goto(`${SITE}/`)
      const live = page.locator('[data-live-price="live"]')
      await live.waitFor({ timeout: TIMEOUT })
      expect(await live.locator('p').count()).toBe(2)
      expect(await live.locator('time [aria-hidden]').innerText()).toBe('23:59 UTC')
      expect(await live.innerText()).toContain('24h —')
      expect(await page.evaluate(`(() => {
        const table = document.querySelector('[data-live-price]').closest('table')
        return table.getBoundingClientRect().right <= table.parentElement.getBoundingClientRect().right
      })()`)).toBe(true)
      expect(await page.locator('main a[href="https://creativecommons.org/licenses/by-nc/4.0/"]').count()).toBeGreaterThan(0)
      await page.clock.fastForward(30_000)
      const cached = page.locator('[data-live-price="cached"]')
      await cached.waitFor({ timeout: TIMEOUT })
      expect(requests).toBe(2)
      expect(await cached.innerText()).toContain('缓存')
      expect(await cached.locator('time [aria-hidden]').innerText()).toBe('2026-12-04 23:59 UTC')
      await page.clock.fastForward(30_000)
      expect(requests).toBe(2)
      expect(await cached.locator('time [aria-hidden]').innerText()).toBe('2026-12-04 23:59 UTC')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('报价接口不可用时首页、价格详情与首页海报显示日均参考价', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
      await page.route('https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?*', (route) => route.abort())
      await page.goto(`${SITE}/`)
      await page.waitForFunction('document.querySelector("[data-live-price=daily]")?.textContent.includes("行情接口暂不可用")')
      expect(await page.locator('[data-live-price="daily"]').innerText()).toContain('日均参考价')
      await observeShare(page)
      await openPreview(page)
      const text = await page.evaluate('window.__signalPosterDraws[0].join(" ")') as string
      expect(text).toContain('BTC/USD 日均参考价')
      expect(text).not.toContain('实时报价')
      await page.goto(`${SITE}/metrics/price/`)
      await page.locator('[data-live-price="daily"]').waitFor({ timeout: TIMEOUT })
      expect(await page.locator('article header').innerText()).toContain('Coin Metrics 日均参考价')
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('系统分享取消、不支持、拒绝及剪贴板异常保留预览和可下载的 PNG', async () => {
    const browser = await launch()
    const dir = mkdtempSync(join(tmpdir(), 'signal-share-actions-'))
    try {
      const page = await openHome(browser)
      await observeShare(page)
      let downloads = 0
      page.on('download', () => { downloads += 1 })
      await openPreview(page)
      const url = await page.locator(POSTER).getAttribute('src')
      await page.evaluate(`window.__signalShareMode = 'abort'`)
      await page.locator(`${PREVIEW} button:text-is("更多分享")`).click()
      expect(await page.evaluate('window.__signalShareCalls.length')).toBe(1)
      expect(await page.locator(`${PREVIEW} [role="status"]`).count()).toBe(0)
      await page.evaluate(`window.__signalShareMode = 'unsupported'`)
      await page.locator(`${PREVIEW} button:has-text("微信")`).click()
      expect(await page.locator(`${PREVIEW} [role="status"]`).innerText()).toContain('再到微信发送')
      expect(await page.evaluate('window.__signalShareCalls.length')).toBe(1)
      await page.evaluate(`window.__signalShareMode = 'refuse'`)
      await page.locator(`${PREVIEW} button:text-is("更多分享")`).click()
      expect(await page.locator(`${PREVIEW} [role="status"]`).innerText()).toContain('系统分享未完成')

      await page.evaluate('window.__signalNoPng = true')
      await page.locator(`${PREVIEW} button:text-is("复制图片")`).click()
      expect(await page.locator(`${PREVIEW} [role="status"]`).innerText()).toContain('保存图片')
      await page.evaluate('window.__signalNoPng = false; window.__signalCopyRefuse = true')
      await page.locator(`${PREVIEW} button:text-is("复制图片")`).click()
      expect(await page.locator(`${PREVIEW} [role="status"]`).innerText()).toContain('保存图片')
      await page.locator(`${PREVIEW} button:text-is("复制链接")`).click()
      expect(await page.locator(`${PREVIEW} input[readonly]`).count()).toBe(1)
      await page.evaluate('window.__signalCopyRefuse = false')
      await page.locator(`${PREVIEW} button:text-is("复制链接")`).click()
      expect(await page.locator(`${PREVIEW} input[readonly]`).count()).toBe(0)
      const links = await page.evaluate(`
        [...document.querySelectorAll('${PREVIEW} [aria-label="社交平台"] a')].map(link => ({
          host: new URL(link.href).host,
          url: new URL(link.href).searchParams.get('url') || new URL(link.href).searchParams.get('text').split('\\n').at(-1),
          label: link.innerText,
          target: link.target,
        }))
      `) as { host: string; url: string; label: string; target: string }[]
      expect(links.map((link) => link.host)).toEqual(['twitter.com', 't.me', 'wa.me'])
      expect(links.every((link) => link.label.includes('链接分享') && link.target === '_blank')).toBe(true)
      expect(await page.evaluate('window.__signalCopiedLinks')).toEqual(links.slice(0, 1).map((link) => link.url))
      expect(links.every((link) => link.url === links[0]?.url)).toBe(true)
      expect(await page.locator(POSTER).getAttribute('src')).toBe(url)
      expect(downloads).toBe(0)
      await downloadPoster(page, 'signal-home.png', join(dir, 'manual.png'))
      expect(downloads).toBe(1)

      const brokenBackground = await openHome(browser)
      await brokenBackground.route('**/*share/backgrounds/*.webp', (route) => route.abort())
      await saveShare(brokenBackground, OPEN_SHARE, 'signal-home.png', join(dir, 'solid-background.png'))
    } finally {
      await browser.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }, TIMEOUT)

  it('PNG 完成后打开预览，生成中可取消并可从错误重试', async () => {
    const browser = await launch()
    try {
      const page = await openHome(browser)
      await observeShare(page)
      await page.evaluate(`
        const encode = HTMLCanvasElement.prototype.toBlob
        HTMLCanvasElement.prototype.toBlob = function (...args) {
          if (!window.__signalReleasePng) {
            window.__signalReleasePng = () => encode.apply(this, args)
            return
          }
          if (window.__signalFailPng) {
            window.__signalFailPng = false
            args[0](null)
            return
          }
          return encode.apply(this, args)
        }
        window.scrollTo(0, 350)
        window.__signalScrollBefore = window.scrollY
        document.querySelector('${OPEN_SHARE}').click()
      `)
      await page.waitForFunction('typeof window.__signalReleasePng === "function"', null, { timeout: TIMEOUT })
      expect(await page.locator(SAVE_SHARE).count()).toBe(0)
      expect(await page.locator(PREVIEW).count()).toBe(0)
      expect(await page.locator(OPEN_SHARE).innerText()).toBe('取消生成海报')
      await page.evaluate(`document.querySelector('${OPEN_SHARE}').click()`)
      expect(await page.locator(PREVIEW).count()).toBe(0)
      expect(await page.evaluate('window.scrollY === window.__signalScrollBefore')).toBe(true)
      await page.evaluate('window.__signalReleasePng(); window.__signalFailPng = true')
      await page.locator(OPEN_SHARE).click()
      await page.locator(`${PREVIEW} button:text-is("重试")`).waitFor({ timeout: TIMEOUT })
      expect(await page.locator(POSTER).count()).toBe(0)
      await page.locator(`${PREVIEW} button:text-is("重试")`).click()
      await page.locator(POSTER).waitFor({ timeout: TIMEOUT })
      expect(await page.locator(PREVIEW).count()).toBe(1)
      expect(await page.evaluate('window.__signalPosterUrls.length')).toBe(1)
      await page.locator(CLOSE_SHARE).click()
      expect(await page.locator(PREVIEW).count()).toBe(0)
      expect(await page.evaluate('window.__signalRevokedUrls.length')).toBe(1)
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('320px、375px、横屏和桌面共享预览可操作，焦点留在弹层', async () => {
    const browser = await launch()
    try {
      const page = await openHome(browser, 320)
      await openPreview(page)
      expect(await page.evaluate(`document.activeElement?.matches('${CLOSE_SHARE}')`)).toBe(true)
      await page.keyboard.press('Tab')
      expect(await page.evaluate(`document.activeElement?.closest('${PREVIEW}') !== null`)).toBe(true)
      for (const viewport of [{ width: 320, height: 640 }, { width: 375, height: 800 },
        { width: 667, height: 375 }, { width: 1440, height: 950 }]) {
        await page.setViewportSize(viewport)
        const dialog = await page.locator(PREVIEW).boundingBox()
        const poster = await page.locator(POSTER).boundingBox()
        expect(dialog?.x).toBeGreaterThanOrEqual(0)
        expect((dialog?.x ?? 0) + (dialog?.width ?? Infinity)).toBeLessThanOrEqual(viewport.width)
        expect((poster?.width ?? 0) / (poster?.height ?? 1)).toBeCloseTo(16 / 9, 2)
        expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')).toBe(true)
      }
      const oldWidth = (await page.locator(POSTER).boundingBox())?.width ?? Infinity
      await page.locator(`${PREVIEW} button[aria-label="放大查看海报"]`).click()
      expect((await page.locator(POSTER).boundingBox())?.width).toBeGreaterThan(oldWidth)
      await page.locator(`${PREVIEW} button[aria-label="恢复完整预览"]`).click()
      await page.keyboard.press('Escape')
      expect(await page.evaluate(`document.activeElement?.matches('${OPEN_SHARE}')`)).toBe(true)
      await page.evaluate('HTMLDialogElement.prototype.showModal = undefined')
      await page.locator(OPEN_SHARE).click()
      expect(await page.locator('[role="status"]:text-is("请用支持海报预览的新版浏览器打开。")').count()).toBe(1)
      expect(await page.evaluate('document.documentElement.classList.contains("share-preview-open")')).toBe(false)
    } finally {
      await browser.close()
    }
  }, TIMEOUT)

  it('数据集目录可以打开，规划中没有下载，CSV 能取到，分享和指标页还在', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
      const problems = trackPage(page)
      const catalog = await page.goto(`${SITE}/datasets/`, { waitUntil: 'networkidle', timeout: TIMEOUT })
      expect(catalog?.status()).toBe(200)
      expect(await page.locator('h1').innerText()).toContain('Signal Open Data')
      const plannedLinks = (await page.evaluate(`
        [...document.querySelectorAll('article')]
          .filter((article) => article.innerText.includes('规划中'))
          .flatMap((article) => [...article.querySelectorAll('a')]).length
      `)) as number
      expect(plannedLinks).toBe(0)
      await page.locator('a[href*="/datasets/dwd_btc_daily"]').first().click({ timeout: TIMEOUT })
      await page.waitForURL(`**/datasets/dwd_btc_daily/**`, { timeout: TIMEOUT })
      expect(problems).toEqual([])

      const pending = page.waitForEvent('download', { timeout: TIMEOUT })
      await page.locator('a[href$="full.csv"]').click({ timeout: TIMEOUT })
      const download = await pending
      expect(download.suggestedFilename()).toBe('full.csv')
      const csvFile = join(tmpdir(), `dwd-btc-daily-${Date.now()}.csv`)
      await download.saveAs(csvFile)
      expect(readFileSync(csvFile, 'utf8').startsWith('dt,price_usd,')).toBe(true)
      rmSync(csvFile, { force: true })

      const parquetPending = page.waitForEvent('download', { timeout: TIMEOUT })
      await page.locator('a[href$="full.parquet"]').click({ timeout: TIMEOUT })
      const parquetDownload = await parquetPending
      expect(parquetDownload.suggestedFilename()).toBe('full.parquet')
      const parquetFile = join(tmpdir(), `dwd-btc-daily-${Date.now()}.parquet`)
      await parquetDownload.saveAs(parquetFile)
      const parquetBytes = readFileSync(parquetFile)
      expect(parquetBytes.subarray(0, 4).toString()).toBe('PAR1')
      expect(parquetBytes.subarray(-4).toString()).toBe('PAR1')
      const footerSize = parquetBytes.readUInt32LE(parquetBytes.length - 8)
      expect(footerSize).toBeGreaterThan(0)
      expect(footerSize).toBeLessThan(parquetBytes.length - 12)
      const manifest = await fetch(`${SITE}/datasets/btc/dwd_btc_daily/manifest.json`)
      expect(manifest.ok).toBe(true)
      const { latest } = await manifest.json() as { latest: { files: { parquet: { bytes: number; sha256: string } } } }
      expect(parquetBytes.length).toBe(latest.files.parquet.bytes)
      expect(createHash('sha256').update(parquetBytes).digest('hex')).toBe(latest.files.parquet.sha256)
      rmSync(parquetFile, { force: true })

      const parquet = (await page.evaluate(
        `fetch(${JSON.stringify(`${BASE_PATH}/datasets/btc/dwd_btc_daily/full.parquet`)}).then(async (res) => ({ status: res.status, type: res.headers.get('content-type'), size: (await res.arrayBuffer()).byteLength }))`,
      )) as { status: number; type: string | null; size: number }
      expect(parquet.status).toBe(200)
      expect(parquet.type?.split(';')[0]?.trim().toLowerCase()).toMatch(/^application\/(?:vnd\.apache\.parquet|x-parquet|parquet|octet-stream)$/)
      expect(parquet.size).toBe(parquetBytes.length)

      const narrow = await browser.newPage({ viewport: { width: 375, height: 800 } })
      await narrow.goto(`${SITE}/datasets/`, { waitUntil: 'networkidle', timeout: TIMEOUT })
      const overflow = (await narrow.evaluate(
        `document.documentElement.scrollWidth > document.documentElement.clientWidth + 1`,
      )) as boolean
      expect(overflow).toBe(false)
      await narrow.goto(`${SITE}/datasets/dwd_btc_daily/`, { waitUntil: 'networkidle', timeout: TIMEOUT })
      const detailOverflow = (await narrow.evaluate(
        `document.documentElement.scrollWidth > document.documentElement.clientWidth + 1`,
      )) as boolean
      expect(detailOverflow).toBe(false)
      await narrow.close()

      const home = await openHome(browser)
      expect(await home.locator('a[href*="/datasets"]').count()).toBeGreaterThan(0)
      expect(await home.locator('button[data-share-kind="home"]').count()).toBe(1)
      const metric = await browser.newPage({ viewport: { width: 1366, height: 768 } })
      await metric.goto(`${SITE}/metrics/price/`, { waitUntil: 'networkidle', timeout: TIMEOUT })
      expect(await metric.locator('button[data-share-kind="metric"]').count()).toBe(1)
      await metric.close()
      await home.close()
    } finally {
      await browser.close()
    }
  }, 180_000)

  it('canonical 指向带子路径的规范地址', async () => {
    const browser = await launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
      await page.goto(`${SITE}/`, { waitUntil: 'networkidle', timeout: TIMEOUT })
      const canonical = (await page.evaluate(
        `document.querySelector('link[rel="canonical"]')?.getAttribute('href') || ''`,
      )) as string
      expect(canonical).toContain(`${BASE_PATH}/`)
    } finally {
      await browser.close()
    }
  }, TIMEOUT)
})
