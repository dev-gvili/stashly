import '@dotenvx/dotenvx/config'
import path from 'node:path'
import type {
  Browser,
  Page,
  Request,
  Response,
  TestInfo,
} from '@playwright/test'
import { test, expect } from './fixtures'
import { TEST_USER_ID } from './constants'
import type { PrismaClient } from '../../app/prisma/client'
import { UploadPage } from './pages/upload.page'
import { createEmptyFolder } from './helpers/thumbnail-machine'

/**
 * Earmark, sound search, end to end with the real model on real recordings:
 * the AI & privacy switch, indexing after an upload, the "Sounds like" group
 * on the search page, opening a moment, and the item panel's Index sounds
 * button.
 *
 * Nothing is stood in for. CI's headless Chromium has no WebGPU adapter, so
 * CLAP runs its q8 audio tower on WASM, the variant `runnableFiles` picks
 * without one (13/13 English queries right in the model test,
 * `docs/measurements/earmark-model-test-2026-12-11.md`). Each test's fresh
 * context downloads the weights from Hugging Face: 34 MB for the audio tower,
 * 127 MB for the text tower. Hebrew queries need the 365 MB translator on top
 * and aren't covered here.
 *
 * The clips are CC0 and public domain (`earmark/clips/LICENSES.md`).
 *
 * The upload test needs Earmark to be queued after an upload, which today
 * means `earmark` in `DEFAULT_REGISTRY_FEATURES` (`app/ai/registry-switch.ts`,
 * a temporary entry while the owner decides that switch's future). Without it
 * this test fails: nothing indexes the upload.
 */

const CLIPS = path.join(process.cwd(), 'tests/e2e/earmark/clips')
const run = Date.now().toString(36)
const ROOSTER = `earmark-rooster-${run}.ogg`
const TYPING = `earmark-typing-${run}.ogg`
const APPLAUSE = `earmark-applause-${run}.wav`

const searchUrl = `/${TEST_USER_ID}/stash/search`
const aiSettingsUrl = `/${TEST_USER_ID}/settings/ai`

/** Model download, decode and inference on the CPU, with room for a slow link. */
const INDEX_TIMEOUT = 240_000

let folderId: string | undefined

// The app module reads its credentials when it loads, after dotenv ran.
async function db(): Promise<PrismaClient> {
  const { prisma } = await import('../../app/.server/db')
  return prisma as unknown as PrismaClient
}

async function itemIdByName(name: string): Promise<string> {
  const item = await (await db()).item.findFirst({
    where: { name, ownerId: TEST_USER_ID },
    select: { id: true },
  })
  expect(item, `${name} has no item row`).toBeTruthy()
  return item!.id
}

const momentCount = async (itemId: string) =>
  (await db()).audioMoment.count({ where: { itemId } })

/** Waits for Earmark to finish a file: its moments saved and its run recorded. */
async function expectIndexed(itemId: string) {
  await expect
    .poll(
      async () =>
        (
          await (await db()).derivedArtifact.findUnique({
            where: { itemId_featureId: { itemId, featureId: 'earmark' } },
            select: { status: true },
          })
        )?.status ?? null,
      { timeout: INDEX_TIMEOUT, intervals: [2_000] }
    )
    .toBe('complete')
  expect(await momentCount(itemId)).toBeGreaterThan(0)
  const artifact = await (await db()).derivedArtifact.findUnique({
    where: { itemId_featureId: { itemId, featureId: 'earmark' } },
    select: { models: true },
  })
  // The weights that ran are named, never left out.
  expect(JSON.stringify(artifact?.models)).toContain('Xenova/clap-htsat-unfused')
}

/** Sets the Sound search switch through the AI & privacy page. */
async function setSoundSearch(page: Page, on: boolean) {
  // The switch flips before its save is answered, and a reload cancels a save
  // still on its way (CI run 52028874367: reloaded 24 ms after the click).
  const saves: Promise<Response | null>[] = []
  const recordSave = (req: Request) => {
    if (req.method() === 'POST' && req.url().includes('/settings/ai')) {
      saves.push(req.response())
    }
  }
  page.on('request', recordSave)
  await page.goto(aiSettingsUrl)
  const toggle = page.getByRole('switch', { name: 'Sound search' })
  // A click on the server-rendered switch before hydration does nothing.
  await expect(async () => {
    if ((await toggle.getAttribute('aria-checked')) !== String(on)) {
      await toggle.click()
    }
    await expect(toggle).toHaveAttribute('aria-checked', String(on), {
      timeout: 2_000,
    })
  }).toPass({ timeout: 20_000 })
  page.off('request', recordSave)
  for (const save of await Promise.all(saves)) {
    expect(save?.ok(), `the save answered ${save?.status()}`).toBe(true)
  }
  // Read back from the server: the switch shows the saved value.
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-checked', String(on))
}

async function uploadClips(
  page: Page,
  clips: { file: string; name: string; type: string }[]
) {
  const upload = new UploadPage(page)
  await upload.gotoFolder(TEST_USER_ID, folderId!)
  await upload.dropFilesFromDisk(
    clips.map(({ file, name, type }) => ({
      path: path.join(CLIPS, file),
      name,
      type,
    }))
  )
  for (const { name } of clips) await upload.waitForItemCreated(name)
}

/** The "Sounds like" group on the search page. */
const soundGroup = (page: Page) =>
  page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Sounds like', exact: true }),
  })

/** Searches by meaning (the default) and waits for the sound group. */
async function searchSounds(page: Page, query: string) {
  await page.goto(`${searchUrl}?query=${encodeURIComponent(query)}`)
  const group = soundGroup(page)
  // The first query downloads the text tower; the group shows once it ran.
  await expect(group).toBeVisible({ timeout: INDEX_TIMEOUT })
  return group
}

/** A page signed in as this worker's user, for hooks that get no `page`. */
async function signedInPage(browser: Browser, testInfo: TestInfo) {
  const index = testInfo.parallelIndex
  const ctx = await browser.newContext({
    storageState: path.join(
      process.cwd(),
      'tests/e2e/.auth',
      index === 0 ? 'session.json' : `session-${index}.json`
    ),
  })
  return { ctx, page: await ctx.newPage() }
}

test.describe.serial('Earmark sound search', () => {
  test.setTimeout(6 * 60_000)

  test.afterAll(async ({ browser }, testInfo) => {
    const { ctx, page } = await signedInPage(browser, testInfo)
    try {
      // Off is the default other specs expect.
      const off = await page.request.post(aiSettingsUrl, {
        form: { intent: 'set_ai_pref', key: 'soundSearch', value: 'false' },
      })
      expect(off.ok(), `set_ai_pref answered ${off.status()}`).toBe(true)
      // Trashed files are out of sound search, so a later run's results are its own.
      if (folderId) {
        const trash = await page.request.post('/api/items', {
          form: { intent: 'trash_item', selectedItem: folderId },
        })
        expect(trash.ok(), `trash_item answered ${trash.status()}`).toBe(true)
      }
    } finally {
      await ctx.close()
    }
  })

  test('the Sound search switch turns on in AI & privacy', async ({ page }) => {
    await setSoundSearch(page, true)
    folderId = await createEmptyFolder(page, `e2e-earmark-${run}`)
  })

  test('an upload indexes its sound when the switch is on', async ({ page }) => {
    test.skip(!folderId, 'needs the folder from the first test')
    await uploadClips(page, [
      { file: 'Medium_rooster_crowing.ogg', name: ROOSTER, type: 'audio/ogg' },
      { file: 'Typing_medium_speed.ogg', name: TYPING, type: 'audio/ogg' },
    ])
    // Indexing runs in this tab, in the deferred lane once the uploads end:
    // stay on the page until both files are done.
    for (const name of [ROOSTER, TYPING]) {
      await expectIndexed(await itemIdByName(name))
    }
  })

  test('a search finds each file by how it sounds', async ({ page }) => {
    test.skip(!folderId, 'needs the folder from the first test')
    const roosterGroup = await searchSounds(page, 'a rooster crowing')
    await expect(roosterGroup.getByText(ROOSTER)).toBeVisible()
    await expect(roosterGroup.getByText(TYPING)).toHaveCount(0)
    // A moment carries its real score.
    await expect(
      roosterGroup
        .locator('[data-slot="item-card"]')
        .filter({ hasText: ROOSTER })
        .getByRole('button', { name: /^Moment at \d+:\d\d, \d+% match$/ })
        .first()
    ).toBeVisible()

    const typingGroup = await searchSounds(page, 'typing on a keyboard')
    await expect(typingGroup.getByText(TYPING)).toBeVisible()
    await expect(typingGroup.getByText(ROOSTER)).toHaveCount(0)
  })

  test('a sound match opens the file at its moment', async ({ page }) => {
    test.skip(!folderId, 'needs the folder from the first test')
    const group = await searchSounds(page, 'a rooster crowing')
    const roosterId = await itemIdByName(ROOSTER)
    await group
      .locator('[data-slot="item-card"]')
      .filter({ hasText: ROOSTER })
      .click()
    await expect(page).toHaveURL(
      new RegExp(`/files/${roosterId}\\?(.*&)?t=\\d+(\\.\\d+)?`),
      { timeout: 15_000 }
    )
  })

  test('the Index sounds button indexes a stored file with the switch off', async ({
    page,
  }) => {
    test.skip(!folderId, 'needs the folder from the first test')
    // Off: the upload leaves the sound alone, and the button is the request.
    await setSoundSearch(page, false)
    await uploadClips(page, [
      {
        file: '462362__breviceps__small-applause.wav',
        name: APPLAUSE,
        type: 'audio/wav',
      },
    ])
    const applauseId = await itemIdByName(APPLAUSE)

    // A fresh page has no copy of the file in memory: the run reads the
    // stored object with ranged requests, as the backfill does.
    await page.goto(
      `/${TEST_USER_ID}/stash/folders/${folderId}/files/${applauseId}`
    )
    const button = page.getByRole('button', { name: 'Index sounds', exact: true })
    await expect(button).toBeAttached({ timeout: 15_000 })
    // The panel can start closed (its open state is remembered), which leaves
    // the button in the DOM but off screen; open it once.
    const onScreen = await expect(button)
      .toBeInViewport({ timeout: 2_000 })
      .then(() => true, () => false)
    if (!onScreen) {
      await expect(async () => {
        await page.getByRole('button', { name: 'Toggle Item Panel' }).click()
        await expect(button).toBeInViewport({ timeout: 2_000 })
      }).toPass({ timeout: 15_000 })
    }
    const done = page.getByText(/^Sounds indexed through \d+:\d\d$/)
    // A click before hydration does nothing: retry until the run has started.
    await expect(async () => {
      await button.click({ timeout: 2_000 })
      await expect(
        page.getByRole('button', { name: 'Working…' }).or(done)
      ).toBeVisible({ timeout: 3_000 })
    }).toPass({ timeout: 20_000 })
    await expect(done).toBeVisible({ timeout: INDEX_TIMEOUT })
    await expectIndexed(applauseId)
  })
})
