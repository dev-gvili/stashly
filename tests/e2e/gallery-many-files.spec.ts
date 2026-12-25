import '@dotenvx/dotenvx/config'
import path from 'node:path'
import type { Page, Request } from '@playwright/test'
import { test, expect } from './fixtures'
import { E2E_DRIVE_ID, TEST_USER_ID } from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/**
 * The gallery of someone with 1,000 photos and videos and no thumbnails yet:
 * it lists all of them, 50 at a time, and makes thumbnails only for the tiles
 * near the screen, two downloads at once.
 *
 * Real photos: 24 from picsum.photos (Unsplash, the site faker.js uses), about
 * 11 megapixels, saved at a phone camera's JPEG quality (2.8-5.7 MB, 3.7 on
 * average). The newest 150 files each have an object of their own in the E2E
 * bucket; the older ones have none, and the test fails if one is asked for.
 */

const PHOTOS = [
  [254, 4032, 2688], [161, 4032, 2693], [511, 4032, 3024], [55, 4032, 2688],
  [478, 4032, 2687], [28, 4032, 2670], [287, 4032, 2677], [268, 4032, 2644],
  [143, 3600, 2385], [384, 4032, 2687], [255, 4032, 2690], [491, 4032, 3274],
  [439, 4032, 2688], [325, 4032, 2670], [299, 4032, 2651], [51, 4032, 2687],
  [197, 4032, 2688], [32, 4032, 3024], [280, 4032, 2688], [142, 4032, 2688],
  [134, 4032, 2670], [277, 4032, 2687], [351, 3994, 2443], [50, 4032, 2688],
] as const
const FILES = 1000
const STORED = 150
/** Every tenth file is a video, so the first screen has both kinds. */
const isVideo = (n: number) => n % 10 === 3
const CLIP = path.join(process.cwd(), 'tests/e2e/assets/video/landscape.webm')

const app = async () => {
  const [{ prisma }, s3, sdk, converters] = await Promise.all([
    import('../../app/.server/db'),
    import('../../app/.server/s3'),
    import('@aws-sdk/client-s3'),
    import('../../app/utils/converters'),
  ])
  return { prisma: prisma as unknown as PrismaClient, s3, sdk, ...converters }
}

/** Runs `work` over `list`, `size` at a time. */
async function inBatches<T>(list: T[], size: number, work: (one: T) => Promise<unknown>) {
  for (let i = 0; i < list.length; i += size) await Promise.all(list.slice(i, i + size).map(work))
}

/** Downloads one photo in the browser, saves it at camera quality and stores it. */
const storePhoto = (page: Page, source: string, uploadUrl: string) =>
  page.evaluate(
    async ([source, uploadUrl]) => {
      const get = async (tries: number): Promise<Response> => {
        const res = await fetch(source).catch(() => null)
        if (res?.ok) return res
        if (tries === 0) throw new Error(`${source} answered ${res?.status ?? 'nothing'}`)
        await new Promise((r) => setTimeout(r, 2000))
        return get(tries - 1)
      }
      const bitmap = await createImageBitmap(await (await get(3)).blob())
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
      const photo = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 })
      const put = await fetch(uploadUrl, { method: 'PUT', body: photo, headers: { 'Content-Type': 'image/jpeg' } })
      if (!put.ok) throw new Error(`storing ${source} answered ${put.status}`)
      return photo.size
    },
    [source, uploadUrl]
  )

const seeded: { ids: string[]; keys: string[]; bucket: string } = { ids: [], keys: [], bucket: '' }

async function seed(page: Page) {
  const { prisma, s3, sdk, toObjectId, getPrefixForModel } = await app()
  const { bucket, rootId } = await prisma.user.findUniqueOrThrow({
    where: { id: TEST_USER_ID },
    select: { bucket: true, rootId: true },
  })
  const run = `e2e-many-${Date.now().toString(36)}`
  seeded.bucket = bucket!

  const originals = PHOTOS.map(([id, w, h]) => ({ url: `https://picsum.photos/id/${id}/${w}/${h}.jpg`, key: `${run}/source-${id}.jpg` }))
  const sizes: number[] = []
  await inBatches(originals, 3, async ({ url, key }) => {
    seeded.keys.push(key)
    sizes.push(await storePhoto(page, url, await s3.getPresignedUrl(bucket!, 'put', key, 900)))
  })
  const { readFile } = await import('node:fs/promises')
  const clip = await readFile(CLIP)

  const now = Date.now()
  const files = Array.from({ length: FILES }, (_, n) => {
    const video = isVideo(n)
    const extension = video ? 'webm' : 'jpg'
    const name = `${run}-${String(n).padStart(4, '0')}.${extension}`
    const id = toObjectId(getPrefixForModel('Item'))
    return { n, id, name, video, extension, key: `${run}/${id}/${name}`, createdAt: new Date(now - n * 60_000) }
  })
  await inBatches(files.slice(0, STORED), 25, async ({ n, key, video }) => {
    seeded.keys.push(key)
    await s3.s3.send(
      video
        ? new sdk.PutObjectCommand({ Bucket: bucket!, Key: key, Body: clip, ContentType: 'video/webm' })
        : new sdk.CopyObjectCommand({ Bucket: bucket!, Key: key, CopySource: `${bucket}/${originals[n % originals.length].key}` })
    )
  })

  seeded.ids = files.map((f) => f.id)
  await prisma.item.createMany({
    data: files.map((f) => ({
      id: f.id,
      name: f.name,
      type: 'file' as const,
      category: f.video ? ('video' as const) : ('image' as const),
      status: 'normal' as const,
      ownerId: TEST_USER_ID,
      driveId: E2E_DRIVE_ID,
      parentId: rootId,
      size: f.video ? clip.length : sizes[f.n % sizes.length],
      createdAt: f.createdAt,
      updatedAt: f.createdAt,
    })),
  })
  await prisma.file.createMany({
    data: files.map((f) => ({
      id: toObjectId(getPrefixForModel('File')),
      itemId: f.id,
      bucket: bucket!,
      key: f.key,
      uploadPath: `${rootId}/${f.name}`,
      mimeType: f.video ? 'video/webm' : 'image/jpeg',
      extension: f.extension,
    })),
  })
  return { files, sizes }
}

const tiles = (page: Page) => page.locator('[data-slot="gallery-tile"]')

/** The tiles near the screen: the trigger reaches 300 px, and a click can scroll a little. */
const near = (page: Page) =>
  tiles(page).evaluateAll((all) =>
    all.flatMap((tile) => {
      const box = tile.getBoundingClientRect()
      const id = tile.querySelector('a')?.getAttribute('href')?.split('/files/')[1]?.split('?')[0]
      return box.bottom > -600 && box.top < innerHeight + 600 && id ? [id] : []
    })
  )

/**
 * Of this test's tiles on screen, how many still show no picture. One scrolled
 * behind the header isn't on screen. The seeded gallery images are listed too,
 * but their stored thumbnail names a bucket that doesn't exist (global-setup.ts).
 */
const withoutPicture = (page: Page) =>
  tiles(page).evaluateAll(
    (all) =>
      all.filter((tile) => {
        if (!tile.querySelector('a[aria-label^="e2e-many-"]')) return false
        const box = tile.getBoundingClientRect()
        const area = tile.closest('[data-slot="scroll-area-viewport"]')!.getBoundingClientRect()
        if (box.bottom <= area.top || box.top >= Math.min(area.bottom, innerHeight)) return false
        const img = tile.querySelector('img')
        return !(img && img.naturalWidth >= 100)
      }).length
  )

const scrollToEnd = (page: Page) =>
  tiles(page).first().evaluate((tile) => {
    const box = tile.closest('[data-slot="scroll-area-viewport"]') ?? document.scrollingElement!
    box.scrollTop = box.scrollHeight
  })

test.describe('the gallery with 1,000 photos and videos', () => {
  test.describe.configure({ timeout: 300_000 })

  test.afterAll(async () => {
    const { prisma, s3, sdk } = await app()
    await prisma.item.deleteMany({ where: { id: { in: seeded.ids } } })
    const keys = [...seeded.keys, ...seeded.ids.map((id) => `thumbnails/${id}.webp`)]
    for (let i = 0; i < keys.length; i += 1000)
      await s3.s3.send(
        new sdk.DeleteObjectsCommand({
          Bucket: seeded.bucket,
          Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true },
        })
      )
  })

  test('lists them all, 50 at a time, and makes only the thumbnails near the screen', async ({ page }) => {
    await page.goto('/auth/sign-in')
    const { files, sizes } = await seed(page)
    expect(Math.min(...sizes), 'the photos are several MB').toBeGreaterThan(2_000_000)
    const { prisma } = await app()
    const all = await prisma.item.count({
      where: { ownerId: TEST_USER_ID, workspaceId: null, type: 'file', category: { in: ['image', 'video'] }, status: 'normal' },
    })

    const asked = new Set<string>()
    const wanted = new Set<string>()
    let downloading = 0
    let mostAtOnce = 0
    // A thumbnail reads these files whole. A ranged read is the separate job that
    // fills in a video's length and size.
    const original = (r: Request) => r.url().includes('/e2e-many-') && !r.headers().range
    page.on('request', (r) => {
      const id = /\/api\/thumbnails\/([^/?]+)\?intent=source/.exec(r.url())?.[1]
      if (id) asked.add(decodeURIComponent(id))
      if (original(r)) mostAtOnce = Math.max(mostAtOnce, ++downloading)
    })
    const ended = (r: Request) => original(r) && downloading--
    page.on('requestfinished', ended)
    page.on('requestfailed', ended)

    await page.context().clearCookies({ name: 'stashly-gallery' })
    await page.goto(`/${TEST_USER_ID}/stash/images?layout=waterfall`)
    await expect(tiles(page)).toHaveCount(50)
    await expect(page.getByText(new RegExp(`^50 of ${all} ·`))).toBeVisible()

    const settle = async (when: string) => {
      const started = Date.now()
      for (const id of await near(page)) wanted.add(id)
      await expect.poll(() => withoutPicture(page), { message: `tiles without a picture, ${when}`, timeout: 90_000 }).toBe(0)
      console.log(
        `[gallery-many] ${when}: ${await tiles(page).count()} tiles, ${asked.size} thumbnails asked for, ${mostAtOnce} downloads at once, pictures after ${Date.now() - started} ms`
      )
    }
    await settle('opened')
    expect(asked.size, 'thumbnails asked for, of 50 listed').toBeLessThan(50)

    // Waterfall fills a column before the next, so this one may be further down.
    const video = tiles(page).filter({ has: page.getByRole('link', { name: files[3].name }) })
    await video.scrollIntoViewIfNeeded()
    await settle('at the first video')
    expect(await video.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth), 'a video has its picture').toBeGreaterThan(100)

    await scrollToEnd(page)
    await settle('scrolled to the end')
    await page.getByRole('button', { name: 'Load More' }).click()
    await expect(tiles(page)).toHaveCount(100)
    await settle('after Load More')

    expect(mostAtOnce, 'original photos downloading at once').toBeLessThanOrEqual(2)
    expect([...asked].filter((id) => !wanted.has(id)), 'thumbnails asked for far from the screen').toEqual([])

    // Made once: they are saved, so the next visit downloads no original.
    await expect
      .poll(() => prisma.thumbnail.count({ where: { itemId: { in: [...asked] }, bucket: { not: null } } }), { timeout: 60_000 })
      .toBe(asked.size)

    // Back from a photo opened after Load More: the same 100, where it stood.
    await scrollToEnd(page)
    const last = tiles(page).last().getByRole('link')
    await last.click()
    await expect(page).toHaveURL(/\/files\//)
    await page.goBack()
    await expect(tiles(page)).toHaveCount(100)
    await expect(last).toBeInViewport()
  })

  test('a photo just uploaded is in the gallery at once, opened from the menu', async ({ page }) => {
    const name = `straight-to-gallery-${Date.now().toString(36)}.jpg`
    const folderId = await createEmptyFolder(page, `e2e-gallery-${Date.now().toString(36)}`)
    const upload = new UploadPage(page)
    await upload.gotoFolder(TEST_USER_ID, folderId)
    await upload.dropFilesFromDisk([
      { path: path.join(process.cwd(), 'tests/e2e/assets/parallax/neon-city.jpg'), name, type: 'image/jpeg' },
    ])
    await upload.waitForItemCreated(name)
    // Not `goto`: a tap inside the app reads the page's data by another address.
    await page.locator('a[href*="/stash/images"]:visible').first().click()
    await expect(page.getByRole('heading', { name: 'Gallery', level: 1 })).toBeVisible()
    const tile = tiles(page).filter({ has: page.getByRole('link', { name, exact: true }) })
    await expect(tile).toBeVisible()
    await expect.poll(() => tile.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 30_000 }).toBeGreaterThan(100)
  })
})
