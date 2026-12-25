import '@dotenvx/dotenvx/config'
import path from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { test as base, expect } from './fixtures'
import { TEST_USER_ID } from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/**
 * A video's page on a phone, used by touch: every control can be reached and
 * pressed, a tap on the picture never pauses, and Trash answers and leaves.
 *
 * Real clips, uploaded through the New panel and played from storage. Their
 * source and licence are in `assets/video/README.md`.
 */

const UPRIGHT = { width: 390, height: 844 }
const SMALL = { width: 375, height: 667 }
const SIDEWAYS = { width: 844, height: 390 }

/** The signed-in user on a touch screen, which the shared fixture isn't. */
const test = base.extend<{ phone: Page }>({
  phone: async ({ browser }, use, testInfo) => {
    const index = testInfo.parallelIndex
    const context = await browser.newContext({
      viewport: UPRIGHT,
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

/** Uploads a clip into a folder of its own and returns its page's URL. */
async function uploadClip(page: Page, clip: 'landscape' | 'portrait') {
  const run = `${clip}-${Date.now()}`
  const name = `${run}.webm`
  const folderId = await createEmptyFolder(page, `e2e-video-${run}`)
  const folderUrl = `/${TEST_USER_ID}/stash/folders/${folderId}`
  await page.goto(`${folderUrl}?layout=grid`)
  await new UploadPage(page).dropFilesFromDisk([
    {
      path: path.join(process.cwd(), 'tests/e2e/assets/video', `${clip}.webm`),
      name,
      type: 'video/webm',
    },
  ])
  // Playwright compiles tests to CommonJS; the generated client is ESM.
  const { prisma } = await import('../../app/.server/db')
  const find = () =>
    (prisma as unknown as PrismaClient).item.findFirst({
      where: { name, ownerId: TEST_USER_ID },
      select: { id: true },
    })
  await expect.poll(find, { timeout: 60_000 }).toBeTruthy()
  const { id } = (await find())!
  return { id, folderUrl, url: `${folderUrl}/files/${id}` }
}

/** Opens the page by its address, so the server draws it and React follows. */
async function openVideo(page: Page, url: string) {
  await page.goto(url)
  // The seek bar knows the length only once React is attached to the clip.
  await expect(seekBar(page)).toHaveAttribute('aria-valuemax', /^(9|10)/, {
    timeout: 30_000,
  })
}

const player = (page: Page) =>
  page.locator('[tabindex="0"]').filter({ has: page.locator('video') })
const button = (page: Page, name: string) =>
  player(page).getByRole('button', { name, exact: true }).last()
const seekBar = (page: Page) =>
  player(page).getByRole('slider', { name: 'Seek' })

const clip = (page: Page) =>
  page.locator('video').evaluate((v: HTMLVideoElement) => ({
    paused: v.paused,
    time: v.currentTime,
    muted: v.muted,
    loop: v.loop,
  }))

/** The part of the picture above the play button and the controls. */
async function tapPicture(page: Page) {
  const box = (await page.locator('video').boundingBox())!
  await page.touchscreen.tap(box.x + box.width * 0.2, box.y + box.height * 0.35)
}

/** At least 44px each way, whole on the screen, and on top where it's pressed. */
async function expectPressable(page: Page, target: Locator, label: string) {
  const seen = await target.evaluate((el) => {
    const { x, y, width, height, right, bottom } = el.getBoundingClientRect()
    const top = document.elementFromPoint(x + width / 2, y + height / 2)
    return {
      width,
      height,
      onScreen:
        x >= 0 && y >= 0 && right <= innerWidth && bottom <= innerHeight,
      onTop: !!top && (el.contains(top) || top.contains(el)),
    }
  })
  expect(seen.width, `${label} width`).toBeGreaterThanOrEqual(43.5)
  expect(seen.height, `${label} height`).toBeGreaterThanOrEqual(43.5)
  expect(seen, label).toMatchObject({ onScreen: true, onTop: true })
}

const CONTROLS = [
  'Back 10 seconds',
  'Play',
  'Forward 10 seconds',
  'Mute',
  'Repeat',
  'Fullscreen',
  'Toggle Item Panel',
]

test('every control fits a phone, upright and on its side', async ({
  phone,
}) => {
  test.setTimeout(120_000)
  for (const shape of ['portrait', 'landscape'] as const) {
    await phone.setViewportSize(UPRIGHT)
    const { url } = await uploadClip(phone, shape)
    for (const size of [UPRIGHT, SMALL, SIDEWAYS]) {
      await phone.setViewportSize(size)
      await openVideo(phone, url)
      const where = `${shape} clip at ${size.width}x${size.height}`
      for (const name of CONTROLS)
        await expectPressable(phone, button(phone, name), `${name}, ${where}`)
      await expectPressable(
        phone,
        player(phone).locator('[data-slot="slider"][aria-label="Seek"]'),
        `Seek, ${where}`
      )
      await expect(
        player(phone).getByRole('button', { name: 'Play', exact: true }),
        `one play button, ${where}`
      ).toHaveCount(1)
      const [back, play, forward, bar] = await Promise.all(
        [
          button(phone, 'Back 10 seconds'),
          button(phone, 'Play'),
          button(phone, 'Forward 10 seconds'),
          player(phone).locator('.grid'),
        ].map(async (part) => {
          const box = (await part.boundingBox())!
          return box.x + box.width / 2
        })
      )
      expect(Math.abs(play - bar), `Play off centre, ${where}`).toBeLessThan(2)
      expect(Math.abs(forward - play - (play - back))).toBeLessThan(2)
      const [full, panel] = await Promise.all(
        ['Fullscreen', 'Toggle Item Panel'].map((name) => button(phone, name).boundingBox())
      )
      expect(panel!.x, `the panel button is last, ${where}`).toBeGreaterThan(full!.x)
      const sideways = await phone.evaluate(
        () => document.documentElement.scrollWidth - innerWidth
      )
      expect(sideways, `sideways scroll, ${where}`).toBeLessThanOrEqual(0)
    }
    if (shape === 'portrait') {
      await phone.setViewportSize(UPRIGHT)
      // It was 108px wide: a tall clip in a wide box.
      const box = (await phone.locator('video').boundingBox())!
      expect(box.width).toBeGreaterThan(250)
    }
  }
})

test('the player works by touch, and a tap on the picture never pauses', async ({
  phone,
}) => {
  test.setTimeout(120_000)
  const { url } = await uploadClip(phone, 'landscape')
  await phone.setViewportSize(SIDEWAYS)
  await openVideo(phone, url)

  const seek = (await player(phone)
    .locator('[data-slot="slider"][aria-label="Seek"]')
    .boundingBox())!
  await phone.touchscreen.tap(seek.x + seek.width / 2, seek.y + seek.height / 2)
  await expect.poll(async () => (await clip(phone)).time).toBeGreaterThan(4)
  await button(phone, 'Back 10 seconds').tap()
  await expect.poll(async () => (await clip(phone)).time).toBe(0)

  await button(phone, 'Repeat').tap()
  await button(phone, 'Mute').tap()
  await expect
    .poll(() => clip(phone))
    .toMatchObject({ loop: true, muted: true })

  await button(phone, 'Play').tap()
  await expect.poll(async () => (await clip(phone)).paused).toBe(false)

  // Left alone the controls go; a tap brings them back, another hides them.
  const controls = player(phone).locator('.grid').locator('../..')
  await expect(controls).toHaveCSS('opacity', '0', { timeout: 10_000 })
  await tapPicture(phone)
  await expect(controls).toHaveCSS('opacity', '1')
  await tapPicture(phone)
  await expect(controls).toHaveCSS('opacity', '0')
  expect((await clip(phone)).paused).toBe(false)

  await tapPicture(phone)
  await expect(controls).toHaveCSS('opacity', '1')
  await button(phone, 'Fullscreen').tap()
  await expect(button(phone, 'Exit fullscreen')).toBeVisible()
  await expect
    .poll(async () => (await player(phone).boundingBox())!.width)
    .toBeGreaterThanOrEqual(SIDEWAYS.width)
})

test('Details opens only when asked, and Trash leaves for the folder', async ({
  phone,
}) => {
  test.setTimeout(120_000)
  const { id, folderUrl, url } = await uploadClip(phone, 'landscape')
  await openVideo(phone, url)
  const more = phone.getByRole('button', { name: 'More', exact: true })
  await expect(phone.getByRole('dialog')).toHaveCount(0)

  await more.tap()
  await phone.getByRole('menuitem', { name: 'Details', exact: true }).tap()
  await expect(phone.getByRole('dialog')).toBeVisible()
  await phone.keyboard.press('Escape')
  await expect(phone.getByRole('dialog')).toHaveCount(0)

  // The player's own button, as every other file page has.
  await button(phone, 'Toggle Item Panel').tap()
  await expect(phone.getByRole('dialog')).toBeVisible()
  expect(await clip(phone)).toMatchObject({ paused: true })
  await phone.keyboard.press('Escape')
  await expect(phone.getByRole('dialog')).toHaveCount(0)

  await more.tap()
  await phone.getByRole('menuitem', { name: 'Trash', exact: true }).tap()
  await expect(phone).toHaveURL(new RegExp(`${folderUrl}(\\?|$)`), {
    timeout: 15_000,
  })
  await expect(phone.getByRole('menuitem')).toHaveCount(0)

  const { prisma } = await import('../../app/.server/db')
  const item = await (prisma as unknown as PrismaClient).item.findUniqueOrThrow(
    {
      where: { id },
      select: { status: true },
    }
  )
  expect(item.status).toBe('trashed')
})
