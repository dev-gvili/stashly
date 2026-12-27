import '@dotenvx/dotenvx/config'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test as base, expect } from './fixtures'
import {
  E2E_GALLERY_COLLECTION,
  E2E_ITEM_C_ID,
  E2E_ITEM_C_NAME,
  E2E_PIN_ITEM_C_ID,
  E2E_PIN_ITEM_C_NAME,
  E2E_ROOT_FOLDER_ID,
  TEST_USER_ID,
} from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/**
 * Screens that looked finished and weren't: list view, a card's controls and
 * the left margin on a phone, two dead rows in the file page's menu, a PDF's
 * thumbnail cropped to its middle, a card menu that stayed open, lists without
 * bullets, pages without a title and notification switches that ran nothing
 * (docs/ui-debt.md).
 */

/** The signed-in user on a touch screen, which the shared fixture isn't. */
const test = base.extend<{ phone: Page }>({
  phone: async ({ browser }, use, testInfo) => {
    const index = testInfo.parallelIndex
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      storageState: path.join(
        process.cwd(),
        'tests/e2e/.auth',
        index === 0 ? 'session.json' : `session-${index}.json`
      ),
    })
    await use(await context.newPage())
    await context.close()
  },
})

// Playwright compiles tests to CommonJS; the generated client is ESM.
const db = async () =>
  (await import('../../app/.server/db')).prisma as unknown as PrismaClient

/** Uploads a real PDF into a folder of its own. */
async function uploadPdf(page: Page, label: string) {
  const run = `${label}-${Date.now()}`
  const name = `${run}.pdf`
  const folderId = await createEmptyFolder(page, `e2e-ui-${run}`)
  await page.goto(`/${TEST_USER_ID}/stash/folders/${folderId}?layout=grid`)
  await new UploadPage(page).dropFilesFromDisk([
    {
      path: path.join(process.cwd(), 'tests/e2e/assets/tripwire/payslip.pdf'),
      name,
      type: 'application/pdf',
    },
  ])
  const prisma = await db()
  const find = () =>
    prisma.item.findFirst({ where: { name, ownerId: TEST_USER_ID }, select: { id: true } })
  await expect.poll(find, { timeout: 60_000 }).toBeTruthy()
  const { id } = (await find())!
  return { id, name, folderId, url: `/${TEST_USER_ID}/stash/folders/${folderId}/files/${id}` }
}

/** Opens the file page's menu; a click before hydration does nothing, so it retries. */
async function openFileMenu(page: Page) {
  const row = page.getByRole('menuitem', { name: 'Move', exact: true })
  await expect(async () => {
    if (!(await row.isVisible()))
      await page
        .getByRole('toolbar', { name: 'File actions' })
        .getByRole('button', { name: 'More', exact: true })
        .click()
    await expect(row).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 20_000 })
}

test.describe('list view', () => {
  test('a folder, Favorites and Pinned show their items as rows', async ({ page }) => {
    const prisma = await db()
    const fav = { itemId: E2E_ITEM_C_ID, name: E2E_ITEM_C_NAME }
    await page.request.post('/api/favorites', {
      form: { intent: 'favorite', itemId: E2E_ITEM_C_ID },
    })
    await page.request.post('/api/pins', { form: { intent: 'pin', itemId: E2E_PIN_ITEM_C_ID } })
    const { parentId } = (await prisma.item.findUniqueOrThrow({
      where: { id: fav.itemId },
      select: { parentId: true },
    }))
    for (const [url, name] of [
      [`folders/${parentId ?? E2E_ROOT_FOLDER_ID}`, fav.name],
      ['favorites', fav.name],
      ['pinned', E2E_PIN_ITEM_C_NAME],
    ]) {
      await page.goto(`/${TEST_USER_ID}/stash/${url}?layout=list`)
      await expect(
        page.getByRole('table').getByText(name, { exact: true }),
        `${url} in list view`
      ).toBeVisible()
    }
  })
})

test.describe('on a phone', () => {
  test("a file card's checkbox and menu show without hovering", async ({ phone }) => {
    await phone.goto(`/${TEST_USER_ID}/stash/folders/${E2E_ROOT_FOLDER_ID}?layout=grid&take=100`)
    const card = phone.locator('[data-slot="item-card"]').filter({ hasText: E2E_ITEM_C_NAME })
    await expect(card.getByRole('checkbox')).toBeVisible()
    const actions = card.getByRole('button', { name: `Actions for ${E2E_ITEM_C_NAME}` })
    await expect(actions).toBeVisible()
    await expect(async () => {
      await actions.tap()
      await expect(phone.getByRole('menuitem', { name: 'Move' })).toBeVisible({ timeout: 1000 })
    }).toPass()
  })

  test("a folder card's checkbox and menu show too, and so do a list row's", async ({ phone }) => {
    const name = `e2e-ui-folder-${Date.now()}`
    await createEmptyFolder(phone, name)
    const url = `/${TEST_USER_ID}/stash/folders/${E2E_ROOT_FOLDER_ID}?take=100&layout=`
    await phone.goto(`${url}grid`)
    const card = phone.locator('[data-slot="item-card"]').filter({ hasText: name })
    await expect(card.getByRole('checkbox')).toBeVisible()
    await expect(card.getByRole('button', { name: `Actions for ${name}` })).toBeVisible()

    await phone.goto(`${url}list`)
    const row = phone.getByRole('row').filter({ hasText: name })
    const shown = (label: string) =>
      row.getByLabel(label).evaluate((el) => {
        let opacity = 1
        for (let e: Element | null = el; e; e = e.parentElement)
          opacity *= Number(getComputedStyle(e).opacity)
        return opacity
      })
    await expect.poll(() => shown(`Select ${name}`)).toBe(1)
    await expect.poll(() => shown(`Actions for ${name}`)).toBe(1)
    // The name has most of the row, not what two number columns leave over.
    expect((await row.getByRole('link').boundingBox())!.width).toBeGreaterThan(150)
  })

  test('a folder is a short row, first in its grid too', async ({ phone }) => {
    const parent = await createEmptyFolder(phone, `e2e-ui-rows-${Date.now()}`)
    const long = 'A folder with quite a long name that cannot fit on a phone'
    for (const name of ['Archive', long]) await createEmptyFolder(phone, name, parent)
    await phone.goto(`/${TEST_USER_ID}/stash/folders/${parent}?layout=grid`)
    for (const name of ['Archive', long]) {
      const card = phone.locator('[data-slot="item-card"]').filter({ hasText: name })
      await expect(card.getByText(name, { exact: true })).toBeVisible()
      await expect(card.getByText('0 items')).toBeVisible()
      const box = (await card.boundingBox())!
      expect(box.height).toBeLessThanOrEqual(80)
      // The name gives way, not the menu button.
      const menu = (await card.getByRole('button', { name: `Actions for ${name}` }).boundingBox())!
      expect(menu.x + menu.width).toBeLessThanOrEqual(box.x + box.width)
    }
  })

  test('a listing has the same margin on both sides, and so does the header', async ({ phone }) => {
    await phone.goto(`/${TEST_USER_ID}/stash?layout=grid&take=100`)
    const card = phone.locator('[data-slot="item-card"]').first()
    await expect(card).toBeVisible()
    const box = (await card.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(8)
    expect(Math.abs(box.x - (390 - box.x - box.width))).toBeLessThanOrEqual(1)
    const first = await phone
      .locator('header')
      .first()
      .evaluate((el) =>
        Math.min(
          ...[...el.querySelectorAll('button, a')]
            .map((b) => b.getBoundingClientRect())
            .filter((r) => r.width > 0)
            .map((r) => r.left)
        )
      )
    expect(first).toBeGreaterThanOrEqual(8)
  })

  test("Home's filters stay on one line on a 375px screen", async ({ phone }) => {
    await phone.setViewportSize({ width: 375, height: 667 })
    await phone.goto(`/${TEST_USER_ID}/stash`)
    const tabs = phone.getByRole('main').getByRole('tab')
    await expect(tabs).toHaveCount(4)
    const tops = await tabs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
    expect(new Set(tops).size).toBe(1)
  })
})

test.describe('the file page', () => {
  test('Move takes the file to the picked folder and the page goes with it', async ({ page }) => {
    const { id, url } = await uploadPdf(page, 'move')
    const targetName = `e2e-ui-target-${Date.now()}`
    const targetId = await createEmptyFolder(page, targetName)
    await page.goto(url)
    await openFileMenu(page)
    await page.getByRole('menuitem', { name: 'Move', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('option', { name: targetName }).click()
    await dialog.getByRole('button', { name: /^Move/ }).click()
    await expect(page).toHaveURL(new RegExp(`/folders/${targetId}/files/${id}`))
    await expect(page.getByRole('toolbar', { name: 'File actions' })).toBeVisible()
    const prisma = await db()
    const row = await prisma.item.findUniqueOrThrow({ where: { id }, select: { parentId: true } })
    expect(row.parentId).toBe(targetId)
  })

  test('Add to collection lists the collections, adds the file and says so', async ({
    page,
    phone,
  }) => {
    const { id, url } = await uploadPdf(page, 'collect')
    const prisma = await db()
    const collection = E2E_GALLERY_COLLECTION
    await phone.goto(url)
    await openFileMenu(phone)
    await phone.getByRole('menuitem', { name: 'Add to collection' }).click()
    const row = phone.getByRole('menuitem', { name: collection.name, exact: true })
    const box = (await row.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    await row.click()
    await expect(phone.getByRole('status').filter({ hasText: `In ${collection.name}` })).toBeVisible()
    // On a computer the details panel must not cover the note.
    await page.goto(url)
    await openFileMenu(page)
    await page.getByRole('menuitem', { name: 'Add to collection' }).click()
    await page.getByRole('menuitem', { name: collection.name, exact: true }).click()
    const note = page.getByRole('status').filter({ hasText: `In ${collection.name}` })
    await expect(note).toBeVisible()
    expect(
      await note.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return [r.left + 4, r.right - 4].every((x) =>
          el.contains(document.elementFromPoint(x, r.top + r.height / 2))
        )
      })
    ).toBe(true)
    const member = { collectionId: collection.id, itemId: id }
    expect(await prisma.collectionMember.count({ where: member })).toBe(1)
    // Other specs count this collection's files.
    await prisma.collectionMember.deleteMany({ where: member })
  })
})

test("a PDF's thumbnail shows the top of its page, a photo's its middle", async ({ page }) => {
  const { name } = await uploadPdf(page, 'top')
  const position = (cardName: string) =>
    page
      .locator('[data-slot="item-card"]')
      .filter({ hasText: cardName })
      .locator('[data-slot="item-thumbnail-image"]')
      .first()
      .evaluate((img) => getComputedStyle(img).objectPosition)
  await page.reload()
  expect(await position(name)).toBe('50% 0%')

  const photo = `photo-${Date.now()}.png`
  await new UploadPage(page).dropRealFiles([{ name: photo, kind: 'png' }])
  await expect
    .poll(async () => (await (await db()).item.count({ where: { name: photo } })), { timeout: 60_000 })
    .toBe(1)
  await page.reload()
  expect(await position(photo)).toBe('50% 50%')
})

test.describe("a card's menu", () => {
  for (const [on, off, route] of [
    ['Lock', 'Unlock', '/api/locks'],
    ['Favorite', 'Unfavorite', '/api/favorites'],
    ['Pin', 'Unpin', '/api/pins'],
  ] as const) {
    test(`closes after ${on} and offers ${off} next`, async ({ page }) => {
      const name = `e2e-ui-menu-${on}-${Date.now()}`
      await createEmptyFolder(page, name)
      await page.goto(`/${TEST_USER_ID}/stash/folders/${E2E_ROOT_FOLDER_ID}?take=100&layout=grid`)
      const card = page.locator('[data-slot="item-card"]').filter({ hasText: name })
      const openMenu = () =>
        expect(async () => {
          await card.hover()
          await card.getByRole('button', { name: `Actions for ${name}` }).click()
          await expect(page.getByRole('menu')).toBeVisible({ timeout: 1000 })
        }).toPass()
      await openMenu()
      const saved = page.waitForResponse(
        (res) => res.url().includes(route) && res.request().method() === 'POST'
      )
      await page.getByRole('menuitem', { name: on, exact: true }).click()
      expect((await saved).ok()).toBe(true)
      await expect(page.getByRole('menu')).toHaveCount(0)
      await expect(page).toHaveURL(new RegExp(`folders/${E2E_ROOT_FOLDER_ID}`))
      await openMenu()
      // Undone too: the teardown can't delete a user who still holds a lock.
      const undone = page.waitForResponse(
        (res) => res.url().includes(route) && res.request().method() === 'POST'
      )
      await page.getByRole('menuitem', { name: off, exact: true }).click()
      expect((await undone).ok()).toBe(true)
    })
  }
})

test('a Markdown file shows its bullets and numbers', async ({ page }) => {
  const run = `md-${Date.now()}`
  const folderId = await createEmptyFolder(page, `e2e-ui-${run}`)
  await page.goto(`/${TEST_USER_ID}/stash/folders/${folderId}?layout=grid`)
  await new UploadPage(page).dropFilesFromDisk([
    { path: path.join(process.cwd(), '.claude/skills/task-management/SKILL.md'), name: `${run}.md`, type: 'text/markdown' },
  ])
  const prisma = await db()
  const find = () => prisma.item.findFirst({ where: { parentId: folderId }, select: { id: true } })
  await expect.poll(find, { timeout: 60_000 }).toBeTruthy()
  const fileId = (await find())!.id
  await page.goto(`/${TEST_USER_ID}/stash/folders/${folderId}/files/${fileId}`)
  const marker = (list: string) =>
    page
      .locator(`article.markdown-stage ${list}:not(.contains-task-list) > li`)
      .first()
      .evaluate((li) => getComputedStyle(li).listStyleType)
  await expect(page.locator('article.markdown-stage ul > li').first()).toBeVisible({ timeout: 20000 })
  expect(await marker('ul')).toBe('disc')
  expect(await marker('ol')).toBe('decimal')
})

test('All, Favorites and Pinned say which page they are', async ({ page }) => {
  await page.request.post('/api/favorites', { form: { intent: 'favorite', itemId: E2E_ITEM_C_ID } })
  await page.request.post('/api/pins', { form: { intent: 'pin', itemId: E2E_PIN_ITEM_C_ID } })
  for (const [url, title] of [
    ['all', 'All files'],
    ['favorites', 'Favorites'],
    ['pinned', 'Pinned'],
  ]) {
    await page.goto(`/${TEST_USER_ID}/stash/${url}?layout=grid`)
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()
  }

  // The title replaces the path, not the arrow beside it.
  await page.goto(`/${TEST_USER_ID}/stash/all?layout=grid`)
  await expect(page.getByRole('heading', { level: 1, name: 'All files' })).toBeVisible()
  await expect(page.locator('main nav').getByRole('button', { name: 'Back', exact: true })).toBeVisible()
})

test('the notification switches say they are not built yet', async ({ page }) => {
  await page.goto(`/${TEST_USER_ID}/settings/notifications`)
  const switches = page.getByRole('main').getByRole('switch')
  await expect(switches).toHaveCount(4)
  for (const control of await switches.all()) {
    await expect(control).toBeDisabled()
    await expect(control).toHaveAccessibleDescription(/^Not built yet/)
  }
})
