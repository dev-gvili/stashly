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
    scan: { status: string; modelFile: string | null; findings: { kind: string; detector: string }[] } | null
  }).scan
}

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
