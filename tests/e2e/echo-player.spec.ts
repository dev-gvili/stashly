import '@dotenvx/dotenvx/config'
import { readFile, writeFile } from 'node:fs/promises'
import type { Download, Locator, Page, TestInfo } from '@playwright/test'
import { test, expect } from './fixtures'
import { TEST_USER_ID } from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'
import { muxOggOpus } from '../../app/utils/ogg-opus'

/**
 * Echo's player card on a document: it can be put away, it stays off the
 * stage's own toolbar, it keeps one height, and the end of the document can
 * still be read.
 *
 * The file is a real upload and the narration is saved through the route Echo
 * uses (`/api/narration/:itemId?intent=presign`, then the two PUTs). The audio
 * is silent Opus: CI has no WebGPU to run the voice model.
 */

const SHORT = 'A short line.'
const LONG = `A long sentence ${'that keeps going and going '.repeat(14)}until it ends.`
const LAST = 'This is the very last line of the document.'

const SEGMENTS = [
  { text: SHORT, start: 0, end: 20 },
  { text: LONG, start: 20, end: 40 },
  { text: LAST, start: 40, end: 60 },
]

/** 20 ms of silence, as Opus encodes it. */
const SILENT_PACKET = { data: new Uint8Array([0xf8, 0xff, 0xfe]), samples: 960 }

function silentOgg(seconds: number) {
  const packets = Array.from({ length: seconds * 50 }, () => SILENT_PACKET)
  return muxOggOpus(packets, { inputSampleRate: 48_000, preSkip: 312 })
}

const markdown = [
  '# Echo player',
  '',
  SHORT,
  '',
  LONG,
  '',
  '## Filler',
  '',
  ...Array.from({ length: 40 }, (_, i) => [`Filler paragraph ${i + 1}.`, '']).flat(),
  LAST,
  '',
].join('\n')

/** A one-page PDF, with the cross-reference offsets PDF.js expects. */
function onePagePdf(): string {
  const stream = 'BT /F1 18 Tf 72 720 Td (Echo player) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const offset = pdf.length
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return pdf
}

type Upload = { name: string; type: string; content: string }

/** Uploads `files` into a fresh folder and saves a narration for each. */
async function uploadNarrated(page: Page, testInfo: TestInfo, files: Upload[]) {
  const upload = new UploadPage(page)
  const folderId = await createEmptyFolder(page, `e2e-echo-${Date.now().toString(36)}`)
  await upload.gotoFolder(TEST_USER_ID, folderId)

  const local = await Promise.all(
    files.map(async ({ name, type, content }) => {
      const path = testInfo.outputPath(name)
      await writeFile(path, content)
      return { path, name, type }
    })
  )
  await upload.dropFilesFromDisk(local)
  for (const { name } of files) await upload.waitForItemCreated(name)

  // The app module reads its credentials when it loads, after dotenv ran.
  const { prisma } = await import('../../app/.server/db')
  const ids: string[] = []
  for (const { name } of files) {
    const item = await (prisma as unknown as PrismaClient).item.findFirst({
      where: { name, ownerId: TEST_USER_ID },
      select: { id: true },
    })
    expect(item, 'the uploaded file has no item row').toBeTruthy()
    await saveNarration(page, item!.id)
    ids.push(item!.id)
  }
  return { folderId, ids }
}

async function saveNarration(page: Page, itemId: string) {
  const presign = await page.request.get(
    `/api/narration/${encodeURIComponent(itemId)}?intent=presign`
  )
  expect(presign.ok(), `presign answered ${presign.status()}`).toBe(true)
  const { audioUploadUrl, metaUploadUrl } = (await presign.json()) as {
    audioUploadUrl: string
    metaUploadUrl: string
  }
  const put = async (url: string, body: BodyInit, type: string) => {
    const res = await fetch(url, { method: 'PUT', body, headers: { 'Content-Type': type } })
    expect(res.ok, `PUT answered ${res.status}`).toBe(true)
  }
  await put(audioUploadUrl, silentOgg(60), 'audio/ogg')
  await put(
    metaUploadUrl,
    JSON.stringify({
      version: 1,
      lang: 'en',
      voice: 'noa',
      model: 'e2e-silence@0',
      duration: 60,
      segments: SEGMENTS,
      createdAt: new Date().toISOString(),
    }),
    'application/json'
  )
}

const uniqueName = (ext: string) => `echo-player-${Date.now().toString(36)}.${ext}`

async function openFile(page: Page, folderId: string, itemId: string) {
  await page.goto(`/${TEST_USER_ID}/stash/folders/${folderId}/files/${itemId}`)
  const card = page.getByRole('region', { name: 'Narration' })
  await expect(card).toBeVisible({ timeout: 20_000 })
  return card
}

/** Uploads `content`, saves a narration for it and opens its page. */
async function openNarratedFile(
  page: Page,
  testInfo: TestInfo,
  file: { ext: string; type: string; content: string }
) {
  const { folderId, ids } = await uploadNarrated(page, testInfo, [
    { ...file, name: uniqueName(file.ext) },
  ])
  return openFile(page, folderId, ids[0])
}

async function box(locator: Locator) {
  const b = await locator.boundingBox()
  if (!b) throw new Error('element has no box')
  return { ...b, right: b.x + b.width, bottom: b.y + b.height }
}

async function expectApart(a: Locator, b: Locator, what: string) {
  const [p, q] = [await box(a), await box(b)]
  const overlap = p.x < q.right && q.x < p.right && p.y < q.bottom && q.y < p.bottom
  expect.soft(overlap, `${what}: ${JSON.stringify({ card: p, toolbar: q })}`).toBe(false)
}

const seek = (card: Locator, seconds: number) =>
  card
    .page()
    .locator('audio')
    .evaluate((el, s) => {
      ;(el as HTMLAudioElement).currentTime = s
    }, seconds)

test.describe("Echo's player card", () => {
  test.describe.configure({ timeout: 120_000 })

  test('on Markdown it keeps one height, stays off the toolbar and leaves the end readable', async ({
    page,
  }, testInfo) => {
    const card = await openNarratedFile(page, testInfo, {
      ext: 'md',
      type: 'text/markdown',
      content: markdown,
    })
    const toolbar = page.getByText(/^\d+ headings$/).locator('..')

    await seek(card, 5)
    await expect(card.getByText(SHORT)).toBeVisible()
    const short = (await box(card)).height
    await seek(card, 25)
    await expect(card.getByText(/^A long sentence/)).toBeVisible()
    expect.soft((await box(card)).height, 'card height with a long sentence').toBe(short)

    await expectApart(card, toolbar, 'desktop')

    await page
      .locator('[data-slot="scroll-area-viewport"]')
      .filter({ has: page.locator('article.markdown-stage') })
      .last()
      .evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }))
    const last = await box(page.locator('article.markdown-stage').getByText(LAST))
    expect.soft(last.bottom, 'the last line ends above the card').toBeLessThanOrEqual((await box(card)).y)

    await page.setViewportSize({ width: 390, height: 844 })
    await expectApart(card, toolbar, 'phone')
    expect.soft((await box(card)).bottom, 'card inside the phone screen').toBeLessThanOrEqual(844 - 8)
  })

  test('it can be minimized and brought back while the audio plays on', async ({
    page,
  }, testInfo) => {
    const card = await openNarratedFile(page, testInfo, {
      ext: 'md',
      type: 'text/markdown',
      content: markdown,
    })
    const audio = page.locator('audio')
    const time = () => audio.evaluate((el) => (el as HTMLAudioElement).currentTime)

    await card.getByRole('button', { name: 'Play', exact: true }).click()
    await expect.poll(time).toBeGreaterThan(0)

    await card.getByRole('button', { name: 'Minimize player' }).click()
    await expect(card).toHaveCount(0)
    const reopen = page.getByRole('button', { name: 'Show narration player' })
    await expect(reopen).toBeVisible()
    const atMinimize = await time()
    await expect.poll(time).toBeGreaterThan(atMinimize + 0.5)

    await reopen.click()
    await expect(card).toBeVisible()
    await expect(card.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  })

  test('a saved narration downloads under the document’s name and leaves the page open', async ({
    page,
  }, testInfo) => {
    const name = `דוח ${uniqueName('md')}`
    const { folderId, ids } = await uploadNarrated(page, testInfo, [
      { name, type: 'text/markdown', content: markdown },
    ])
    const card = await openFile(page, folderId, ids[0])
    const url = page.url()

    // The link opens in a new tab, which the download may belong to.
    const downloads: Download[] = []
    page.on('download', (d) => downloads.push(d))
    page.context().on('page', (tab) => tab.on('download', (d) => downloads.push(d)))
    await card.getByText('Download for offline').click()
    await expect.poll(() => downloads.length, { message: 'downloads started', timeout: 15_000 }).toBe(1)
    const [download] = downloads
    expect(download.suggestedFilename()).toBe(`${name.replace(/\.md$/, '')} (narration).ogg`)
    expect((await readFile(await download.path())).equals(silentOgg(60))).toBe(true)
    expect(page.url()).toBe(url)
    await expect(card).toBeVisible()
  })

  test('a file reached from a minimized one shows its player open', async ({ page }, testInfo) => {
    const next = uniqueName('next.md')
    const { folderId, ids } = await uploadNarrated(page, testInfo, [
      { name: uniqueName('md'), type: 'text/markdown', content: `# First

[Go on](./${next})
` },
      { name: next, type: 'text/markdown', content: markdown },
    ])
    const card = await openFile(page, folderId, ids[0])
    await card.getByRole('button', { name: 'Minimize player' }).click()

    // A relative link is a client-side navigation: the file page stays mounted.
    await page.getByRole('link', { name: 'Go on' }).click()
    await expect(page).toHaveURL(new RegExp(`/files/${next}`))
    await expect(page.locator('article.markdown-stage').getByRole('heading', { name: 'Echo player' })).toBeVisible({ timeout: 20_000 })
    await expect(card).toBeVisible()
  })

  test('on a PDF it stays off the page toolbar', async ({ page }, testInfo) => {
    const card = await openNarratedFile(page, testInfo, {
      ext: 'pdf',
      type: 'application/pdf',
      content: onePagePdf(),
    })
    const toolbar = page.getByRole('button', { name: 'Zoom in' }).locator('..')
    await expect(toolbar).toBeVisible({ timeout: 20_000 })

    await expectApart(card, toolbar, 'desktop')
    await page.setViewportSize({ width: 390, height: 844 })
    await expectApart(card, toolbar, 'phone')

    // A phone on its side: the Minimize button must stay below the 56 px app header.
    await page.setViewportSize({ width: 800, height: 360 })
    const minimize = await box(card.getByRole('button', { name: 'Minimize player' }))
    expect.soft(minimize.y, 'Minimize button on a short screen').toBeGreaterThanOrEqual(56)
  })
})
