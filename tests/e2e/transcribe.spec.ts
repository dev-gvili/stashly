import '@dotenvx/dotenvx/config'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { OTHER_SHARED_ID, TEST_USER_ID } from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { formatClock } from '../../app/utils/formaters'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/**
 * Transcribe with the real model on real recordings: nothing shows without
 * the developer switch, and with it the button writes a stored file's speech
 * and saves it as search passages, while the page stays free. TinyASR runs on
 * the processor, so this is the same code a person's browser runs. A fresh
 * browser downloads 44 MB from Hugging Face.
 *
 * How many words are right is measured in `docs/measurements/tinyasr-bench/`.
 * The page doesn't show the text yet, so what was saved is read from the
 * database and through search.
 */

const run = Date.now().toString(36)
const NAME = `transcribe-${run}.ogg`
const ENGLISH_NAME = `transcribe-en-${run}.ogg`
const CLIPS = path.join(process.cwd(), 'tests/e2e/transcribe/clips')
const SAID = JSON.parse(
  readFileSync(path.join(CLIPS, 'clips.json'), 'utf8')
) as Record<'he' | 'en', { seconds: number; text: string }>
/** Download, decode and about a minute of speech on a slow runner. */
const RUN_TIMEOUT = 240_000

let fileUrl: string
let englishUrl: string
let folderId: string | undefined

const db = async () =>
  (await import('../../app/.server/db')).prisma as unknown as PrismaClient
const idIn = (url: string) => url.split('/').at(-1)!

async function itemIdByName(name: string): Promise<string> {
  const item = await (
    await db()
  ).item.findFirst({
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

const WORKING =
  /^(Listening…|Loading model…|Writing… \d+:\d\d done|Downloading · .*)$/
const DONE = /^\d+ words through \d+:\d\d, saved$/

/** Opens the file with the developer switch on and starts Transcribe. */
async function start(page: Page, url: string) {
  await page.addInitScript(() => localStorage.setItem('stashly:speech', 'on'))
  await page.goto(url)
  const button = await showInPanel(page, 'Transcribe')
  const done = page.getByText(DONE)
  // A click before hydration does nothing: retry until the run has started.
  await expect(async () => {
    await button.click({ timeout: 2_000 })
    await expect(page.getByText(WORKING).or(done).first()).toBeVisible({
      timeout: 3_000,
    })
  }).toPass({ timeout: 20_000 })
  return done
}

/** What is saved for a recording, in order, with its whole text. */
async function saved(itemId: string) {
  const prisma = await db()
  const [passages, search, artifact] = await Promise.all([
    prisma.searchChunk.findMany({
      where: { itemId },
      orderBy: { ord: 'asc' },
      select: {
        id: true,
        content: true,
        charStart: true,
        charEnd: true,
        tStart: true,
        tEnd: true,
      },
    }),
    prisma.search.findUnique({ where: { itemId }, select: { content: true } }),
    prisma.derivedArtifact.findFirst({
      where: { itemId, featureId: 'transcribe' },
      select: { status: true },
    }),
  ])
  return { passages, text: search?.content ?? '', status: artifact?.status }
}

const wordsOf = (text: string) =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** Every run of four words that comes more than once. */
function repeated(text: string): string[] {
  const words = wordsOf(text)
  const seen = new Set<string>()
  return words.flatMap((_, at) => {
    const four = words.slice(at, at + 4).join(' ')
    if (at + 4 > words.length) return []
    if (seen.has(four)) return [four]
    seen.add(four)
    return []
  })
}

/** The saved text is the clip's, once, in order, with seconds that fit it. */
function expectWhole(
  { passages, text, status }: Awaited<ReturnType<typeof saved>>,
  clip: 'he' | 'en'
) {
  expect(status).toBe('complete')
  expect(text).toBe(passages.map(({ content }) => content).join(' '))
  for (const { content, charStart, charEnd } of passages)
    expect(text.slice(charStart, charEnd)).toBe(content)

  let before = 0
  for (const { tStart, tEnd } of passages) {
    expect(tStart!).toBeGreaterThanOrEqual(before)
    expect(tEnd!).toBeGreaterThan(tStart!)
    expect(tEnd! - tStart!).toBeLessThanOrEqual(31)
    before = tEnd!
  }
  expect(passages[0]!.tStart!).toBeLessThan(2)
  expect(before).toBeGreaterThan(SAID[clip].seconds - 4)
  expect(before).toBeLessThanOrEqual(SAID[clip].seconds + 0.5)

  // Nothing doubled, and nearly every word that was said is there.
  expect(repeated(text)).toEqual([])
  const written = new Set(wordsOf(text))
  const said = wordsOf(SAID[clip].text)
  const found = said.filter((word) => written.has(word)).length / said.length
  console.log(
    `[transcribe] ${clip}: ${passages.length} passages, ${Math.round(found * 100)}% of the words said are in the text`
  )
  expect(found).toBeGreaterThan(0.75)
}

/**
 * Where a word is said, from its place in what was read aloud: an estimate of
 * its own, good to a few seconds.
 */
const saidAt = (clip: 'he' | 'en', word: string) =>
  (SAID[clip].text.indexOf(word) / SAID[clip].text.length) * SAID[clip].seconds

test.describe.serial('Transcribe', () => {
  test.setTimeout(6 * 60_000)

  test('stays hidden without the developer switch', async ({ page }) => {
    folderId = await createEmptyFolder(page, `e2e-transcribe-${run}`)
    const upload = new UploadPage(page)
    await upload.gotoFolder(TEST_USER_ID, folderId)
    await upload.dropFilesFromDisk([
      { path: path.join(CLIPS, 'he.ogg'), name: NAME, type: 'audio/ogg' },
      {
        path: path.join(CLIPS, 'en.ogg'),
        name: ENGLISH_NAME,
        type: 'audio/ogg',
      },
    ])
    await upload.waitForItemCreated(NAME)
    await upload.waitForItemCreated(ENGLISH_NAME)
    const files = `/${TEST_USER_ID}/stash/folders/${folderId}/files/`
    fileUrl = files + (await itemIdByName(NAME))
    englishUrl = files + (await itemIdByName(ENGLISH_NAME))
    await page.goto(fileUrl)
    await showInPanel(page, 'Index sounds')
    await expect(
      page.getByRole('button', { name: 'Transcribe', exact: true })
    ).toHaveCount(0)
  })

  test('writes and saves the speech of a stored file and never holds the page up', async ({
    page,
  }) => {
    test.skip(!fileUrl, 'needs the file from the first test')
    const done = await start(page, fileUrl)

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
    expect(longest).toBeLessThan(200)
    const whole = await saved(idIn(fileUrl))
    expectWhole(whole, 'he')
    // The time beside the count is the last saved word's.
    expect(at).toBe(`${formatClock(whole.passages.at(-1)!.tEnd!)},`)
  })

  test('says a written file is written, and changes nothing', async ({
    page,
  }) => {
    test.skip(!fileUrl, 'needs the file from the first test')
    const before = await saved(idIn(fileUrl))
    test.skip(before.status !== 'complete', 'needs the text of the test before')
    const models: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('huggingface.co')) models.push(request.url())
    })
    await expect(await start(page, fileUrl)).toBeVisible({ timeout: 10_000 })
    expect(await saved(idIn(fileUrl))).toEqual(before)
    expect(models.filter((url) => url.includes('TinyASR'))).toEqual([])
  })

  test('goes on where a closed tab stopped, with nothing lost or doubled', async ({
    page,
  }) => {
    test.skip(!englishUrl, 'needs the file from the first test')
    const id = idIn(englishUrl)
    await start(page, englishUrl)
    // The first half minute is saved before the page says it is done.
    await expect(page.getByText(/^Writing… \d+:\d\d done$/)).toBeVisible({
      timeout: RUN_TIMEOUT,
    })
    const context = page.context()
    await page.close()
    const half = await saved(id)
    expect(half.status).toBe('partial')
    expect(half.passages.length).toBeGreaterThan(0)
    expect(half.passages.at(-1)!.tEnd!).toBeLessThan(50)

    const again = await context.newPage()
    const done = await start(again, englishUrl)
    await expect(done).toBeVisible({ timeout: RUN_TIMEOUT })
    const whole = await saved(id)
    expect(whole.passages.slice(0, half.passages.length)).toEqual(half.passages)
    expect(whole.passages.length).toBeGreaterThan(half.passages.length)
    expectWhole(whole, 'en')
    // The words the page counts are the ones in the text.
    const count = Number((await done.textContent())!.split(' ')[0])
    expect(Math.abs(count - whole.text.split(/\s+/).length)).toBeLessThan(4)
  })

  test('search finds a spoken word and opens the recording just before it', async ({
    page,
  }) => {
    test.skip(!fileUrl, 'needs the files from the first test')
    for (const [name, clip, word] of [
      [NAME, 'he', 'הטיבטי'],
      [ENGLISH_NAME, 'en', 'Auckland'],
    ] as const) {
      await page.goto(
        `/${TEST_USER_ID}/stash/search?query=${encodeURIComponent(word)}&searchMode=fuzzy&in=${encodeURIComponent(`folder:${folderId}`)}`
      )
      const card = page
        .locator('[data-slot="item-card"]')
        .filter({ hasText: name.replace('.ogg', '') })
      await expect(card).toBeVisible({ timeout: 30_000 })
      await expect(card).toContainText(word)
      await card.click()
      await expect(page).toHaveURL(/\/files\/[^?]+\?(.*&)?t=\d/)
      const at = Number(new URL(page.url()).searchParams.get('t'))
      console.log(
        `[transcribe] "${word}" opens at ${at} s, said at about ${saidAt(clip, word).toFixed(0)} s`
      )
      expect(at).toBeGreaterThan(saidAt(clip, word) - 12)
      expect(at).toBeLessThan(saidAt(clip, word) + 5)
      await expect
        .poll(
          () =>
            page
              .locator('audio')
              .first()
              .evaluate((el) => (el as HTMLAudioElement).currentTime),
          { timeout: 15_000 }
        )
        .toBeCloseTo(at, 0)
    }
  })

  test('refuses to save text for someone who can only read the file', async ({
    page,
  }) => {
    const answer = await page.request.post('/api/items', {
      form: {
        intent: 'save_speech',
        itemId: OTHER_SHARED_ID,
        passages: JSON.stringify([{ content: 'Not mine', tStart: 0, tEnd: 1 }]),
        done: 'true',
        madeBy: JSON.stringify({ schemaVersion: 1, models: [] }),
      },
    })
    expect(answer.status()).toBe(403)
    expect(await saved(OTHER_SHARED_ID)).toEqual({
      passages: [],
      text: '',
      status: undefined,
    })
  })

  test('a deleted recording takes its text with it', async ({ page }) => {
    test.skip(!englishUrl, 'needs the file from the first test')
    const id = idIn(englishUrl)
    expect((await saved(id)).passages.length).toBeGreaterThan(0)
    for (const intent of ['trash_item', 'delete_item']) {
      const answer = await page.request.post('/api/items', {
        form: { intent, selectedItem: id },
      })
      expect(answer.ok(), `${intent} answered ${answer.status()}`).toBe(true)
    }
    await expect
      .poll(async () => saved(id), { timeout: 15_000 })
      .toEqual({ passages: [], text: '', status: undefined })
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
