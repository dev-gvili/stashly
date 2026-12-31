/**
 * A huge drop must not hold the page. 10,000 files once stopped it for 41 s
 * before the first byte left, because every file was prepared as it was added.
 *
 * Real files, a real pick and the real upload machine. The one thing held back
 * is `/api/s3/upload`: no answer comes, so nothing reaches storage and the 100
 * files that start stay where they are while the rest is listed.
 *
 * The browser's own part is left out: before the page hears of the pick, Chrome
 * builds the list of files in one task (1.3 s for 10,000 on an empty page).
 *
 * Tasks are judged by the processor time the page itself used, read from Chrome's
 * trace. By the clock, a test in the other worker can stretch any task.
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

type TraceEvent = { name: string; pid: number; tid: number; ts: number; tts?: number; dur?: number; tdur?: number }

/**
 * What the page did from `mark` on, one entry per task: ms by the clock, and ms of
 * processor time. The task that holds the mark counts from the mark to its end.
 * Chrome leaves the processor time out of some tasks; those count by the clock.
 */
function tasksFrom(mark: string, trace: Buffer) {
  const { traceEvents } = JSON.parse(trace.toString()) as { traceEvents: TraceEvent[] }
  const from = traceEvents.find((event) => event.name === mark)
  if (from?.tts === undefined) throw new Error(`No "${mark}" with a processor time in the trace`)
  const { pid, tid, ts, tts } = from

  return traceEvents
    .filter((e) => e.name === 'ThreadControllerImpl::RunTask' && e.pid === pid && e.tid === tid && e.dur)
    .filter((task) => task.ts + task.dur! > ts)
    .map((task) => {
      const clock = task.ts + task.dur! - Math.max(task.ts, ts)
      const timed = task.tts !== undefined && task.tdur !== undefined
      const worked = timed ? Math.min(clock, task.tts! + task.tdur! - Math.max(task.tts!, tts)) : clock
      return { clock: Math.round(clock / 1000), worked: Math.round(worked / 1000), timed }
    })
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
    test(`${count.toLocaleString('en')} files are listed without holding the page`, async ({ page, browser }, testInfo) => {
      const dir = testInfo.outputPath(`e2e-upload-many-${count}`)
      await writeFolder(dir, count)

      let started = 0
      await page.route('**/api/s3/upload', () => void started++)
      // First to hear of the pick, before the app does.
      await page.addInitScript(() => {
        document.addEventListener('change', () => performance.mark('picked'), true)
      })

      const folderId = await createEmptyFolder(page, `e2e-upload-many-${count}-${Date.now().toString(36)}`)
      const uploadPage = new UploadPage(page)
      await uploadPage.gotoFolder(TEST_USER_ID, folderId)
      await uploadPage.openPanel()
      await browser.startTracing(page, { categories: ['toplevel', 'blink.user_timing'] })
      await page
        .locator('[data-testid="upload-drop-area"] input[webkitdirectory]')
        .first()
        .setInputFiles(dir)

      const progress = page.getByRole('progressbar', { name: 'Files uploaded' })
      await expect(progress).toHaveAttribute('aria-valuemax', String(count), { timeout: 60_000 })
      await expect.poll(() => started).toBe(Math.min(count, UPLOADS_AT_ONCE))

      const tasks = tasksFrom('picked', await browser.stopTracing())
      expect(tasks.length).toBeGreaterThan(0)
      const slowest = tasks.sort((a, b) => b.clock - a.clock).slice(0, 5)
      console.log(`${count} files, slowest tasks in ms: ${JSON.stringify(slowest)}`)
      expect(
        tasks.filter(({ worked }) => worked > LONGEST_TASK_MS),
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
