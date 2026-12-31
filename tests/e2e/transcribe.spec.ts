import '@dotenvx/dotenvx/config'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { TEST_USER_ID } from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/**
 * Transcribe with the real model on a real recording: nothing shows without
 * the developer switch, and with it the button writes a stored file's speech
 * while the page stays free. TinyASR runs on the processor, so this is the
 * same code a person's browser runs. The test's fresh browser downloads 44 MB
 * from Hugging Face.
 *
 * How many words are right is measured in `docs/measurements/tinyasr-bench/`.
 * The page doesn't show the text yet, so here only their number is checked.
 */

const run = Date.now().toString(36)
const NAME = `transcribe-${run}.ogg`
/** Download, decode and about a minute of speech on a slow runner. */
const RUN_TIMEOUT = 240_000

let fileUrl: string
let folderId: string | undefined

async function itemIdByName(name: string): Promise<string> {
  const { prisma } = await import('../../app/.server/db')
  const item = await (prisma as unknown as PrismaClient).item.findFirst({
    where: { name, ownerId: TEST_USER_ID },
    select: { id: true },
  })
  expect(item, `${name} has no item row`).toBeTruthy()
  return item!.id
}

/** The page's open state is remembered, so the panel may start closed. */
async function showInPanel(page: Page, name: string) {
  const button = page.getByRole('button', { name, exact: true })
  await expect(button).toBeAttached({ timeout: 15_000 })
  await expect(async () => {
    const onScreen = await expect(button)
      .toBeInViewport({ timeout: 2_000 })
      .then(
        () => true,
        () => false
      )
    if (!onScreen)
      await page.getByRole('button', { name: 'Toggle Item Panel' }).click()
    await expect(button).toBeInViewport({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  return button
}

test.describe.serial('Transcribe', () => {
  test.setTimeout(6 * 60_000)

  test('stays hidden without the developer switch', async ({ page }) => {
    folderId = await createEmptyFolder(page, `e2e-transcribe-${run}`)
    const upload = new UploadPage(page)
    await upload.gotoFolder(TEST_USER_ID, folderId)
    await upload.dropFilesFromDisk([
      {
        path: path.join(process.cwd(), 'tests/e2e/transcribe/clips/he.ogg'),
        name: NAME,
        type: 'audio/ogg',
      },
    ])
    await upload.waitForItemCreated(NAME)
    fileUrl = `/${TEST_USER_ID}/stash/folders/${folderId}/files/${await itemIdByName(NAME)}`
    await page.goto(fileUrl)
    await showInPanel(page, 'Index sounds')
    await expect(
      page.getByRole('button', { name: 'Transcribe', exact: true })
    ).toHaveCount(0)
  })

  test('writes the speech of a stored file and never holds the page up', async ({
    page,
  }) => {
    test.skip(!fileUrl, 'needs the file from the first test')
    await page.addInitScript(() => localStorage.setItem('stashly:speech', 'on'))
    await page.goto(fileUrl)
    const button = await showInPanel(page, 'Transcribe')
    const working = page.getByText(
      /^(Listening…|Loading model…|Writing… \d+:\d\d done|Downloading · .*)$/
    )
    const done = page.getByText(/^\d+ words through \d+:\d\d, not saved yet$/)
    // A click before hydration does nothing: retry until the run has started.
    await expect(async () => {
      await button.click({ timeout: 2_000 })
      await expect(working.or(done).first()).toBeVisible({ timeout: 3_000 })
    }).toPass({ timeout: 20_000 })

    await page.evaluate(() => {
      const w = window as unknown as { __longest: number }
      w.__longest = 0
      new PerformanceObserver((list) => {
        for (const { duration } of list.getEntries())
          w.__longest = Math.max(w.__longest, duration)
      }).observe({ entryTypes: ['longtask'] })
    })
    await expect(done).toBeVisible({ timeout: RUN_TIMEOUT })
    const longest = await page.evaluate(
      () => (window as unknown as { __longest: number }).__longest
    )
    console.log(
      `[transcribe] ${await done.textContent()}; the page's longest task was ${Math.round(longest)} ms`
    )

    // 137 words are said in 64 s. The model joins or splits a few.
    const [words, , , at] = (await done.textContent())!.split(' ')
    expect(Number(words)).toBeGreaterThan(120)
    expect(Number(words)).toBeLessThan(165)
    expect(at).toBe('1:04,')
    expect(longest).toBeLessThan(200)
  })

  test.afterAll(async ({ browser }, testInfo) => {
    if (!folderId) return
    const index = testInfo.parallelIndex
    const ctx = await browser.newContext({
      storageState: path.join(
        process.cwd(),
        'tests/e2e/.auth',
        index === 0 ? 'session.json' : `session-${index}.json`
      ),
    })
    const trash = await ctx.request.post('/api/items', {
      form: { intent: 'trash_item', selectedItem: folderId },
    })
    expect(trash.ok(), `trash_item answered ${trash.status()}`).toBe(true)
    await ctx.close()
  })
})
