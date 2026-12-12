import type { Page } from '@playwright/test'
import { TEST_USER_ID } from './constants'
import { expect, test } from './fixtures'

/**
 * The local-AI roadmap page (/:me/stash/ai/roadmap). Opened with `?layout=grid`
 * already in the URL: the layout writes it into a clean URL after hydration, as
 * a navigation of its own, and a click before then is lost.
 */
async function gotoRoadmap(page: Page) {
  await page.goto(`/${TEST_USER_ID}/stash/ai/roadmap?layout=grid`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    /On-device AI architecture/
  )
}

/** Clicks until `done` holds: a click on a server-rendered control before hydration does nothing. */
async function clickUntil(
  click: () => Promise<void>,
  done: () => Promise<void>
) {
  await expect(async () => {
    await click()
    await done()
  }).toPass({ timeout: 15_000 })
}

test.describe('AI roadmap', () => {
  test('lists the 20 features under their four tiers', async ({ page }) => {
    await gotoRoadmap(page)
    const main = page.getByRole('main')
    await expect(main.locator('article')).toHaveCount(20)
    for (const tier of [
      'Advanced Tier',
      'Complex Tier',
      'Moonshot Tier',
      'Easy Tier (Quick Wins)',
    ]) {
      await expect(
        main.getByRole('heading', { level: 2, name: tier })
      ).toBeVisible()
    }
  })

  test('the tier filter narrows the list to Moonshot', async ({ page }) => {
    await gotoRoadmap(page)
    const main = page.getByRole('main')
    const moonshot = main.getByRole('radio', { name: 'Moonshot (2)' })
    await clickUntil(
      () => moonshot.click(),
      () => expect(main.locator('article')).toHaveCount(2)
    )
    await expect(
      main.getByRole('heading', { level: 3, name: 'Foundry' })
    ).toBeVisible()
    await expect(
      main.getByRole('heading', { level: 3, name: 'Swarm' })
    ).toBeVisible()
  })

  test("a feature's details open its pipeline graph", async ({ page }) => {
    await gotoRoadmap(page)
    const title = page
      .getByRole('main')
      .getByRole('heading', { level: 3, name: 'Witness' })
    const sheet = page.getByRole('dialog', { name: 'Witness' })
    await clickUntil(
      () => title.click(),
      () => expect(sheet).toBeVisible()
    )
    await expect(
      sheet.getByText('Qwen3-Reranker-0.6B', { exact: false }).first()
    ).toBeVisible()

    await sheet.getByRole('button', { name: 'Pipeline graph' }).click()
    await expect(sheet).toBeHidden()
    await expect(
      page.getByRole('combobox', { name: 'Feature pipeline' })
    ).toContainText('Witness')
    await expect(
      page.getByRole('region', { name: 'Pipeline graph', exact: true })
    ).toBeVisible()
  })

  test('the build stack is kept after a reload', async ({ page }) => {
    await gotoRoadmap(page)
    await page.evaluate(() =>
      localStorage.removeItem('stashly:ai-roadmap-stack')
    )
    await gotoRoadmap(page)
    // Redline (#8) is not in the default stack.
    const include = page.getByRole('button', {
      name: 'Add Redline to the build stack',
    })
    const remove = page.getByRole('button', {
      name: 'Remove Redline from the build stack',
    })
    await clickUntil(
      () => include.click(),
      () => expect(remove).toBeVisible()
    )

    await gotoRoadmap(page)
    await expect(remove).toBeVisible()
    await page.evaluate(() =>
      localStorage.removeItem('stashly:ai-roadmap-stack')
    )
  })

  test("the GPU panel shows this browser's probe and labels the estimate", async ({
    page,
  }) => {
    await gotoRoadmap(page)
    const trigger = page.getByRole('button', { name: /^This GPU · T[0-3]$/ })
    await expect(trigger).toBeVisible()
    const panel = page.getByRole('dialog')
    await clickUntil(
      () => trigger.click(),
      () => expect(panel).toBeVisible()
    )
    await expect(panel).toContainText("This browser's GPU")
    await expect(panel).toContainText('Model budget')
    await expect(panel).toContainText('A roadmap estimate, not a measurement.')
  })

  test('fits a phone screen without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await gotoRoadmap(page)
    const overflow = await page
      .getByRole('heading', { level: 1 })
      .evaluate((h1) => {
        const pageRoot = h1.closest('.max-w-7xl')
        return pageRoot
          ? pageRoot.getBoundingClientRect().right - window.innerWidth
          : 0
      })
    expect(overflow).toBeLessThanOrEqual(0)
    await expect(
      page.getByRole('button', { name: 'Open roadmap sections' })
    ).toBeVisible()
  })
})
