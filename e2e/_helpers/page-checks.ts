import { expect, type Page } from '@playwright/test'

/**
 * Page-level checks several specs repeat. Every expected value (labels,
 * counts) is passed in by the calling spec; nothing here owns an oracle.
 */

/**
 * Loads `path` (60 s navigation timeout: the page can be mid-regeneration) and
 * checks it has no timeframe selector and no button named after any of `labels`.
 */
export async function expectNoTimeframePills(
  page: Page,
  path: string,
  labels: string[]
): Promise<void> {
  await page.goto(path, { timeout: 60000 })
  await page.waitForLoadState('networkidle')

  await expect(page.locator('[data-testid="timeframe-selector"]')).toHaveCount(0)

  const main = page.locator('main')
  for (const label of labels) {
    await expect(main.getByRole('button', { name: new RegExp(`^${label}$`) })).toHaveCount(0)
  }
}

/**
 * The "Proven Results" counters have left their start value: scrolls the
 * heading in (NumberTicker only re-counts once visible; `waitForFunction`
 * does not auto-scroll), then waits for the first four `.tabular-nums`
 * elements to carry a non-zero digit.
 */
export async function expectProvenResultsCounted(page: Page): Promise<void> {
  const provenResultsHeading = page.getByRole('heading', { name: /proven results/i })
  await expect(provenResultsHeading).toBeVisible()
  await provenResultsHeading.scrollIntoViewIfNeeded()

  await page.waitForFunction(
    () => {
      const counters = document.querySelectorAll('.tabular-nums')
      if (counters.length < 4) return false
      for (const el of Array.from(counters).slice(0, 4)) {
        const text = (el.textContent ?? '').trim()
        const digits = text.replace(/\D/g, '')
        if (!digits || /^0+$/.test(digits)) return false
      }
      return true
    },
    { timeout: 5000 }
  )
}

/** Each `data-stat` key renders exactly once with its `data-stat-label` text. */
export async function expectHeadlineStats(
  page: Page,
  labels: Record<string, string>
): Promise<void> {
  for (const [key, label] of Object.entries(labels)) {
    await expect(page.locator(`[data-stat="${key}"]`)).toHaveCount(1)
    await expect(page.locator(`[data-stat-label="${key}"]`)).toHaveText(label)
  }
}
