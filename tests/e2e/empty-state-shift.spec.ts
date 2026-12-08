/**
 * An empty page's title must not move once React takes over: the layout menu
 * writes `?layout=grid` after hydration, and the grid that then renders must not
 * push it. A cursor that matches nothing empties the list without touching the
 * test user's favorites or pins.
 */
import path from 'node:path'
import type { Browser } from '@playwright/test'
import { test, expect } from './fixtures'
import { TEST_USER_ID, WORKER_INDEX } from './constants'

const PAGES = [
  { route: 'favorites', title: 'No favorites yet' },
  { route: 'pinned', title: 'No pins yet' },
]
const SIZES = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]
const SCHEMES = ['light', 'dark'] as const

async function titleY(
  browser: Browser,
  url: string,
  title: string,
  options: { viewport: (typeof SIZES)[number]; colorScheme: (typeof SCHEMES)[number] },
  hydrated: boolean
) {
  const context = await browser.newContext({
    ...options,
    // The session of the worker running this, whose user `TEST_USER_ID` is.
    storageState: path.join(process.cwd(), 'tests/e2e/.auth', WORKER_INDEX === 0 ? 'session.json' : `session-${WORKER_INDEX}.json`),
    javaScriptEnabled: hydrated,
  })
  const page = await context.newPage()
  await page.goto(url)
  if (hydrated) await expect(page).toHaveURL(/[?&]layout=/, { timeout: 20_000 })
  const heading = page.getByText(title, { exact: true })
  await expect(heading).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const box = await heading.boundingBox()
  await context.close()
  return box!.y
}

for (const { route, title } of PAGES) {
  test(`empty ${route}: the title stays put through hydration`, async ({ browser }) => {
    test.setTimeout(120_000)
    const url = `/${TEST_USER_ID}/stash/${route}?cursor=item_does_not_exist`
    for (const viewport of SIZES) {
      for (const colorScheme of SCHEMES) {
        const options = { viewport, colorScheme }
        const server = await titleY(browser, url, title, options, false)
        const client = await titleY(browser, url, title, options, true)
        console.log(`${route} ${viewport.width} ${colorScheme}: server y=${server} hydrated y=${client}`)
        expect.soft(client, `${viewport.width}px ${colorScheme}`).toBe(server)
      }
    }
  })
}
