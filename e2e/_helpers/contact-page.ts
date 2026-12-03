import { expect, type Browser } from '@playwright/test'

/**
 * Opens /contact in a context with JavaScript disabled (so React never
 * hydrates and the <noscript> content is real DOM) and asserts the fallback
 * message and its mailto link are visible. `domcontentloaded` is enough:
 * without JS fewer requests fire and the page settles immediately.
 */
export async function expectNoscriptFallback(
  browser: Browser,
  fallbackText: RegExp,
  mailtoHref: string
): Promise<void> {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  try {
    await page.goto('/contact')
    await page.waitForLoadState('domcontentloaded')

    await expect(page.getByText(fallbackText)).toBeVisible()
    await expect(page.locator(`a[href="${mailtoHref}"]`).first()).toBeVisible()
  } finally {
    await context.close()
  }
}
