/**
 * Visual snapshots: each target at 375, 390 and 1440 px, light and dark.
 *
 * Baselines are the Linux ones CI renders (`*-linux.png`, tracked). Windows or
 * macOS images are local only (git-ignored): generate them from unchanged code
 * with `--update-snapshots`, then rerun after a change to see the difference.
 */
import '@dotenvx/dotenvx/config'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../../app/prisma/client'
import { crc32 } from '../../app/utils/zip'
import { UploadPage } from './pages/upload.page'
import { resetVisualOpenedAt, VISUAL, VISUAL_EMPTY } from './helpers/visual-seed'

const SIZES = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]
const SCHEMES = ['light', 'dark'] as const

/** A flat colour, so a tile's corners stand out against the page. */
function solidPng(rgb: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(64, 0)
  header.writeUInt32BE(64, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.from([0, ...Array.from({ length: 64 }, () => rgb).flat()])
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: 64 }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
const PICTURE = solidPng([70, 110, 190])

/** Everything that would differ between runs or reach another server. */
async function isolate(context: BrowserContext) {
  await context.route(
    (url) => url.hostname !== 'localhost',
    (route) =>
      route.request().resourceType() === 'image' || /e2e-visual/.test(route.request().url())
        ? route.fulfill({ contentType: 'image/png', body: PICTURE, headers: { 'access-control-allow-origin': '*' } })
        : // Model downloads and analytics.
          route.abort()
  )
}

async function open(
  context: BrowserContext,
  url: string,
  scheme: (typeof SCHEMES)[number],
  size: (typeof SIZES)[number],
  rewritesUrl: boolean
) {
  const page = await context.newPage()
  await page.setViewportSize(size)
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
  await page.goto(url)
  // The sidebar inset and the page inside it are both `main`.
  await expect(page.locator('main').first()).toBeVisible({ timeout: 20_000 })
  await page.waitForLoadState('load')
  // The server renders a page that React then changes (the file page opens its
  // panel): never shoot before React has attached to the page's own content.
  // Any element of it: an empty page has no button to look for.
  await page.waitForFunction(
    () => [...document.querySelectorAll('main main *')].some((el) => Object.keys(el).some((k) => k.startsWith('__react'))),
    undefined,
    { timeout: 20_000 }
  )
  // After hydration the layout menu writes `?layout=` into a URL without one,
  // and the page renders again: the empty states move 8px. A shot taken before
  // that differs from one taken after, so wait for the rewrite.
  if (rewritesUrl) {
    await expect(page).toHaveURL(/[?&]layout=/, { timeout: 20_000 })
  }
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  return page
}

/** Every image on screen has painted, and the fonts are in. */
async function settled(page: Page) {
  await page.waitForFunction(
    () =>
      document.fonts.status === 'loaded' &&
      [...document.images].every((img) => {
        const box = img.getBoundingClientRect()
        const onScreen = box.width > 0 && box.top < innerHeight && box.bottom > 0
        return !onScreen || (img.complete && img.naturalWidth > 0)
      }),
    undefined,
    { timeout: 20_000 }
  )
}

const stash = (userId: string, rest = '') => `/${userId}/stash${rest}`
const full = VISUAL.userId
const empty = VISUAL_EMPTY.userId

type Target = {
  name: string
  who: typeof VISUAL | typeof VISUAL_EMPTY
  url: string
  /** Brings the page to the state and returns what to shoot; the page if nothing. */
  prepare: (page: Page) => Promise<ReturnType<Page['locator']> | void>
  /** False for the file page, which has no layout menu. */
  rewritesUrl?: boolean
}

/**
 * Text that moves with the calendar is made invisible, not masked: a mask is as
 * wide as the text, so its edge would move from one day to the next, and it
 * paints over whatever is on top (the search dialog).
 */
const hide = (locator: ReturnType<Page['locator']>) => locator.evaluate((el: HTMLElement) => (el.style.visibility = 'hidden'))

/** Home's greeting line prints the time of day and today's date. */
const greeting = (page: Page) => page.getByText(/^Good (morning|afternoon|evening) ·/)

const heading = (text: string) => async (page: Page) => {
  await expect(page.locator('main main').getByText(text).first()).toBeVisible({ timeout: 20_000 })
}

const TARGETS: Target[] = [
  {
    name: 'home',
    who: VISUAL,
    url: stash(full),
    prepare: async (page) => {
      await heading('Report')(page)
      await hide(greeting(page))
    },
  },
  {
    name: 'search',
    who: VISUAL,
    url: stash(full, '/search?query=Report&searchMode=fuzzy'),
    prepare: heading('Report cover.png'),
  },
  {
    name: 'search-dialog',
    who: VISUAL,
    url: stash(full),
    prepare: async (page) => {
      await hide(greeting(page))
      const dialog = page.getByRole('dialog', { name: 'Search' })
      // A key press before hydration does nothing: retry until the dialog shows.
      await expect(async () => {
        if (!(await dialog.isVisible())) await page.keyboard.press('Control+k')
        await expect(dialog).toBeVisible({ timeout: 1000 })
      }).toPass({ timeout: 20_000 })
    },
  },
  { name: 'gallery', who: VISUAL, url: stash(full, '/images'), prepare: (page) => expect(page.locator('main img').first()).toBeVisible({ timeout: 20_000 }) },
  {
    name: 'viewer',
    who: VISUAL,
    url: stash(full, `/folders/${VISUAL.rootId}/files/${VISUAL.imageId}`),
    rewritesUrl: false,
    prepare: async (page) => {
      await expect(page.getByRole('img', { name: 'Report cover.png' })).toBeVisible({ timeout: 20_000 })
      // The panel is open on a wide screen. Its timeline prints when the file
      // was last opened, which the load itself may or may not have stamped yet.
      if (page.viewportSize()!.width < 1000) return
      const timeline = page.getByText('Timeline', { exact: true })
      await expect(timeline).toBeVisible({ timeout: 20_000 })
      for (const label of ['Modified', 'Last opened']) {
        await hide(page.getByText(label, { exact: true }).locator('..'))
      }
    },
  },
  { name: 'favorites-empty', who: VISUAL_EMPTY, url: stash(empty, '/favorites'), prepare: heading('No favorites yet') },
  { name: 'pinned-empty', who: VISUAL_EMPTY, url: stash(empty, '/pinned'), prepare: heading('No pins yet') },
  { name: 'shares-empty', who: VISUAL_EMPTY, url: stash(empty, '/shares'), prepare: heading('Nothing shared with you yet') },
  {
    name: 'toolbar',
    who: VISUAL,
    url: stash(full, '/all'),
    prepare: async (page) => {
      await heading('Report cover.png')(page)
      return page.locator('main nav').first()
    },
  },
  {
    name: 'upload-stats',
    who: VISUAL,
    url: stash(full),
    prepare: async (page) => {
      // One file is refused and two never get an answer, so the counts hold
      // still and no byte leaves the browser.
      await page.route('**/api/s3/upload', (route) =>
        route.request().postData()?.includes('refused.bin')
          ? route.fulfill({ status: 400, json: { error: 'Refused by the test' } })
          : undefined
      )
      await new UploadPage(page).dropFiles(
        ['refused.bin', 'held-a.bin', 'held-b.bin'].map((name) => ({ name, sizeBytes: 1024, type: 'application/octet-stream' }))
      )
      const bar = page.getByRole('progressbar', { name: 'Files uploaded' })
      await expect(bar.locator('..').getByText('Failed').locator('..')).toContainText('1', { timeout: 20_000 })
      return bar.locator('..')
    },
  },
]

let prisma: PrismaClient
test.beforeAll(() => {
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
})
test.afterAll(() => prisma.$disconnect())

for (const target of TARGETS) {
  for (const size of SIZES) {
    test(`visual: ${target.name} at ${size.width}px`, async ({ browser }) => {
      for (const scheme of SCHEMES) {
        await resetVisualOpenedAt(prisma)
        const context = await browser.newContext({
          storageState: path.join(process.cwd(), 'tests/e2e/.auth', target.who.session),
          locale: 'en-US',
          timezoneId: 'UTC',
        })
        await isolate(context)
        const page = await open(context, target.url, scheme, size, target.rewritesUrl ?? true)
        const element = await target.prepare(page)
        await settled(page)
        await expect.soft(element ?? page).toHaveScreenshot(`${target.name}-${size.width}-${scheme}.png`)
        await context.close()
      }
    })
  }
}
