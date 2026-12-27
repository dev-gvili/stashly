import '@dotenvx/dotenvx/config'
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { E2E_DRIVE_ID, OTHER_DRIVE_ID, OTHER_USER_ID, TEST_USER_ID } from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/**
 * An action the server refuses says why, beside the control that was pressed
 * (docs/ui-debt.md, item 19). Every refusal here is a real one: the page is
 * open, and behind its back what it shows is deleted, or becomes someone else's
 * with only a look left. The page must stay where it is, too.
 */

// Playwright compiles tests to CommonJS; the generated client is ESM.
const db = async () =>
  (await import('../../app/.server/db')).prisma as unknown as PrismaClient

/** What the server answers for an item that isn't there or isn't theirs. */
const NO_ACCESS = /You do not have|Access denied|Only the owner can|no longer exists/

const gone = async (...ids: string[]) => {
  await (await db()).item.deleteMany({ where: { id: { in: ids } } })
}

/** Someone else's from now on, and the signed-in user may only look at it. */
const lookOnly = async (id: string) => {
  const prisma = await db()
  // Whoever uploads a file holds a permission of their own on it.
  await prisma.permission.deleteMany({ where: { itemId: id } })
  await prisma.item.update({
    where: { id },
    data: {
      ownerId: OTHER_USER_ID,
      driveId: OTHER_DRIVE_ID,
      permissions: {
        create: { id: `perm_${id.slice(-20)}`, roles: 'read', users: { connect: { id: TEST_USER_ID } } },
      },
    },
  })
}

const card = (page: Page, name: string) =>
  page.locator('[data-slot="item-card"]').filter({ hasText: name })

const row = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })

/** Opens a card's menu; a click before hydration does nothing, so it retries. */
async function openMenu(page: Page, name: string) {
  await expect(async () => {
    if (!(await row(page, 'Activity').isVisible())) {
      await card(page, name).hover()
      await page.getByRole('button', { name: `Actions for ${name}` }).click()
    }
    await expect(row(page, 'Activity')).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 20_000 })
}

const made: string[] = []
// The root folder is shared: other specs look for their files on its first page.
test.afterEach(async () => {
  const prisma = await db()
  for (const id of made.splice(0)) {
    await prisma.item.deleteMany({ where: { parentId: id } })
    await prisma.item.deleteMany({ where: { id } })
  }
})

/** A folder of the test's own, open, with `inside` folders in it. */
async function openFolder(page: Page, label: string, inside: string[]) {
  const run = `${label}-${Date.now()}`
  const folderId = await createEmptyFolder(page, `e2e-refused-${run}`)
  made.push(folderId)
  const names = inside.map((name) => `${name}-${run}`)
  const ids: string[] = []
  for (const name of names) ids.push(await createEmptyFolder(page, name, folderId))
  const url = `/${TEST_USER_ID}/stash/folders/${folderId}?layout=grid`
  await page.goto(url)
  return { folderId, names, ids, path: `/stash/folders/${folderId}` }
}

/** The refusal is on screen, whole, and close to `control`. */
async function expectBeside(page: Page, control: Locator, text: RegExp | string = NO_ACCESS) {
  const note = page.getByRole('alert').filter({ hasText: text })
  await expect(note).toBeVisible()
  const [a, b] = [(await note.boundingBox())!, (await control.boundingBox())!]
  const gap = Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height), 0)
  expect(gap, 'the message is beside its control').toBeLessThan(24)
  const { width, height } = page.viewportSize()!
  expect(a.x).toBeGreaterThanOrEqual(0)
  expect(a.x + a.width).toBeLessThanOrEqual(width)
  expect(a.y + a.height).toBeLessThanOrEqual(height)
  return note
}

test.describe('a card', () => {
  for (const action of ['Favorite', 'Pin', 'Lock', 'Trash']) {
    test(`${action} refused says why beside its menu, until dismissed`, async ({ page }) => {
      const { names, ids, path } = await openFolder(page, action, ['card'])
      await openMenu(page, names[0])
      await gone(ids[0])
      await row(page, action).click()
      const button = page.getByRole('button', { name: `Actions for ${names[0]}` })
      const note = await expectBeside(page, button)
      await expect(page.getByRole('menu')).toHaveCount(0)
      expect(page.url()).toContain(path)
      await page.keyboard.press('Escape')
      await expect(note).toHaveCount(0)
    })
  }

  test('Rename refused keeps its window, the new name and the page', async ({ page }) => {
    const { names, ids, path } = await openFolder(page, 'rename', ['card'])
    await openMenu(page, names[0])
    await row(page, 'Rename').click()
    const dialog = page.getByRole('dialog', { name: 'Rename item' })
    await dialog.getByRole('textbox').fill('A better name')
    await gone(ids[0])
    await dialog.getByRole('button', { name: 'Rename' }).click()
    await expect(dialog.getByRole('alert')).toHaveText(NO_ACCESS)
    await expect(dialog.getByRole('textbox')).toHaveValue('A better name')
    expect(page.url()).toContain(path)
  })

  test('Rename done closes its window and shows the new name', async ({ page }) => {
    const { names } = await openFolder(page, 'renamed', ['card'])
    await openMenu(page, names[0])
    await row(page, 'Rename').click()
    const dialog = page.getByRole('dialog', { name: 'Rename item' })
    const name = `renamed-${Date.now()}`
    await dialog.getByRole('textbox').fill(name)
    await dialog.getByRole('button', { name: 'Rename' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(card(page, name)).toBeVisible()
  })

  test('Move refused keeps its window open and says why', async ({ page }) => {
    const { names, ids, path } = await openFolder(page, 'move', ['card'])
    await openMenu(page, names[0])
    await row(page, 'Move').click()
    const dialog = page.getByRole('dialog', { name: names[0] })
    const move = dialog.getByRole('button', { name: 'Move to top level' })
    await expect(move).toBeEnabled()
    await gone(ids[0])
    await move.click()
    await expect(dialog.getByRole('alert')).toHaveText(NO_ACCESS)
    expect(page.url()).toContain(path)
  })

  test('dropped on a folder that refuses it, the folder says why', async ({ page }) => {
    const { names, ids, path } = await openFolder(page, 'drop', ['card', 'target'])
    await expect(card(page, names[1])).toBeVisible()
    await page.waitForLoadState('networkidle')
    await gone(ids[1])
    await card(page, names[0]).dragTo(card(page, names[1]))
    await expectBeside(page, card(page, names[1]))
    expect(page.url()).toContain(path)
  })

  test('Download refused says why beside its menu', async ({ page }) => {
    const { id, name } = await uploadImage(page, 'download')
    await page.reload()
    await openMenu(page, name)
    await gone(id)
    await row(page, 'Download').click()
    await expectBeside(page, page.getByRole('button', { name: `Actions for ${name}` }), 'Some files are unavailable')
  })
})

test('the toolbar says why its Trash was refused, and keeps the selection', async ({ page }) => {
  const { names, ids } = await openFolder(page, 'toolbar', ['one', 'two'])
  await expect(async () => {
    await card(page, names[0]).hover()
    await card(page, names[0]).getByRole('checkbox').click()
    await expect(page.getByText('1 selected')).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 20_000 })
  await gone(ids[0])
  const trash = page.getByRole('button', { name: 'Trash', exact: true })
  await trash.click()
  await expectBeside(page, trash)
  await expect(page.getByText('1 selected')).toBeVisible()
})

test.describe('the new-folder window', () => {
  const open = async (page: Page) => {
    const dialog = page.getByRole('dialog', { name: 'New folder' })
    await expect(async () => {
      if (!(await dialog.isVisible())) {
        await page.getByRole('button', { name: 'New and upload' }).click()
        await page.getByRole('button', { name: 'New folder' }).click({ timeout: 1000 })
      }
      await expect(dialog).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 20_000 })
    return dialog
  }

  test('refused, stays open with the name and the reason', async ({ page }) => {
    const { folderId } = await openFolder(page, 'new', [])
    const dialog = await open(page)
    await dialog.getByRole('textbox').fill('Invoices')
    await lookOnly(folderId)
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog.getByRole('alert')).toHaveText(NO_ACCESS)
    await expect(dialog.getByRole('textbox')).toHaveValue('Invoices')
  })

  test('done, closes and shows the folder', async ({ page }) => {
    await openFolder(page, 'new-done', [])
    const dialog = await open(page)
    await dialog.getByRole('textbox').fill('Invoices')
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(card(page, 'Invoices')).toBeVisible()
  })
})

test.describe('a collection', () => {
  const create = async (name: string) => {
    const { randomUUID } = await import('node:crypto')
    const id = `item_e2e_refused_${randomUUID().slice(0, 8)}`
    await (await db()).item.create({
      data: { id, name, type: 'collection', ownerId: TEST_USER_ID, driveId: E2E_DRIVE_ID },
    })
    return id
  }
  const menu = async (page: Page) => {
    const button = page.getByRole('button', { name: 'Collection actions' })
    await expect(async () => {
      if (!(await row(page, 'Rename').isVisible())) await button.click()
      await expect(row(page, 'Rename')).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 20_000 })
    return button
  }

  test('Rename refused keeps its window and the page', async ({ page }) => {
    const id = await create('Refused rename')
    await page.goto(`/${TEST_USER_ID}/stash/collections/${id}`)
    await menu(page)
    await row(page, 'Rename').click()
    const dialog = page.getByRole('dialog', { name: 'Rename collection' })
    await dialog.getByRole('textbox').fill('Another name')
    await lookOnly(id)
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog.getByRole('alert')).toHaveText(NO_ACCESS)
    await expect(page.locator('h1', { hasText: 'Refused rename' })).toBeAttached()
  })

  test('Move to trash refused says why beside its menu', async ({ page }) => {
    const id = await create('Refused trash')
    await page.goto(`/${TEST_USER_ID}/stash/collections/${id}`)
    const button = await menu(page)
    await row(page, 'Move to trash').click()
    await lookOnly(id)
    await page.getByRole('alertdialog').getByRole('button', { name: 'Move to trash' }).click()
    await expectBeside(page, button)
    await expect(page.locator('h1', { hasText: 'Refused trash' })).toBeVisible()
  })

  test('Add items refused keeps the picker open with the files still picked', async ({ page }) => {
    const id = await create('Refused add')
    await page.goto(`/${TEST_USER_ID}/stash/collections/${id}?add=1`)
    const dialog = page.getByRole('dialog', { name: /^Add to/ })
    await expect(async () => {
      await dialog.getByRole('button', { name: 'Select all' }).first().click()
      await expect(dialog.getByText(/files? selected/)).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 20_000 })
    await lookOnly(id)
    await dialog.getByRole('button', { name: /^Add \d+ files?$/ }).click()
    await expect(dialog.getByRole('alert')).toHaveText(NO_ACCESS)
    await expect(dialog.getByText(/files? selected/)).toBeVisible()
  })

  test('New collection done closes its window and lists it', async ({ page }) => {
    const name = `Refused none ${Date.now()}`
    await page.goto(`/${TEST_USER_ID}/stash/collections`)
    const dialog = page.getByRole('dialog', { name: 'New collection' })
    await expect(async () => {
      if (!(await dialog.isVisible()))
        await page.getByRole('button', { name: /New collection/ }).first().click()
      await expect(dialog).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 20_000 })
    await dialog.getByRole('textbox').fill(name)
    await dialog.getByRole('button', { name: 'Create collection' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText(name).first()).toBeVisible()
    await (await db()).item.deleteMany({ where: { name } })
  })
})

/** A picture of the test's own, uploaded for real. */
async function uploadImage(page: Page, label: string) {
  const { folderId } = await openFolder(page, label, [])
  const name = `refused-${label}-${Date.now()}.png`
  await new UploadPage(page).dropRealFiles([{ name, kind: 'png' }])
  const prisma = await db()
  const find = () => prisma.item.findFirst({ where: { name, parentId: folderId }, select: { id: true } })
  await expect.poll(find, { timeout: 60_000 }).toBeTruthy()
  return { folderId, name, id: (await find())!.id }
}

async function openFilePage(page: Page, label: string) {
  const { folderId, id } = await uploadImage(page, label)
  await page.goto(`/${TEST_USER_ID}/stash/folders/${folderId}/files/${id}`)
  const tools = page.getByRole('toolbar', { name: 'File actions' })
  const openTools = () =>
    expect(async () => {
      if (!(await row(page, 'Rename').isVisible()))
        await tools.getByRole('button', { name: 'More', exact: true }).click()
      await expect(row(page, 'Rename')).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 20_000 })
  return { id, tools, openTools }
}

test('the file page says why Rename was refused', async ({ page }) => {
  const { id, openTools } = await openFilePage(page, 'page')
  await openTools()
  await row(page, 'Rename').click()
  const dialog = page.getByRole('dialog', { name: 'Rename item' })
  await lookOnly(id)
  await dialog.getByRole('button', { name: 'Rename' }).click()
  await expect(dialog.getByRole('alert')).toHaveText(NO_ACCESS)
  expect(page.url()).toContain(id)
})

test('the file page says why Trash was refused', async ({ page }) => {
  const { tools, id, openTools } = await openFilePage(page, 'trash')
  await openTools()
  await lookOnly(id)
  await row(page, 'Trash').click()
  await expectBeside(page, tools)
  expect(page.url()).toContain(id)
})

test('the gallery says why Pin was refused', async ({ page }) => {
  const { id, name } = await uploadImage(page, 'gallery')
  await page.goto(`/${TEST_USER_ID}/stash/images`)
  const tile = page.locator('[data-slot="gallery-tile"]').filter({ hasText: name })
  await expect(tile).toBeVisible()
  await page.waitForLoadState('networkidle')
  await tile.hover()
  await gone(id)
  const pin = tile.getByRole('button', { name: 'Pin' })
  await pin.click()
  await expectBeside(page, pin)
})
