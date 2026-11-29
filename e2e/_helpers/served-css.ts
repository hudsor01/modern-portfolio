import { expect, type Page } from '@playwright/test'

/**
 * The page's linked stylesheets exactly as served (built, minified, same-origin
 * `/_next/static`), concatenated. For asserting on what ships rather than on source.
 */
export async function servedCss(page: Page): Promise<string> {
  const hrefs = await page
    .locator('link[rel="stylesheet"]')
    .evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href))
  expect(hrefs.length).toBeGreaterThan(0)
  const bodies: string[] = []
  for (const href of hrefs) {
    const response = await page.request.get(new URL(href, page.url()).toString())
    expect(response.ok(), `${href} responds ok`).toBe(true)
    bodies.push(await response.text())
  }
  return bodies.join('\n')
}
