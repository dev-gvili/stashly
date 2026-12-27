import type { Page, Request, Response } from '@playwright/test'
import { expect } from '../fixtures'
import { TEST_USER_ID } from '../constants'

/**
 * Sets a switch on Settings → AI & privacy and checks that the server saved it.
 *
 * The switch flips before its save is answered, and a reload cancels a save
 * still on its way (CI runs 52028874367 and 52032761857: reloaded 24 and 63 ms
 * after the click). So this waits for the answer before it reloads.
 *
 * @example
 * await setAiSwitch(page, 'Sound search', true)
 */
export async function setAiSwitch(page: Page, name: string, on: boolean) {
  const saves: Promise<Response | null>[] = []
  const recordSave = (req: Request) => {
    if (req.method() === 'POST' && req.url().includes('/settings/ai')) {
      saves.push(req.response())
    }
  }
  page.on('request', recordSave)
  await page.goto(`/${TEST_USER_ID}/settings/ai`)
  const toggle = page.getByRole('switch', { name })
  let clicked = false
  // A click on the server-rendered switch before hydration does nothing.
  await expect(async () => {
    if ((await toggle.getAttribute('aria-checked')) !== String(on)) {
      await toggle.click()
      clicked = true
    }
    await expect(toggle).toHaveAttribute('aria-checked', String(on), {
      timeout: 2_000,
    })
  }).toPass({ timeout: 20_000 })
  if (clicked) {
    await expect.poll(() => saves.length, 'the switch sent no save').toBeGreaterThan(0)
  }
  page.off('request', recordSave)
  for (const save of await Promise.all(saves)) {
    expect(save?.ok(), `the save answered ${save?.status()}`).toBe(true)
  }
  // Read back from the server: the switch shows the saved value.
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-checked', String(on))
}
