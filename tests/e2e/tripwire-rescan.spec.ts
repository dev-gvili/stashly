import '@dotenvx/dotenvx/config'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { TEST_USER_ID } from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/**
 * The share dialog's rescan: a real PDF (`assets/tripwire/payslip.pdf`, with a
 * text layer) goes in through the real upload flow and is indexed by the
 * browser. With "Scan before sharing" off the dialog saves an exact-checks-only
 * scan. After the switch is turned on in Settings, opening the dialog again
 * scans with the real GLiNER-PII model (downloaded from Hugging Face; WebGPU
 * where the browser has an adapter, WASM otherwise) instead of showing the old
 * stored scan.
 *
 * Side effects: uploads a file into a new folder of the E2E user, downloads the
 * model into the browser context, and leaves the switch off as it found it.
 */
test.describe.configure({ timeout: 300_000 })

const PDF = path.resolve('tests/e2e/assets/tripwire/payslip.pdf')
const STATEMENT = path.resolve('tests/e2e/assets/tripwire/statement.pdf')
const SCAN = path.resolve('tests/e2e/assets/tripwire/scan.pdf')
const runId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

const app = async () => {
  const { prisma } = await import('../../app/.server/db')
  return prisma as unknown as PrismaClient
}

async function setShareScan(page: Page, on: boolean) {
  await page.goto(`/${TEST_USER_ID}/settings/ai`)
  const toggle = page.getByRole('switch', { name: 'Scan before sharing' })
  // Server-rendered: retry until hydration lets the click take effect.
  await expect(async () => {
    if ((await toggle.getAttribute('aria-checked')) !== String(on)) await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', String(on), { timeout: 2000 })
  }).toPass({ timeout: 20_000 })
  // The saved preference, not just the pending switch, so the next page load reads it.
  await page.reload()
  await expect(page.getByRole('switch', { name: 'Scan before sharing' })).toHaveAttribute(
    'aria-checked',
    String(on)
  )
}

async function openShareDialog(page: Page, folderId: string, fileId: string) {
  await page.goto(`/${TEST_USER_ID}/stash/folders/${folderId}/files/${fileId}`)
  await expect(async () => {
    await page.getByRole('button', { name: 'More' }).click()
    await page.getByRole('menuitem', { name: 'Share', exact: true }).click({ timeout: 2000 })
  }).toPass({ timeout: 20_000 })
  return page.getByRole('dialog')
}

async function storedScan(page: Page, itemId: string) {
  const res = await page.request.get(`/api/items?intent=sensitive_scan&itemId=${itemId}`)
  return ((await res.json()) as {
    scan: {
      status: string
      detectorsVersion: number
      modelFile: string | null
      findings: { kind: string; detector: string }[]
    } | null
  }).scan
}

/**
 * Uploads `statement.pdf` through the real upload flow, waits for the browser
 * to index it, then saves `pages` as its text the way the browser's OCR does
 * (`save_ocr_page`, one request per page), so the file has one chunk per page.
 */
async function uploadPagedFile(page: Page, label: string, pages: string[]) {
  const prisma = await app()
  const name = `e2e-${label}-${runId()}.pdf`
  const folderId = await createEmptyFolder(page, `e2e-${label}-${runId()}`)
  const uploadPage = new UploadPage(page)
  await uploadPage.gotoFolder(TEST_USER_ID, folderId)
  await uploadPage.dropFilesFromDisk([{ path: STATEMENT, name, type: 'application/pdf' }])
  await uploadPage.waitForItemCreated(name)
  await expect
    .poll(() => prisma.item.findFirst({ where: { parentId: folderId, name }, select: { id: true } }), {
      timeout: 30_000,
    })
    .toBeTruthy()
  const fileId = (await prisma.item.findFirst({ where: { parentId: folderId, name }, select: { id: true } }))!.id
  await expect
    .poll(() => prisma.searchChunk.count({ where: { itemId: fileId } }), { timeout: 120_000 })
    .toBeGreaterThan(0)
  await prisma.searchChunk.deleteMany({ where: { itemId: fileId } })
  for (const [index, text] of pages.entries()) {
    const res = await page.request.post('/api/items', {
      multipart: { intent: 'save_ocr_page', itemId: fileId, pageNum: String(index + 1), text },
    })
    expect(res.status()).toBe(200)
  }
  return { folderId, fileId }
}

test('a scan stopped by closing the share dialog is scanned again on the next open', async ({ page }) => {
  await setShareScan(page, true)
  try {
    const pages = Array.from(
      { length: 8 },
      (_, i) => `Page ${i + 1} of the statement. Dana Levi asked for the transfer to be checked by Monday.`
    )
    const { folderId, fileId } = await uploadPagedFile(page, 'partial', pages)

    // 1. Close the dialog once the model has read one chunk: the scan is saved as partial.
    let dialog = await openShareDialog(page, folderId, fileId)
    let panel = dialog.getByRole('region', { name: 'Tripwire' })
    await expect(panel).toContainText(/\b[1-7]\/8\b/, { timeout: 240_000 })
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect.poll(async () => (await storedScan(page, fileId))?.status, { timeout: 30_000 }).toBe('partial')
    const stopped = await storedScan(page, fileId)
    console.log('[probe] stored scan after closing mid-scan:', JSON.stringify(stopped))
    expect(stopped?.modelFile).toMatch(/^onnx\/model/)

    // 2. Open it again: the dialog scans the whole file instead of showing the partial scan.
    dialog = await openShareDialog(page, folderId, fileId)
    panel = dialog.getByRole('region', { name: 'Tripwire' })
    await expect
      .poll(async () => (await storedScan(page, fileId))?.status, { timeout: 240_000 })
      .toBe('complete')
    const finished = await storedScan(page, fileId)
    console.log('[probe] stored scan after reopening:', JSON.stringify(finished))
    await expect(panel).toContainText(/WebGPU|WASM/, { timeout: 30_000 })
  } finally {
    await setShareScan(page, false)
  }
})

test('a scan saved by older detectors is scanned again on the next open', async ({ page }) => {
  await setShareScan(page, false)
  const { folderId, fileId } = await uploadPagedFile(page, 'old-scan', [
    'Contact sheet. Call Dana on 052-555-1234 before the meeting.',
  ])

  // A scan as a client from before phone detection (detectors version 1)
  // saved it, through the real save endpoint: no findings, since that version
  // found no phones.
  const text = (await (
    await page.request.get(`/api/items?intent=sensitive_scan_text&itemId=${fileId}`)
  ).json()) as { textVersion: string; chunks: unknown[] }
  const save = await page.request.post('/api/items', {
    multipart: {
      intent: 'save_sensitive_scan',
      itemId: fileId,
      status: 'complete',
      chunksScanned: String(text.chunks.length),
      detectorsVersion: '1',
      textVersion: text.textVersion,
      findings: '[]',
    },
  })
  expect(save.status()).toBe(200)
  const old = await storedScan(page, fileId)
  console.log('[probe] stored scan from detectors v1:', JSON.stringify(old))
  expect(old?.detectorsVersion).toBe(1)

  const dialog = await openShareDialog(page, folderId, fileId)
  const panel = dialog.getByRole('region', { name: 'Tripwire' })
  await expect
    .poll(async () => (await storedScan(page, fileId))?.detectorsVersion, { timeout: 30_000 })
    .toBeGreaterThan(1)
  const fresh = await storedScan(page, fileId)
  console.log('[probe] stored scan after opening the dialog:', JSON.stringify(fresh))
  expect(fresh?.findings.some((f) => f.kind === 'phone' && f.detector !== 'model')).toBe(true)
  await expect(panel).toContainText('Exact checks only')
})

test('turning "Scan before sharing" on makes the share dialog scan again with the model', async ({
  page,
}) => {
  await setShareScan(page, false)
  try {
    const prisma = await app()
    const name = `e2e-payslip-${runId()}.pdf`
    const folderId = await createEmptyFolder(page, `e2e-rescan-${runId()}`)
    const uploadPage = new UploadPage(page)
    await uploadPage.gotoFolder(TEST_USER_ID, folderId)
    await uploadPage.dropFilesFromDisk([{ path: PDF, name, type: 'application/pdf' }])
    await uploadPage.waitForItemCreated(name)

    const item = await expect
      .poll(async () => prisma.item.findFirst({ where: { parentId: folderId, name }, select: { id: true } }), {
        timeout: 30_000,
      })
      .toBeTruthy()
      .then(() => prisma.item.findFirst({ where: { parentId: folderId, name }, select: { id: true } }))
    const fileId = item!.id

    // The browser extracts the PDF's text layer and the server indexes it.
    // Staying on this page lets the in-tab indexing finish.
    await expect
      .poll(() => prisma.searchChunk.count({ where: { itemId: fileId } }), { timeout: 120_000 })
      .toBeGreaterThan(0)

    // 1. Switch off: the dialog saves a scan from the exact checks alone.
    let dialog = await openShareDialog(page, folderId, fileId)
    let panel = dialog.getByRole('region', { name: 'Tripwire' })
    await expect(panel).toContainText('Exact checks only', { timeout: 30_000 })
    await expect(panel).toContainText('IBAN')
    await expect
      .poll(async () => (await storedScan(page, fileId))?.status)
      .toBe('complete')
    expect((await storedScan(page, fileId))?.modelFile).toBeNull()

    // 2. Switch on, open the dialog again: it scans again, with the model.
    await page.keyboard.press('Escape')
    await setShareScan(page, true)
    dialog = await openShareDialog(page, folderId, fileId)
    panel = dialog.getByRole('region', { name: 'Tripwire' })
    await expect(panel).toContainText(/WebGPU|WASM/, { timeout: 240_000 })
    await expect(panel).not.toContainText('Exact checks only')
    await expect(panel).toContainText('IBAN')

    const scan = await storedScan(page, fileId)
    expect(scan?.status).toBe('complete')
    expect(scan?.modelFile).toMatch(/^onnx\/model/)
    expect(scan?.findings.some((f) => f.detector === 'model')).toBe(true)
  } finally {
    await setShareScan(page, false)
  }
})

test('a finding in the share dialog links to its page in the PDF', async ({ page }) => {
  await setShareScan(page, false)
  const prisma = await app()
  const name = `e2e-statement-${runId()}.pdf`
  const folderId = await createEmptyFolder(page, `e2e-finding-link-${runId()}`)
  const uploadPage = new UploadPage(page)
  await uploadPage.gotoFolder(TEST_USER_ID, folderId)
  await uploadPage.dropFilesFromDisk([{ path: STATEMENT, name, type: 'application/pdf' }])
  await uploadPage.waitForItemCreated(name)
  await expect
    .poll(() => prisma.item.findFirst({ where: { parentId: folderId, name }, select: { id: true } }), {
      timeout: 30_000,
    })
    .toBeTruthy()
  const fileId = (await prisma.item.findFirst({ where: { parentId: folderId, name }, select: { id: true } }))!.id
  await expect
    .poll(() => prisma.searchChunk.count({ where: { itemId: fileId } }), { timeout: 120_000 })
    .toBeGreaterThan(0)

  // A text-layer PDF is indexed as one body with no pages. Save its pages the
  // way the browser's OCR does (`save_ocr_page`, one request per page), so the
  // file is indexed per page like a scan and its findings carry page numbers.
  await prisma.searchChunk.deleteMany({ where: { itemId: fileId } })
  const pages = [
    'Account statement. Page one: opening notes and the table of contents.',
    'Transactions. Page two: no personal data on this page.',
    'Payment details. Page three: pay to IBAN GB82 WEST 1234 5698 7654 32 before the end of the month.',
  ]
  for (const [index, text] of pages.entries()) {
    const res = await page.request.post('/api/items', {
      multipart: { intent: 'save_ocr_page', itemId: fileId, pageNum: String(index + 1), text },
    })
    expect(res.status()).toBe(200)
  }

  const dialog = await openShareDialog(page, folderId, fileId)
  const panel = dialog.getByRole('region', { name: 'Tripwire' })
  await expect(panel).toContainText('IBAN', { timeout: 30_000 })
  await expect(panel).toContainText('p.3')

  await panel.getByRole('link', { name: 'Open page 3: IBAN' }).click()
  await expect(page).toHaveURL(/[?&]page=3(&|$)/)
  await expect(dialog).toBeHidden()
  // The viewer's page counter: it opened on page 3 of 3, not on page 1.
  await expect(page.getByText('3 / 3', { exact: true })).toBeVisible({ timeout: 30_000 })
})

test('a finding in a scanned PDF opens on its OCR line, marked', async ({ page }) => {
  await setShareScan(page, false)
  const prisma = await app()
  const name = `e2e-scan-${runId()}.pdf`
  const folderId = await createEmptyFolder(page, `e2e-line-link-${runId()}`)
  const uploadPage = new UploadPage(page)
  await uploadPage.gotoFolder(TEST_USER_ID, folderId)
  // A picture of a page with no text layer: only OCR can read it. The browser
  // reads it with PaddleOCR (WebGPU where it has an adapter, WASM otherwise)
  // and saves each page's text with its lines and their boxes.
  await uploadPage.dropFilesFromDisk([{ path: SCAN, name, type: 'application/pdf' }])
  await uploadPage.waitForItemCreated(name)
  await expect
    .poll(() => prisma.item.findFirst({ where: { parentId: folderId, name }, select: { id: true } }), {
      timeout: 30_000,
    })
    .toBeTruthy()
  const fileId = (await prisma.item.findFirst({ where: { parentId: folderId, name }, select: { id: true } }))!.id
  await expect
    .poll(() => prisma.ocrLine.count({ where: { itemId: fileId } }), { timeout: 360_000 })
    .toBeGreaterThan(0)
  const salary = await prisma.ocrLine.findFirstOrThrow({
    where: { itemId: fileId, text: { contains: 'IBAN' } },
  })

  const dialog = await openShareDialog(page, folderId, fileId)
  const panel = dialog.getByRole('region', { name: 'Tripwire' })
  await expect(panel).toContainText('IBAN', { timeout: 30_000 })
  await panel.getByRole('link', { name: 'Open page 1: IBAN' }).click()

  await expect(page).toHaveURL(/[?&]page=1(&|$)/)
  await expect(page).toHaveURL(/[?&]hl=/)
  await expect(dialog).toBeHidden()
  // The marked box is the stored line's box, as fractions of the page.
  const mark = page.locator('[data-finding-highlight]')
  await expect(mark).toBeVisible({ timeout: 30_000 })
  const style = await mark.getAttribute('style')
  const pct = (name: string) => Number(new RegExp(`${name}: ([0-9.]+)%`).exec(style ?? '')?.[1])
  expect(pct('left')).toBeCloseTo(salary.x * 100, 1)
  expect(pct('top')).toBeCloseTo(salary.y * 100, 1)
  expect(pct('width')).toBeCloseTo(salary.w * 100, 1)
  expect(pct('height')).toBeCloseTo(salary.h * 100, 1)
})
