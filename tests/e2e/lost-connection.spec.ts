/**
 * A request that gets no reply must not replace the page (`app/utils/lost-reply.ts`).
 *
 * The connection is really cut (`context.setOffline`), so the browser raises
 * its own network error; nothing is answered in the server's place. The file
 * is a real upload to the E2E user's bucket.
 */
import { test, expect } from './fixtures'
import type { Page } from '@playwright/test'
import path from 'node:path'
import { UploadPage } from './pages/upload.page'
import { TEST_USER_ID } from './constants'
import { createEmptyFolder } from './helpers/thumbnail-machine'

const PHOTO = path.join(process.cwd(), 'tests/e2e/assets/parallax/alpine-dusk.jpg')
const PHONE = { width: 390, height: 844 }

test.describe.configure({ timeout: 120_000 })

/** Uploads a real photo into its own folder, then shows that folder on a phone-sized page. */
async function uploadedPhoto(page: Page) {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const name = `e2e-lost-${id}.jpg`
  const upload = new UploadPage(page)
  const folderId = await createEmptyFolder(page, `e2e-lost-folder-${id}`)
  await upload.gotoFolder(TEST_USER_ID, folderId)
  await upload.dropFilesFromDisk([{ path: PHOTO, name, type: 'image/jpeg' }])
  await upload.waitForItemCreated(name)
  await page.setViewportSize(PHONE)
  await page.goto(`/${TEST_USER_ID}/stash/folders/${folderId}?layout=grid`)
  const card = page.locator('[data-slot="item-card"]').filter({ hasText: name })
  await expect(card).toBeVisible()
  return { name, folderId, card }
}

async function openTrashMenuItem(page: Page) {
  const trash = page.getByRole('menuitem', { name: 'Trash', exact: true })
  const menus = page.locator('button[aria-haspopup="menu"]:visible')
  // Clicks before hydration do nothing, so it tries until the item shows.
  await expect(async () => {
    for (let i = 0; i < (await menus.count()); i++) {
      await menus.nth(i).click({ timeout: 2_000 })
      if (await trash.isVisible()) return
      await page.keyboard.press('Escape')
    }
    throw new Error('no menu with Trash yet')
  }).toPass({ timeout: 20_000 })
  return trash
}

test('trashing with no connection keeps the page, sends nothing by itself, and works on "Try again"', async ({ page }) => {
  const { name, folderId, card } = await uploadedPhoto(page)
  await card.click({ position: { x: 60, y: 60 } })
  await expect(page).toHaveURL(/\/files\//)
  const fileUrl = page.url()
  // Its first use in this page: nothing has loaded the route's code by a request.
  await page.waitForLoadState('networkidle')
  const trash = await openTrashMenuItem(page)

  await page.context().setOffline(true)
  await trash.click()
  // An open menu hides the rest of the page from role lookups.
  await page.keyboard.press('Escape')
  const notice = page.getByRole('region', { name: 'Connection' })
  await expect(notice).toContainText('Move to trash')
  await notice.getByRole('button', { name: 'Details' }).click()
  await expect(notice.getByRole('listitem').first()).toContainText('Move to trash: this device has no connection')
  await expect(page.getByText('An unexpected error occurred')).toHaveCount(0)
  expect(page.url()).toBe(fileUrl)

  // Back online: reading resumes by itself, the delete does not.
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/items') && (r.postData() ?? '').includes('trash_item')) posts.push(r.url())
  })
  const healthy = page.waitForResponse((r) => r.url().endsWith('/api/health') && r.ok())
  await page.context().setOffline(false)
  await healthy
  await page.waitForLoadState('networkidle')
  expect(posts).toHaveLength(0)

  const answered = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/items'))
  await notice.getByRole('button', { name: 'Try again' }).click()
  expect((await answered).status()).toBeLessThan(400)
  await expect(notice).toHaveCount(0)
  // A file in Trash opens nowhere, so its page goes to the folder by itself.
  await expect(page).not.toHaveURL(/\/files\//)

  await page.goto(`/${TEST_USER_ID}/stash/folders/${folderId}?layout=grid`)
  await expect(page.locator('[data-sidebar], header').first()).toBeVisible()
  await expect(page.locator('[data-slot="item-card"]').filter({ hasText: name })).toHaveCount(0)
})

test('opening a file with no connection says so and loads once it is back', async ({ page }) => {
  const { name, card } = await uploadedPhoto(page)
  // Opened once before, so its code is loaded and only its data is missing. A
  // page whose code was never loaded gets the browser's own offline page.
  await card.click({ position: { x: 60, y: 60 } })
  await expect(page).toHaveURL(/\/files\//)
  await page.goBack()
  await expect(card).toBeVisible()

  await page.context().setOffline(true)
  await card.click({ position: { x: 60, y: 60 } })
  await expect(page.getByText('No connection')).toBeVisible()
  await expect(page.getByText('An unexpected error occurred')).toHaveCount(0)

  await page.context().setOffline(false)
  await expect(page.getByText('No connection')).toHaveCount(0, { timeout: 30_000 })
  await expect(page.getByText(name).first()).toBeVisible()
})
