import { expect, type Locator, type Page } from '@playwright/test'

/**
 * Clicks `button` and waits up to 10 s for a download event. When one fires,
 * every pattern in `filenamePatterns` must match the suggested filename; when
 * none does (some environments never raise the event), `fallback` runs the
 * caller's own check instead.
 */
export async function expectDownloadOrFallback(
  page: Page,
  button: Locator,
  filenamePatterns: RegExp[],
  fallback: () => Promise<void>
): Promise<void> {
  const downloadPromise = page.waitForEvent('download', { timeout: 10000 }).catch(() => null)

  await button.click()

  const download = await downloadPromise

  if (download) {
    const filename = download.suggestedFilename()
    for (const pattern of filenamePatterns) expect(filename).toMatch(pattern)
  } else {
    await fallback()
  }
}
