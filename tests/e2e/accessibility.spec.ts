import '@dotenvx/dotenvx/config'
import path from 'node:path'
import type { Page, TestInfo } from '@playwright/test'
import { test, expect } from './fixtures'
import { E2E_ITEM_C_ID, E2E_ROOT_FOLDER_ID, TEST_USER_ID } from './constants'
import { VISUAL_EMPTY } from './helpers/visual-seed'

/**
 * What a finger, tired eyes and a screen reader need (docs/ui-debt.md, items
 * 14, 25 and 27): controls big enough to press, text dark enough to read, and
 * one main area with one heading on every page.
 */

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }

/** The signed-in user of this worker, for a browser context of the test's own. */
const session = ({ parallelIndex: i }: TestInfo) =>
  path.join(process.cwd(), 'tests/e2e/.auth', i === 0 ? 'session.json' : `session-${i}.json`)

const at = (rest: string) => `/${TEST_USER_ID}${rest}`

/** How far a press may land from each control's middle and still count, in px. */
const pressAreas = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const reach = (el: Element, x: number, y: number, dx: number, dy: number) => {
      let n = 0
      while (n < 60) {
        const hit = document.elementFromPoint(x + dx * (n + 1), y + dy * (n + 1))
        if (!hit || !el.contains(hit)) break
        n++
      }
      return n
    }
    return [...document.querySelectorAll(selector)].flatMap((el) => {
      const r = el.getBoundingClientRect()
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2]
      const top = document.elementFromPoint(x, y)
      // Not one the screen's edge cuts.
      const onScreen = y >= 22 && y <= innerHeight - 22
      if (r.width === 0 || !onScreen || !top || !el.contains(top)) return []
      return [
        {
          name: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '',
          drawn: Math.round(r.height),
          height: reach(el, x, y, 0, 1) + reach(el, x, y, 0, -1) + 1,
          width: reach(el, x, y, 1, 0) + reach(el, x, y, -1, 0) + 1,
        },
      ]
    })
  }, selector)

test('on a touch screen, small controls take a 44px press and are drawn as before', async ({ browser }, info) => {
  const context = await browser.newContext({ ...PHONE, storageState: session(info) })
  const page = await context.newPage()

  await page.goto(at(`/stash/folders/${E2E_ROOT_FOLDER_ID}?layout=grid`))
  await expect(page.locator('[data-slot="item-card"]').first()).toBeVisible()
  const header = await pressAreas(page, 'header button')
  expect(header.length).toBeGreaterThan(4)
  for (const control of header) {
    expect(control.height, `${control.name}, up and down`).toBeGreaterThanOrEqual(43)
    expect(control.drawn, `${control.name}, as drawn`).toBe(36)
  }
  // The card's 24px menu button, up to where the card's edge cuts it.
  for (const control of await pressAreas(page, '[aria-label^="Actions for"]')) {
    expect(control.height, control.name).toBeGreaterThanOrEqual(38)
    expect(control.width, control.name).toBeGreaterThanOrEqual(38)
    expect(control.drawn).toBe(24)
  }

  await page.goto(at('/settings/ai'))
  await expect(page.getByRole('switch').first()).toBeVisible()
  for (const control of await pressAreas(page, 'main [role="switch"], main button')) {
    expect(control.height, `${control.name}, up and down`).toBeGreaterThanOrEqual(43)
    expect(control.width, `${control.name}, across`).toBeGreaterThanOrEqual(43)
  }
  await context.close()
})

test('a bigger press area never covers the control beside it', async ({ browser }, info) => {
  const context = await browser.newContext({ ...PHONE, storageState: session(info) })
  const page = await context.newPage()
  for (const url of [
    at(`/stash/folders/${E2E_ROOT_FOLDER_ID}?layout=grid`),
    at(`/stash/folders/${E2E_ROOT_FOLDER_ID}/files/${E2E_ITEM_C_ID}`),
    at('/settings/ai'),
  ]) {
    await page.goto(url)
    await expect(page.locator('header button').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    const covered = await page.evaluate(() => {
      // A card is a link from edge to edge, with its controls on top.
      const controls = 'button, a[href]:not([data-slot="item-card-link"]), [role="switch"], [role="checkbox"]'
      const out: string[] = []
      for (const el of document.querySelectorAll(controls)) {
        const r = el.getBoundingClientRect()
        for (const [fx, fy] of [[0.1, 0.5], [0.9, 0.5], [0.5, 0.1], [0.5, 0.9], [0.5, 0.5]]) {
          const [x, y] = [r.left + r.width * fx, r.top + r.height * fy]
          const hit = document.elementFromPoint(x, y)?.closest(controls)
          if (!hit || hit === el || hit.contains(el) || el.contains(hit)) continue
          const h = hit.getBoundingClientRect()
          // Drawn on top is one thing; reaching over with an invisible box is the bug.
          if (x < h.left || x > h.right || y < h.top || y > h.bottom)
            out.push(`${hit.getAttribute('aria-label')} over ${el.getAttribute('aria-label') ?? el.textContent}`)
        }
      }
      return out
    })
    expect(covered, url).toEqual([])
  }
  await context.close()
})

for (const scheme of ['light', 'dark'] as const) {
  test(`text is readable in ${scheme} mode: 4.5:1, or 3:1 when large`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    for (const url of ['/stash/ai/roadmap', '/stash/demo', '/stash/invitations', '/stash/search?query=E2E&searchMode=fuzzy']) {
      await page.goto(at(url))
      await expect(page.locator('main').first()).toBeVisible()
      await page.waitForLoadState('networkidle')
      const faint = await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 1
        const ink = canvas.getContext('2d', { willReadFrequently: true })!
        const read = (color: string) => {
          ink.clearRect(0, 0, 1, 1)
          ink.fillStyle = color
          ink.fillRect(0, 0, 1, 1)
          const [r, g, b, a] = ink.getImageData(0, 0, 1, 1).data
          return [r, g, b, a / 255]
        }
        const over = (top: number[], under: number[]) =>
          [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1)
        const light = (c: number[]) => {
          const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
          return 0.2126 * r + 0.7152 * g + 0.0722 * b
        }
        const found = new Set<string>()
        const texts = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT)
        while (texts.nextNode()) {
          const el = texts.currentNode.parentElement!
          const text = texts.currentNode.textContent!.trim()
          if (!text || el.closest('[aria-hidden="true"], [disabled], svg, .sr-only')) continue
          if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
          let ground = [255, 255, 255, 1]
          let opacity = 1
          const layers: number[][] = []
          for (let e: Element | null = el; e; e = e.parentElement) {
            layers.unshift(read(getComputedStyle(e).backgroundColor))
            opacity *= Number(getComputedStyle(e).opacity)
          }
          // Mid-fade.
          if (opacity < 1) continue
          for (const layer of layers) ground = over(layer, ground)
          const { color, fontSize, fontWeight } = getComputedStyle(el)
          const [a, b] = [light(over(read(color), ground)), light(ground)].sort((x, y) => y - x)
          const ratio = (a + 0.05) / (b + 0.05)
          const size = parseFloat(fontSize)
          const large = size >= 24 || (size >= 18.66 && Number(fontWeight) >= 700)
          if (ratio < (large ? 3 : 4.5)) found.add(`${ratio.toFixed(2)} ${text.slice(0, 40)}`)
        }
        return [...found]
      })
      expect(faint, url).toEqual([])
    }
  })
}

test('every page has one main area and one heading that names it', async ({ browser }, info) => {
  const pages: Record<string, RegExp> = {
    '/stash': /./,
    '/stash/all': /All files/,
    [`/stash/folders/${E2E_ROOT_FOLDER_ID}`]: /E2E Root/,
    [`/stash/folders/${E2E_ROOT_FOLDER_ID}/files/${E2E_ITEM_C_ID}`]: /./,
    '/stash/images': /Gallery/,
    '/stash/collections': /Collections/,
    '/stash/favorites': /Favorites/,
    '/stash/pinned': /Pinned/,
    '/stash/shares': /Shares/,
    '/stash/invitations': /Invitations/,
    '/stash/search?query=E2E': /Search/,
    '/stash/trash': /Trash/,
    '/stash/storage': /Storage/,
    '/stash/demo': /Local AI demo/,
    '/settings/ai': /Settings/,
  }
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const context = await browser.newContext({ viewport, storageState: session(info) })
    await Promise.all(
      Object.entries(pages).map(async ([url, name]) => {
        const page = await context.newPage()
        await page.goto(at(url))
        const where = `${url} at ${viewport.width}px`
        await expect(page.getByRole('heading', { level: 1 }), where).toHaveText([name], { timeout: 20_000 })
        await expect(page.getByRole('main'), where).toHaveCount(1)
        await page.close()
      })
    )
    await context.close()
  }
})

test('a page with nothing on it still has its heading', async ({ browser }) => {
  const context = await browser.newContext({
    storageState: path.join(process.cwd(), 'tests/e2e/.auth/visual-empty.json'),
  })
  const pages = {
    all: 'All files',
    collections: 'Collections',
    favorites: 'Favorites',
    pinned: 'Pinned',
    shares: 'Shares',
    trash: 'Trash',
  }
  await Promise.all(
    Object.entries(pages).map(async ([url, name]) => {
      const page = await context.newPage()
      await page.goto(`/${VISUAL_EMPTY.userId}/stash/${url}`)
      await expect(page.getByRole('heading', { level: 1 }), url).toHaveText([name], { timeout: 20_000 })
    })
  )
  await context.close()
})
