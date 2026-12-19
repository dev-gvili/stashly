import { test, expect } from './fixtures'
import {
  TEST_USER_ID,
  E2E_ROOT_FOLDER_ID,
  E2E_GALLERY_IMAGES,
} from './constants'

/**
 * Tripwire in the share dialog: what the exact detectors find in a file's
 * indexed text holds sharing back until "Share anyway", with the values
 * masked. The E2E user has "Scan before sharing" off (the default), so only
 * the exact detectors run and no model is downloaded; headless Chromium has
 * no WebGPU anyway.
 *
 * The text is indexed the way the browser indexes a document, through
 * `save_media_metadata`. `global-setup.ts` clears the gallery images' index
 * and Tripwire scans every run.
 */
const image = E2E_GALLERY_IMAGES[0]
// Test values only: the documented example IBAN and the standard Visa test card.
const TEXT =
  'Invoice 2026-114. Pay to IBAN GB82 WEST 1234 5698 7654 32 by card 4111 1111 1111 1111.'

async function openShareDialog(page: import('@playwright/test').Page) {
  await page.goto(
    `/${TEST_USER_ID}/stash/folders/${E2E_ROOT_FOLDER_ID}/files/${image.id}`
  )
  // The menu is server-rendered: retry until hydration lets the click open it.
  await expect(async () => {
    await page.getByRole('button', { name: 'More' }).click()
    await page
      .getByRole('menuitem', { name: 'Share', exact: true })
      .click({ timeout: 2000 })
  }).toPass({ timeout: 15000 })
  return page.getByRole('dialog')
}

test.describe.serial('Tripwire in the share dialog', () => {
  test('indexes a document text holding a card and an IBAN', async ({
    page,
  }) => {
    const res = await page.request.post('/api/items', {
      multipart: {
        intent: 'save_media_metadata',
        itemId: image.id,
        documentText: TEXT,
      },
    })
    expect(res.status()).toBe(200)
  })

  test('lists both, masked, and holds sharing back until Share anyway', async ({
    page,
  }) => {
    const dialog = await openShareDialog(page)
    const panel = dialog.getByRole('region', { name: 'Tripwire' })
    await expect(panel).toContainText('Tripwire found 2 things', {
      timeout: 15000,
    })
    await expect(panel).toContainText('IBAN')
    await expect(panel).toContainText(`G${'•'.repeat(8)}2`)
    await expect(panel).toContainText('Card number')
    await expect(panel).toContainText(`4${'•'.repeat(8)}1`)
    await expect(panel).toContainText('checksum ✓')
    await expect(panel).toContainText('Exact checks only')
    // The whole values never reach the page.
    await expect(dialog).not.toContainText('4111 1111 1111 1111')
    await expect(dialog).not.toContainText('GB82 WEST')

    await expect(dialog.getByText('Invite people')).toBeHidden()
    await dialog.getByRole('button', { name: 'Share anyway' }).click()
    await expect(dialog.getByText('Invite people')).toBeVisible()
    await expect(panel).toContainText('IBAN')

    // The rows show before the scan is saved. End the test only once it is, or
    // closing the page can cancel the save the next test reads.
    await expect
      .poll(async () => {
        const res = await page.request.get(
          `/api/items?intent=sensitive_scan&itemId=${image.id}`
        )
        return ((await res.json()) as { scan: { status: string } | null }).scan
          ?.status
      })
      .toBe('complete')
  })

  test('shows the stored scan when the dialog opens again', async ({
    page,
  }) => {
    const res = await page.request.get(
      `/api/items?intent=sensitive_scan&itemId=${image.id}`
    )
    const { scan } = (await res.json()) as {
      scan: { status: string; findings: unknown[] } | null
    }
    expect(scan).toMatchObject({ status: 'complete' })
    expect(scan?.findings).toHaveLength(2)

    const dialog = await openShareDialog(page)
    const panel = dialog.getByRole('region', { name: 'Tripwire' })
    await expect(panel).toContainText(
      'Tripwire found 2 things in this file, scanned locally',
      { timeout: 15000 }
    )
    await expect(panel).toContainText('exact checks ·')
  })
})
