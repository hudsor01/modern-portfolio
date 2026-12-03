import { expect, type Page } from '@playwright/test'

/** Tab until `isTarget` holds for the active element; bounded so a missing stop fails loudly. */
export async function tabTo(page: Page, isTarget: () => Promise<boolean>, limit = 60): Promise<void> {
  for (let presses = 0; presses < limit; presses += 1) {
    if (await isTarget()) return
    await page.keyboard.press('Tab')
  }
  expect(await isTarget(), `focus reached the target within ${limit} Tab presses`).toBe(true)
}
