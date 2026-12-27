import '@dotenvx/dotenvx/config'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test as base, expect } from './fixtures'
import { E2E_ROOT_FOLDER_ID, OTHER_SHARED_ID, TEST_USER_ID } from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/**
 * Opening a share link as someone else: real files uploaded by the signed-in
 * user, links made through `/api/shares`, and a visitor in a browser of their
 * own with no session. The rule-by-rule cases are in `share-visit.test.ts`.
 */
const asset = (file: string) =>
  path.join(process.cwd(), 'tests/e2e/assets', file)

/** Playwright compiles tests to CommonJS; the generated client is ESM. */
const db = async () =>
  (await import('../../app/.server/db')).prisma as unknown as PrismaClient

const test = base.extend<{ visitor: Page }>({
  visitor: async ({ browser }, use) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })
    await use(await context.newPage())
    await context.close()
  },
})

/** A folder holding one real file of every kind a link can show. */
async function uploadFolder(page: Page, dir: string) {
  const run = `share-${Date.now()}`
  const files = [
    {
      path: asset('parallax/coral-reef.jpg'),
      name: `${run}.jpg`,
      type: 'image/jpeg',
    },
    {
      path: asset('parallax/coral-reef.svg'),
      name: `${run}.svg`,
      type: 'image/svg+xml',
    },
    {
      path: asset('tripwire/payslip.pdf'),
      name: `${run}.pdf`,
      type: 'application/pdf',
    },
    {
      path: asset('video/landscape.webm'),
      name: `${run}.webm`,
      type: 'video/webm',
    },
    {
      path: path.join(process.cwd(), 'docs/search.md'),
      name: `${run}.md`,
      type: 'text/markdown',
    },
    {
      path: path.join(process.cwd(), 'app/utils/share-paths.ts'),
      name: `${run}.ts`,
      type: 'text/plain',
    },
    { path: path.join(dir, 'tone.wav'), name: `${run}.wav`, type: 'audio/wav' },
    {
      path: path.join(dir, 'data.bin'),
      name: `${run}.bin`,
      type: 'application/octet-stream',
    },
  ]
  await writeFile(files[6].path, toneWav())
  await writeFile(files[7].path, Buffer.from([0, 159, 146, 150, 1, 2, 3]))
  const folderId = await createEmptyFolder(page, run)
  await page.goto(`/${TEST_USER_ID}/stash/folders/${folderId}?layout=grid`)
  await new UploadPage(page).dropFilesFromDisk(files)
  const prisma = await db()
  await expect
    .poll(() => prisma.item.count({ where: { parentId: folderId } }), {
      timeout: 60_000,
    })
    .toBe(files.length)
  return { run, folderId }
}

/** Half a second of a 440 Hz tone, 16-bit mono. */
function toneWav() {
  const samples = 4000
  const wav = Buffer.alloc(44 + samples * 2)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + samples * 2, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(16000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++)
    wav.writeInt16LE(
      Math.round(Math.sin((i * 2 * Math.PI * 440) / 8000) * 9000),
      44 + i * 2
    )
  return wav
}

async function share(page: Page, form: Record<string, string>) {
  const answer = await page.request.post('/api/shares', {
    form: { intent: 'create_view_link', scope: 'anonymous', ...form },
  })
  expect(answer.ok(), await answer.text()).toBe(true)
  const link = await (
    await db()
  ).shareLink.findFirstOrThrow({
    where: { permission: { some: { itemId: form.itemId } } },
    orderBy: { createdAt: 'desc' },
  })
  // The password never travels back, not even hashed.
  expect(await answer.text()).not.toContain('scrypt')
  return link.id
}

test('a visitor opens a shared folder and every kind of file in it, and nothing else', async ({
  page,
  visitor,
}, info) => {
  test.setTimeout(150_000)
  await mkdir(info.outputDir, { recursive: true })
  const { run, folderId } = await uploadFolder(page, info.outputDir)
  const link = `/s/${await share(page, { itemId: folderId })}`

  const entry = await visitor.goto(link)
  expect(entry!.headers()).toMatchObject({
    'referrer-policy': 'same-origin',
    'x-robots-tag': 'noindex, nofollow',
    'cache-control': 'private, no-store',
  })
  await expect(visitor.getByRole('heading', { name: run })).toBeVisible()
  await visitor.getByRole('link', { name: 'Open folder' }).click()
  await expect(visitor.getByRole('listitem')).toHaveCount(8)

  const open = async (ext: string) => {
    await visitor.goto(`${link}/items/${folderId}`)
    await visitor.getByRole('link', { name: `${run}.${ext}` }).click()
    await expect(
      visitor.getByRole('heading', { name: `${run}.${ext}`, exact: true })
    ).toBeVisible()
  }
  for (const ext of ['jpg', 'svg']) {
    await open(ext)
    const image = visitor.getByRole('img', { name: `${run}.${ext}` })
    await expect
      .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0)
  }
  for (const [ext, tag] of [
    ['webm', 'video'],
    ['wav', 'audio'],
  ]) {
    await open(ext)
    await expect
      .poll(() =>
        visitor.locator(tag).evaluate((el: HTMLMediaElement) => el.duration)
      )
      .toBeGreaterThan(0)
  }
  await open('pdf')
  await expect(
    visitor.getByRole('img', { name: /^Page 1 of/ })
  ).toHaveAttribute('data-rendered', 'true', { timeout: 20_000 })
  await open('md')
  await expect(visitor.locator('.markdown-stage h1').first()).toBeVisible()
  // Its tables are wider than a phone: they scroll, not get cut off.
  await expect(visitor.locator('.markdown-stage')).toHaveCSS(
    'overflow-x',
    'auto'
  )
  await open('ts')
  await expect(visitor.locator('pre')).toContainText(
    'export function safeNextPath'
  )
  await open('bin')
  await expect(
    visitor.getByText("This type of file can't be shown here.")
  ).toBeVisible()

  const downloading = visitor.waitForEvent('download')
  await visitor.getByRole('link', { name: 'Download' }).click()
  expect((await downloading).suggestedFilename()).toBe(`${run}.bin`)

  // Someone else's file, through a link that is perfectly good.
  const outside = await visitor.goto(`${link}/items/${OTHER_SHARED_ID}`)
  expect(outside!.status()).toBe(404)
  await expect(
    visitor.getByRole('heading', { name: "This link isn't available" })
  ).toBeVisible()
})

test('a password is asked for first, and the file is not named before it', async ({
  page,
  visitor,
}) => {
  const itemId = await createEmptyFolder(page, `share-locked-${Date.now()}`)
  const { name } = await (
    await db()
  ).item.findUniqueOrThrow({ where: { id: itemId } })
  const link = `/s/${await share(page, { itemId, password: '1234' })}`

  const locked = await visitor.goto(link)
  expect(locked!.status()).toBe(401)
  expect(await locked!.text()).not.toContain(name)
  // The item's own address asks for the password as well.
  await visitor.goto(`${link}/items/${itemId}`)
  await expect(visitor).toHaveURL(link)

  const field = visitor.getByLabel('Password')
  await field.fill('wrong')
  await visitor.getByRole('button', { name: 'Continue' }).click()
  await expect(visitor.getByRole('alert')).toHaveText(
    'That password is not right.'
  )
  await field.fill('1234')
  await visitor.getByRole('button', { name: 'Continue' }).click()
  await expect(visitor.getByRole('heading', { name })).toBeVisible()
  await visitor.reload()
  await visitor.getByRole('link', { name: 'Open folder' }).click()
  await expect(visitor.getByText('This folder is empty.')).toBeVisible()
})

test('a restricted link sends a visitor to sign in and back', async ({
  page,
  visitor,
}) => {
  const itemId = await createEmptyFolder(page, `share-people-${Date.now()}`)
  const link = `/s/${await share(page, { itemId, scope: 'users' })}`
  await visitor.goto(link)
  await visitor.getByRole('link', { name: 'Sign in' }).click()
  await expect(visitor).toHaveURL(
    `/auth/sign-in?next=${encodeURIComponent(link)}`
  )

  // What the provider is told to come back to. The provider itself is not visited.
  await visitor.route(/github\.com/, (route) => route.abort())
  const asked = visitor.waitForRequest((r) =>
    r.url().includes('/api/auth/sign-in/social')
  )
  await expect(async () => {
    await visitor
      .getByRole('button', { name: /GitHub/ })
      .click({ timeout: 1000 })
    expect((await asked).postDataJSON()).toMatchObject({ callbackURL: link })
  }).toPass({ timeout: 20_000 })

  // Already signed in: the sign-in page goes straight back to the link.
  await page.goto(`/auth/sign-in?next=${encodeURIComponent(link)}`)
  await expect(page).toHaveURL(link)
  await expect(page.getByRole('link', { name: 'Open folder' })).toBeVisible()
  // But never to another site.
  await page.goto('/auth/sign-in?next=//example.com')
  await expect(page).toHaveURL(new RegExp(`/${TEST_USER_ID}/stash`))
})

test('the share window saves an end date and a password together, and can take the password off', async ({
  page,
  visitor,
}) => {
  const name = `share-window-${Date.now()}`
  const itemId = await createEmptyFolder(page, name)
  const id = await share(page, { itemId })
  const prisma = await db()
  const saved = () =>
    prisma.shareLink.findUniqueOrThrow({
      where: { id },
      select: { expiresAt: true, password: true, downloadable: true },
    })
  const setting = (label: string) =>
    page
      .getByRole('menu')
      .locator('div.flex.items-start')
      .filter({ hasText: label })

  const openSettings = async () => {
    await page.goto(
      `/${TEST_USER_ID}/stash/folders/${E2E_ROOT_FOLDER_ID}?layout=grid&take=100`
    )
    const card = page
      .locator('[data-slot="item-card"]')
      .filter({ hasText: name })
    await expect(async () => {
      await card.hover({ timeout: 2000 })
      await card
        .getByRole('button', { name: `Actions for ${name}` })
        .click({ timeout: 2000 })
      await page
        .getByRole('menuitem', { name: 'Share', exact: true })
        .click({ timeout: 2000 })
    }).toPass({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Link settings' }).click()
  }

  await openSettings()
  await setting('Set expiry date').getByRole('switch').click()
  await page.locator('input[type="datetime-local"]').fill('2030-01-02T03:04')
  await setting('Password protect').getByRole('switch').click()
  await page.getByPlaceholder('Set a password').fill('open 1')
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect.poll(async () => (await saved()).expiresAt).toBeTruthy()
  await expect.poll(async () => !!(await saved()).password).toBe(true)
  await visitor.goto(`/s/${id}`)
  await expect(visitor.getByLabel('Password')).toBeVisible()

  // Opened again, the window shows what is saved, and changing one thing
  // leaves the rest.
  await openSettings()
  await expect(setting('Password protect').getByRole('switch')).toBeChecked()
  await expect(page.locator('input[type="datetime-local"]')).toHaveValue(
    '2030-01-02T03:04'
  )
  await setting('Allow download').getByRole('switch').click()
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect.poll(async () => (await saved()).downloadable).toBe(false)
  expect((await saved()).password).toBeTruthy()

  await setting('Password protect').getByRole('switch').click()
  await setting('Set expiry date').getByRole('switch').click()
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect.poll(async () => (await saved()).password).toBeNull()
  expect((await saved()).expiresAt).toBeNull()
  await visitor.reload()
  await expect(visitor.getByRole('heading', { name })).toBeVisible()
})
