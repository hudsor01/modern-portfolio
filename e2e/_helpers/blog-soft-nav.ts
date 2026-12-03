import { expect, type Page } from '@playwright/test'
import { postCards } from './blog'

type SoftNavWindow = Window & { __softNav?: boolean }

/** Opens /blog and returns the href of every listed post (at least `min`). */
export async function listedPostHrefs(page: Page, min: number): Promise<string[]> {
  await page.goto('/blog')
  await page.waitForLoadState('networkidle')
  const hrefs = await postCards(page).evaluateAll((links) =>
    links.map((a) => a.getAttribute('href') ?? ''),
  )
  expect(hrefs.length, 'listing shows posts').toBeGreaterThanOrEqual(min)
  return hrefs
}

/**
 * Loads /blog, plants a window flag that survives only a client-side
 * navigation (a document load would reset it), then clicks the card for `href`.
 */
export async function clickPostFromIndex(page: Page, href: string): Promise<void> {
  await page.goto('/blog')
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => {
    ;(window as unknown as SoftNavWindow).__softNav = true
  })
  await postCards(page).and(page.locator(`[href="${href}"]`)).first().click()
}

/** Asserts the flag planted by `clickPostFromIndex` is still set, so no document load happened. */
export async function expectClientSideNavigation(page: Page, href: string): Promise<void> {
  expect(
    await page.evaluate(() => (window as unknown as SoftNavWindow).__softNav),
    `${href} was a client-side navigation`,
  ).toBe(true)
}
