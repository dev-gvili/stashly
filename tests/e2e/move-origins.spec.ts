import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { TEST_USER_ID } from './constants'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/**
 * One move can gather files from several folders. Each file's activity must
 * name the folder that file left, not the first one's (tech-debt item 112).
 * Real files go through the real upload flow, `/api/items` moves them, and
 * `/api/activities`, which feeds the activity drawer, is read back.
 */
test.describe.configure({ timeout: 180_000 })

const SOURCES = [
  { file: 'tests/e2e/assets/tripwire/payslip.pdf', ext: 'pdf', type: 'application/pdf' },
  { file: 'tests/e2e/assets/parallax/alpine-dusk.jpg', ext: 'jpg', type: 'image/jpeg' },
  { file: 'tests/e2e/assets/video/landscape.webm', ext: 'webm', type: 'video/webm' },
]

interface FeedEntry {
  item: { id: string }
  action: { move: { fromParentId: string; fromParentName: string; toParentId: string } | null } | null
}

/** Uploads one file from disk into `folderId` and returns the id the server filed it under. */
async function uploadInto(page: Page, folderId: string, source: (typeof SOURCES)[number], name: string) {
  const upload = new UploadPage(page)
  await upload.gotoFolder(TEST_USER_ID, folderId)
  const created = page.waitForResponse(
    (r) =>
      r.url().includes('/api/items') &&
      r.request().method() === 'POST' &&
      (r.request().postData() ?? '').includes('create_upload_item')
  )
  await upload.dropFilesFromDisk([{ path: path.resolve(source.file), name, type: source.type }])
  expect((await created).ok()).toBe(true)
  await upload.waitForItemCreated(name)
  const { prisma } = await import('../../app/.server/db')
  const row = await prisma.item.findFirstOrThrow({ where: { parentId: folderId, name }, select: { id: true } })
  return row.id
}

test('a move from several folders records the folder each file left', async ({ page }) => {
  const run = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const target = await createEmptyFolder(page, `e2e-move-to-${run}`)
  const moved: { id: string; folderId: string; folderName: string }[] = []
  for (const source of SOURCES) {
    const folderName = `e2e-move-from-${source.ext}-${run}`
    const folderId = await createEmptyFolder(page, folderName)
    const id = await uploadInto(page, folderId, source, `e2e-move-${run}.${source.ext}`)
    moved.push({ id, folderId, folderName })
  }

  const res = await page.request.post('/api/items', {
    form: {
      intent: 'move_items',
      selectedItems: moved.map((m) => m.id).join(','),
      targetFolderId: target,
      // What the page sends: one folder, whatever the others are.
      currentParentId: moved[0].folderId,
    },
    maxRedirects: 0,
  })
  expect(res.status()).toBe(302)

  for (const { id, folderId, folderName } of moved) {
    // The activity is written after the move answers.
    await expect
      .poll(
        async () => {
          const feed = await page.request.get(`/api/activities?itemId=${id}`)
          const { data } = (await feed.json()) as { data: FeedEntry[] }
          return data.map((entry) => entry.action?.move).filter(Boolean)
        },
        { timeout: 15_000 }
      )
      .toEqual([
        expect.objectContaining({ fromParentId: folderId, fromParentName: folderName, toParentId: target }),
      ])
  }
})
