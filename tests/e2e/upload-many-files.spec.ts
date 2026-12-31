/**
 * A huge drop must not hold the page. 10,000 files once stopped it for 41 s
 * before the first byte left, because every file was prepared as it was added.
 *
 * Real files, a real pick and the real upload machine. The one thing held back
 * is `/api/s3/upload`: no answer comes, so nothing reaches storage and the 100
 * files that start stay where they are while the rest is listed.
 *
 * The browser's own part is left out: before the page hears of the pick, Chrome
 * builds the list of files in one task (0.6 s for 10,000 on an empty page).
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test, expect } from './fixtures'
import { UploadPage } from './pages/upload.page'
import { TEST_USER_ID } from './constants'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/** What a person notices, and what Chrome calls a long task. */
const LONGEST_TASK_MS = 50
/** `maxConcurrentUploads` in `app/schemas/machine.schemas.ts`. */
const UPLOADS_AT_ONCE = 100

declare global {
  interface Window {
    __pick: { at: number; handled: number; tasks: { at: number; ms: number }[] }
  }
}

/** A folder of small text files on this computer's disk. */
async function writeFolder(dir: string, count: number) {
  await mkdir(dir, { recursive: true })
  const names = Array.from({ length: count }, (_, i) => path.join(dir, `note-${i}.md`))
  for (let i = 0; i < count; i += 500)
    await Promise.all(names.slice(i, i + 500).map((name) => writeFile(name, `# ${path.basename(name)}\n`)))
}

test.describe('upload — many files', () => {
  test.describe.configure({ timeout: 90_000 })

  for (const count of [100, 1_000, 10_000]) {
    test(`${count.toLocaleString('en')} files are listed without holding the page`, async ({ page }, testInfo) => {
      const dir = testInfo.outputPath(`e2e-upload-many-${count}`)
      await writeFolder(dir, count)

      let started = 0
      await page.route('**/api/s3/upload', () => void started++)
      await page.addInitScript(() => {
        window.__pick = { at: Infinity, handled: 0, tasks: [] }
        new PerformanceObserver((list) => {
          for (const { startTime, duration } of list.getEntries())
            window.__pick.tasks.push({ at: startTime, ms: Math.round(duration) })
        }).observe({ type: 'longtask' })
        // First and last to hear of the pick, with the app in between.
        document.addEventListener('change', () => (window.__pick.at = performance.now()), true)
        window.addEventListener('change', () => (window.__pick.handled = performance.now() - window.__pick.at))
      })

      const folderId = await createEmptyFolder(page, `e2e-upload-many-${count}-${Date.now().toString(36)}`)
      const uploadPage = new UploadPage(page)
      await uploadPage.gotoFolder(TEST_USER_ID, folderId)
      await uploadPage.openPanel()
      await page
        .locator('[data-testid="upload-drop-area"] input[webkitdirectory]')
        .first()
        .setInputFiles(dir)

      const progress = page.getByRole('progressbar', { name: 'Files uploaded' })
      await expect(progress).toHaveAttribute('aria-valuemax', String(count), { timeout: 60_000 })
      await expect.poll(() => started).toBe(Math.min(count, UPLOADS_AT_ONCE))
      // Long tasks are reported after they end.
      await page.waitForTimeout(500)

      const { at, handled, tasks } = await page.evaluate(() => window.__pick)
      expect(handled, 'the pick itself').toBeLessThanOrEqual(LONGEST_TASK_MS)
      expect(
        tasks.filter((task) => task.at > at && task.ms > LONGEST_TASK_MS),
        'tasks that held the page while the files were listed'
      ).toEqual([])

      // Only the files with a slot were prepared, and only the rows in view drawn.
      expect(started).toBe(Math.min(count, UPLOADS_AT_ONCE))
      const rows = await page.locator('li[id^="media-file-"]').count()
      expect(rows).toBeGreaterThan(0)
      expect(rows).toBeLessThanOrEqual(12)
    })
  }
})
