import { test, expect } from './fixtures'
import { TEST_USER_ID, E2E_ROOT_FOLDER_ID, E2E_GALLERY_IMAGES } from './constants'

/**
 * Image captions, from the save onward. The caption model itself needs WebGPU
 * `shader-f16`, which headless Chromium doesn't have (`requestAdapter()`
 * returns null), so the caption is posted the way `caption.machine` posts it:
 * `save_image_caption` on POST /api/items. Covered here: it becomes the
 * item's description and is never overwritten, search finds the image by it
 * with the passage labelled "§ AI description", and the file page shows it.
 *
 * `global-setup.ts` clears the image's description and index every run.
 */
const image = E2E_GALLERY_IMAGES[2]
const CAPTION =
  'A white lighthouse stands on a rocky headland. Waves break on the rocks below it.'

async function saveCaption(
  request: import('@playwright/test').APIRequestContext,
  caption: string,
) {
  const res = await request.post('/api/items', {
    multipart: { intent: 'save_image_caption', itemId: image.id, caption, durationMs: '1617' },
  })
  expect(res.status()).toBe(200)
  return (await res.json()) as { success: boolean; saved: boolean; chunks: unknown[] }
}

test.describe.serial('Image captions', () => {
  test('a caption becomes the description, and a second one never replaces it', async ({ page }) => {
    const first = await saveCaption(page.request, CAPTION)
    expect(first).toMatchObject({ success: true, saved: true })
    expect(first.chunks).toHaveLength(1)

    const second = await saveCaption(page.request, 'A completely different caption about a cat.')
    expect(second).toMatchObject({ success: true, saved: false, chunks: [] })
  })

  test('search finds the image by its caption, labelled as an AI description', async ({ page }) => {
    // Keyword pass only: the meaning pass would download the embedding model first.
    await page.goto(
      `/${TEST_USER_ID}/stash/search?searchMode=fuzzy&query=${encodeURIComponent('lighthouse headland')}`,
    )
    const card = page.locator('[data-slot="item-card"]').filter({ hasText: image.name })
    await expect(card).toBeVisible({ timeout: 30000 })
    await expect(card).toContainText('§ AI description')
    await expect(card).not.toContainText('completely different caption')
  })

  test('the file page shows the caption in the AI caption card', async ({ page }) => {
    await page.goto(`/${TEST_USER_ID}/stash/folders/${E2E_ROOT_FOLDER_ID}/files/${image.id}`)
    const description = page.getByRole('figure').filter({ hasText: 'A white lighthouse stands' })
    await expect(description).toBeAttached({ timeout: 15000 })
    // The panel can start closed (its open state is remembered); open it once.
    if (!(await description.isVisible())) {
      await expect(async () => {
        await page.getByRole('button', { name: 'Toggle Item Panel' }).click()
        await expect(description).toBeVisible({ timeout: 2000 })
      }).toPass({ timeout: 15000 })
    }
    // The card quotes the caption inside curly quotes.
    await expect(description.locator('blockquote')).toHaveText(`“${CAPTION}”`)
  })
})
