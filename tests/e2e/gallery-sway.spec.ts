import '@dotenvx/dotenvx/config'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { TEST_USER_ID, E2E_GALLERY_IMAGES } from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/**
 * The Images page's depth sway: a seeded image with a saved depth map and
 * colour copy gets a canvas over its thumbnail that the sway worker draws and
 * moves; images without a map get none, and reduced motion starts nothing.
 *
 * The two files are real objects in the E2E user's bucket, where the Parallax
 * feature saves them (`depth/{id}.png` and `depth/{id}.webp`), so the page
 * finds them through the loader's real `ListObjectsV2`. They're made in the
 * browser (a WebP needs an encoder) and removed after the file's tests.
 */

const [WITH_MAP, ...WITHOUT_MAP] = E2E_GALLERY_IMAGES
const imagesUrl = `/${TEST_USER_ID}/stash/images`

// The app modules read their credentials when they load, after dotenv ran.
const app = async () => {
  const [{ prisma }, { s3 }, sdk] = await Promise.all([
    import('../../app/.server/db'),
    import('../../app/.server/s3'),
    import('@aws-sdk/client-s3'),
  ])
  return { prisma: prisma as unknown as PrismaClient, s3, sdk }
}

const depthKeys = [`depth/${WITH_MAP.id}.png`, `depth/${WITH_MAP.id}.webp`]

async function bucketOf(itemId: string) {
  const { prisma } = await app()
  const file = await prisma.file.findUnique({
    where: { itemId },
    select: { bucket: true },
  })
  if (!file?.bucket)
    throw new Error('the seeded gallery image has no file bucket')
  return file.bucket
}

/**
 * A depth map (left far, right near) and a checkered colour copy in the image's
 * 16:9 shape, encoded by the browser. Base64, to cross from the page to Node.
 */
async function makeDepthFiles(
  page: Page
): Promise<{ png: string; webp: string }> {
  return page.evaluate(async () => {
    const encode = async (canvas: OffscreenCanvas, type: string) => {
      const bytes = new Uint8Array(
        await (await canvas.convertToBlob({ type, quality: 0.9 })).arrayBuffer()
      )
      let text = ''
      for (const byte of bytes) text += String.fromCharCode(byte)
      return btoa(text)
    }
    const depth = new OffscreenCanvas(256, 144)
    const d = depth.getContext('2d')!
    const ramp = d.createLinearGradient(0, 0, 256, 0)
    ramp.addColorStop(0, '#000')
    ramp.addColorStop(1, '#fff')
    d.fillStyle = ramp
    d.fillRect(0, 0, 256, 144)

    const color = new OffscreenCanvas(512, 288)
    const c = color.getContext('2d')!
    for (let y = 0; y < 288; y += 16) {
      for (let x = 0; x < 512; x += 16) {
        c.fillStyle = (x + y) % 32 === 0 ? '#e11d48' : '#0ea5e9'
        c.fillRect(x, y, 16, 16)
      }
    }
    return {
      png: await encode(depth, 'image/png'),
      webp: await encode(color, 'image/webp'),
    }
  })
}

async function putDepthFiles(page: Page) {
  const { s3, sdk } = await app()
  const bucket = await bucketOf(WITH_MAP.id)
  const files = await makeDepthFiles(page)
  await s3.send(
    new sdk.PutObjectCommand({
      Bucket: bucket,
      Key: depthKeys[0],
      Body: Buffer.from(files.png, 'base64'),
      ContentType: 'image/png',
    })
  )
  await s3.send(
    new sdk.PutObjectCommand({
      Bucket: bucket,
      Key: depthKeys[1],
      Body: Buffer.from(files.webp, 'base64'),
      ContentType: 'image/webp',
    })
  )
}

async function openGallery(page: Page) {
  // Waterfall, zoom 3, by date: the defaults, so every seeded tile is on screen.
  await page.goto(`${imagesUrl}?layout=waterfall`)
  await page.waitForSelector('[data-sidebar="sidebar"]', { timeout: 15000 })
  await expect(
    page.getByRole('heading', { name: 'Gallery', level: 1 })
  ).toBeVisible()
}

const tile = (page: Page, name: string) =>
  page.locator('[data-slot="gallery-tile"]').filter({
    has: page
      .getByRole('link', { name, exact: true })
      .or(page.getByRole('button', { name, exact: true })),
  })

const swayWorkers = (page: Page) =>
  page.workers().filter((w) => w.url().includes('depth-sway'))

test.describe('Images gallery depth sway', () => {
  // A page load, two S3 PUTs and the gallery: 13-23 s on the dev server, and a
  // cold first load ran past the default 30 s in the Stop hook (7 Dec).
  test.describe.configure({ timeout: 60_000 })

  test.beforeEach(async ({ page }) => {
    await page.context().clearCookies({ name: 'stashly-gallery' })
    await page.goto('/auth/sign-in')
    await putDepthFiles(page)
  })

  test.afterAll(async () => {
    const { s3, sdk } = await app()
    const bucket = await bucketOf(WITH_MAP.id)
    await s3.send(
      new sdk.DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: depthKeys.map((Key) => ({ Key })) },
      })
    )
  })

  test('an image with a depth map sways over its thumbnail; images without one keep the thumbnail', async ({
    page,
  }) => {
    await openGallery(page)

    const canvas = tile(page, WITH_MAP.name).locator(
      'canvas[data-slot="gallery-sway"]'
    )
    await expect(canvas).toHaveCount(1)
    for (const img of WITHOUT_MAP) {
      await expect(tile(page, img.name)).toBeVisible()
      await expect(
        tile(page, img.name).locator('canvas[data-slot="gallery-sway"]')
      ).toHaveCount(0)
    }

    // It fades in after the sway worker's first frame (one worker for the page).
    await expect(canvas).toHaveCSS('opacity', '1', { timeout: 20000 })
    await expect(canvas).not.toHaveClass(/\bhidden\b/)
    expect(swayWorkers(page)).toHaveLength(1)

    // It moves: one orbit takes 6 s, so frames 1.5 s apart differ.
    const first = await canvas.screenshot()
    await expect
      .poll(
        async () => Buffer.compare(first, await canvas.screenshot()) !== 0,
        { timeout: 5000 }
      )
      .toBe(true)
  })

  test('reduced motion starts no sway: no canvas and no worker', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openGallery(page)

    await expect(tile(page, WITH_MAP.name)).toBeVisible()
    // Give the loader's streamed depth list time to arrive before checking nothing came of it.
    await page.waitForLoadState('networkidle')
    await expect(page.locator('canvas[data-slot="gallery-sway"]')).toHaveCount(
      0
    )
    expect(swayWorkers(page)).toHaveLength(0)
  })
})

/**
 * The whole path with a real picture: `alpine-dusk.jpg` (a layered vector
 * scene drawn for this test, `tests/e2e/assets/parallax/`) is dropped byte for
 * byte into the upload panel, and its depth map is saved through the route the
 * Parallax feature uses (`/api/depth-map/:itemId?intent=presign`, then the two
 * PUTs). The map and colour copy are what Depth Anything V3 made from that
 * picture on a WebGPU machine: CI's headless Chromium has no WebGPU to run it.
 */
test.describe('Images gallery depth sway — a real uploaded picture', () => {
  test.describe.configure({ timeout: 120_000 })

  const assets = path.join(process.cwd(), 'tests/e2e/assets/parallax')

  test('an uploaded photo whose depth map is saved sways in the gallery', async ({
    page,
  }, testInfo) => {
    const name = `parallax-alpine-dusk-${Date.now().toString(36)}.jpg`
    const upload = new UploadPage(page)
    const folderId = await createEmptyFolder(
      page,
      `e2e-parallax-${Date.now().toString(36)}`
    )
    await upload.gotoFolder(TEST_USER_ID, folderId)
    await upload.dropFilesFromDisk([
      { path: path.join(assets, 'alpine-dusk.jpg'), name, type: 'image/jpeg' },
    ])
    await upload.waitForItemCreated(name)

    const { prisma } = await app()
    const item = await prisma.item.findFirst({
      where: { name, ownerId: TEST_USER_ID },
      select: { id: true },
    })
    expect(item, 'the uploaded picture has no item row').toBeTruthy()

    const presign = await page.request.get(
      `/api/depth-map/${encodeURIComponent(item!.id)}?intent=presign`
    )
    expect(presign.ok(), `presign answered ${presign.status()}`).toBe(true)
    const { uploadUrl, colorUploadUrl } = (await presign.json()) as {
      uploadUrl: string
      colorUploadUrl: string
    }
    const put = async (url: string, file: string, type: string) => {
      const res = await fetch(url, {
        method: 'PUT',
        body: await readFile(path.join(assets, file)),
        headers: { 'Content-Type': type },
      })
      expect(res.ok, `PUT ${file} answered ${res.status}`).toBe(true)
    }
    await put(colorUploadUrl, 'alpine-dusk.color.webp', 'image/webp')
    await put(uploadUrl, 'alpine-dusk.depth.png', 'image/png')

    // The gallery lists only files with a stored thumbnail, and leaving the page
    // cancels the save that records it (CI, 25 Dec: the photo was never listed).
    await expect
      .poll(
        () =>
          prisma.thumbnail.count({
            where: { itemId: item!.id, bucket: { not: null } },
          }),
        { message: 'the thumbnail was never saved', timeout: 30_000 }
      )
      .toBeGreaterThan(0)

    await page.context().clearCookies({ name: 'stashly-gallery' })
    await openGallery(page)
    const canvas = tile(page, name).locator('canvas[data-slot="gallery-sway"]')
    await expect(canvas).toHaveCount(1, { timeout: 20000 })
    await expect(canvas).toHaveCSS('opacity', '1', { timeout: 20000 })
    await expect(canvas).not.toHaveClass(/\bhidden\b/)

    const first = await canvas.screenshot()
    await testInfo.attach('sway-frame-1', {
      body: first,
      contentType: 'image/png',
    })
    let later = first
    await expect
      .poll(
        async () => {
          later = await canvas.screenshot()
          return Buffer.compare(first, later) !== 0
        },
        { timeout: 5000 }
      )
      .toBe(true)
    await testInfo.attach('sway-frame-2', {
      body: later,
      contentType: 'image/png',
    })
  })
})
