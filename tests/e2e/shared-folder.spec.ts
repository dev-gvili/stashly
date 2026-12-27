import '@dotenvx/dotenvx/config'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test as base, expect } from './fixtures'
import { TEST_USER_ID } from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'
import { writeSessionFile } from './helpers/session'
import { deleteTestBucket } from './e2e-bucket'

/**
 * A folder shared between two accounts, from the invitation to the day one of
 * them is removed or leaves: the owner in one browser, a guest who has never
 * used the app in another. Real invitations, files and storage. The rule is
 * docs/shared-folders-plan.md; its cases one by one are in
 * `shared-folder-access.test.ts` and `shared-folder-sharing.test.ts`.
 */

// Playwright compiles tests to CommonJS; the generated client is ESM.
const db = async () =>
  (await import('../../app/.server/db')).prisma as unknown as PrismaClient

interface Guest {
  id: string
  name: string
  email: string
  page: Page
}

const test = base.extend<{ guest: Guest }>({
  guest: async ({ browser }, use, info) => {
    const prisma = await db()
    const run = randomUUID().slice(0, 8)
    const id = `usr_e2e_guest_${run}`
    const user = { id, name: `Guest ${run}`, email: `e2e-guest-${run}@stashly.test` }
    const plan = await prisma.storagePlan.findFirstOrThrow({ where: { type: 'free' } })
    await prisma.user.create({ data: { ...user, emailVerified: true, storagePlanId: plan.id } })
    const token = randomUUID()
    await prisma.session.create({
      data: {
        id: `ses_${id}`,
        token,
        userId: id,
        expiresAt: new Date(Date.now() + 86_400_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    })
    const file = info.outputPath('guest-session.json')
    await writeSessionFile(file, token)
    const context = await browser.newContext({ storageState: file })
    await use({ ...user, page: await context.newPage() })
    await context.close()
    // Opening the app gave them a bucket of their own, as it does a new account.
    const { bucket } = await prisma.user.findUniqueOrThrow({ where: { id }, select: { bucket: true } })
    if (bucket.includes('guest')) await deleteTestBucket(bucket)
    await prisma.invitation.deleteMany({ where: { recipients: { some: { email: user.email } } } })
    await prisma.item.deleteMany({ where: { ownerId: id } })
    await prisma.user.delete({ where: { id } })
  },
})

const card = (page: Page, name: string) =>
  page.locator('[data-slot="item-card"]').filter({ hasText: name })

/** Opens a card's menu; a click before hydration does nothing, so it retries. */
async function openMenu(page: Page, name: string) {
  const preview = page.getByRole('menuitem', { name: 'Preview', exact: true })
  await expect(async () => {
    if (!(await preview.isVisible())) {
      await card(page, name).hover()
      await page.getByRole('button', { name: `Actions for ${name}` }).click()
    }
    await expect(preview).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 20_000 })
  return page.getByRole('menuitem').allTextContents()
}

/**
 * Picks a row of a card's menu that opens a dialog. A thumbnail that lands
 * meanwhile redraws the card and closes its menu, so it retries.
 */
async function pick(page: Page, name: string, row: string) {
  await expect(async () => {
    await openMenu(page, name)
    await page.getByRole('menuitem', { name: row, exact: true }).click({ timeout: 2000 })
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 30_000 })
}

const folderUrl = (me: string, folderId: string) =>
  `/${me}/stash/folders/${folderId}?layout=grid&take=100`

/** The owner's folder with a photo and a PDF in it, really uploaded. */
async function makeFolder(page: Page) {
  const run = `shared-${Date.now()}`
  const folderId = await createEmptyFolder(page, run)
  await page.goto(folderUrl(TEST_USER_ID, folderId))
  const photo = `${run}-photo.jpg`
  await new UploadPage(page).dropFilesFromDisk([
    { path: path.join(process.cwd(), 'tests/e2e/assets/parallax/coral-reef.jpg'), name: photo, type: 'image/jpeg' },
    { path: path.join(process.cwd(), 'tests/e2e/assets/tripwire/payslip.pdf'), name: `${run}.pdf`, type: 'application/pdf' },
  ])
  const prisma = await db()
  await expect
    .poll(() => prisma.item.count({ where: { parentId: folderId } }), { timeout: 60_000 })
    .toBe(2)
  return { run, folderId, photo }
}

/** The owner invites the guest in the share window, and the guest accepts. */
async function invite(owner: Page, guest: Guest, folder: string, role: 'Can view' | 'Can edit') {
  await owner.goto(`/${TEST_USER_ID}/stash/all?layout=grid&take=100`)
  await pick(owner, folder, 'Share')
  const dialog = owner.getByRole('dialog')
  await dialog.getByLabel('Add recipient emails').fill(guest.email)
  await owner.keyboard.press('Enter')
  if (role === 'Can edit') {
    await dialog.getByRole('button', { name: 'Can view' }).first().click()
    await owner.getByRole('menuitem', { name: 'Can edit' }).click()
  }
  await dialog.getByRole('button', { name: /^Send/ }).click()
  await expect(dialog.getByRole('button', { name: 'Sent invitations 1' })).toBeVisible()
  await owner.keyboard.press('Escape')

  await guest.page.goto(`/${guest.id}/stash/invitations`)
  await expect(async () => {
    await guest.page.getByRole('button', { name: 'Accept' }).first().click({ timeout: 2000 })
    await expect
      .poll(async () => (await db()).invitationRecipient.count({ where: { email: guest.email, status: 'accepted' } }), { timeout: 3000 })
      .toBe(1)
  }).toPass({ timeout: 30_000 })
}

test('a guest who can edit works in the folder; the owner keeps the work and ends the access', async ({
  page,
  guest,
}) => {
  test.setTimeout(180_000)
  const prisma = await db()
  const { run, folderId, photo } = await makeFolder(page)
  await invite(page, guest, run, 'Can edit')

  // The guest finds it under Shares, opens it and opens a file in it.
  await guest.page.goto(`/${guest.id}/stash/shares`)
  await expect(card(guest.page, run)).toBeVisible()
  await guest.page.goto(folderUrl(guest.id, folderId))
  await expect(card(guest.page, photo)).toBeVisible()
  // Its path starts here: the owner's root above it is not theirs to see.
  await expect(guest.page.getByText('E2E Root')).toHaveCount(0)

  // Someone else's file: everything but Trash and Lock.
  const theirs = await openMenu(guest.page, photo)
  expect(theirs).toEqual(expect.arrayContaining(['Share', 'Move', 'Rename']))
  expect(theirs).not.toContain('Trash')
  expect(theirs).not.toContain('Lock')
  await guest.page.keyboard.press('Escape')

  // They upload into it, and may move that to Trash.
  const work = `${run}-work.md`
  await new UploadPage(guest.page).dropFilesFromDisk([
    { path: path.join(process.cwd(), 'docs/search.md'), name: work, type: 'text/markdown' },
  ])
  const filed = () => prisma.item.findFirst({ where: { parentId: folderId, name: work } })
  await expect.poll(filed, { timeout: 60_000 }).toBeTruthy()
  const item = (await filed())!
  await guest.page.goto(folderUrl(guest.id, folderId))
  expect(await openMenu(guest.page, work)).toContain('Trash')
  await guest.page.keyboard.press('Escape')

  // In the share window an editor sees who is in, and can't change it.
  await pick(guest.page, photo, 'Share')
  const guestDialog = guest.page.getByRole('dialog')
  await expect(guestDialog.getByText(`Through the folder ${run}`)).toBeVisible({ timeout: 30_000 })
  await expect(guestDialog.getByRole('button', { name: /^Remove access/ })).toHaveCount(0)
  await guest.page.keyboard.press('Escape')

  // The owner opens it: it is theirs, on their drive.
  await page.goto(`/${TEST_USER_ID}/stash/folders/${folderId}/files/${item.id}`)
  await expect(page.getByRole('heading', { name: 'Search: queries and list filters' })).toBeVisible({ timeout: 30_000 })
  const owner = await prisma.user.findUniqueOrThrow({ where: { id: TEST_USER_ID }, select: { driveId: true } })
  expect(item.driveId).toBe(owner.driveId)

  // The owner removes them, in the share window.
  await page.goto(`/${TEST_USER_ID}/stash/all?layout=grid&take=100`)
  await pick(page, run, 'Share')
  await page.getByRole('button', { name: `Remove access for ${guest.name}` }).click()
  await expect(page.getByRole('button', { name: `Remove access for ${guest.name}` })).toHaveCount(0)

  // They are out of all of it, their own upload too, and the owner still has it.
  for (const url of [folderUrl(guest.id, folderId), `/${guest.id}/stash/folders/${folderId}/files/${item.id}`]) {
    expect((await guest.page.goto(url))!.status(), url).toBe(403)
  }
  await guest.page.goto(`/${guest.id}/stash/shares`)
  await expect(guest.page.getByText('Nothing shared with you yet')).toBeVisible()
  await page.goto(folderUrl(TEST_USER_ID, folderId))
  await expect(card(page, work)).toBeVisible()
})

test('a guest who can only view changes nothing, and leaves with a copy', async ({ page, guest }) => {
  test.setTimeout(180_000)
  const prisma = await db()
  const { run, folderId, photo } = await makeFolder(page)
  await invite(page, guest, run, 'Can view')

  await guest.page.goto(folderUrl(guest.id, folderId))
  await expect(card(guest.page, photo)).toBeVisible()
  // Nothing to add with, and a menu without a change in it.
  await expect(guest.page.getByRole('button', { name: 'New and upload' })).toHaveCount(0)
  const rows = await openMenu(guest.page, photo)
  expect(rows).toEqual(expect.arrayContaining(['Preview', 'Download', 'Favorite']))
  for (const row of ['Share', 'Lock', 'Move', 'Rename', 'Trash']) expect(rows).not.toContain(row)
  // Every heading in the menu has a row under it.
  await expect(guest.page.getByRole('menu').getByText('Information')).toBeVisible()
  await expect(guest.page.getByRole('menu').getByText('Organize')).toHaveCount(0)
  await guest.page.keyboard.press('Escape')

  // The file opens, with the same menu.
  const file = await prisma.item.findFirstOrThrow({ where: { parentId: folderId, name: photo } })
  await guest.page.goto(`/${guest.id}/stash/folders/${folderId}/files/${file.id}`)
  const more = guest.page.getByRole('toolbar', { name: 'File actions' }).getByRole('button', { name: 'More' })
  await expect(async () => {
    await more.click()
    await expect(guest.page.getByRole('menuitem', { name: 'Add to collection' })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 20_000 })
  for (const row of ['Share', 'Rename', 'Move', 'Trash']) {
    await expect(guest.page.getByRole('menuitem', { name: row, exact: true })).toHaveCount(0)
  }

  // Leaving, with a copy of the folder first.
  await guest.page.goto(`/${guest.id}/stash/shares`)
  await pick(guest.page, run, 'Leave')
  const dialog = guest.page.getByRole('dialog')
  await dialog.getByRole('checkbox').click()
  await dialog.getByRole('button', { name: 'Save a copy and leave' }).click()
  await expect(guest.page.getByText('Nothing shared with you yet')).toBeVisible()

  expect((await guest.page.goto(folderUrl(guest.id, folderId)))!.status()).toBe(403)
  const mine = await prisma.user.findUniqueOrThrow({ where: { id: guest.id }, select: { driveId: true } })
  const copy = await prisma.item.findFirstOrThrow({ where: { driveId: mine.driveId!, name: run } })
  await guest.page.goto(folderUrl(guest.id, copy.id))
  await expect(card(guest.page, photo)).toBeVisible()
  // The owner lost nothing.
  await page.goto(folderUrl(TEST_USER_ID, folderId))
  await expect(card(page, photo)).toBeVisible()
})
