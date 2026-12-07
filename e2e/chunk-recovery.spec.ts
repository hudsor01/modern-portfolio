import { type Browser, expect, type Page, test } from '@playwright/test'
import { RELOAD_WINDOW_MS } from '../src/lib/chunk-errors'
import {
  blockReloadStamps,
  countLoads,
  failChunk,
  findLazyChunk,
  reloadToast,
  stampReload,
  throwChunkError,
} from './_helpers/chunk-faults'
import { guardRequests, SENTRY_INGEST } from './_helpers/hydration'

/**
 * MON-03 (AUD-11) end to end against a production build. A lazy chart chunk that fails once
 * is retried by the Turbopack runtime itself, and one that fails twice is retried by
 * safeLazy, so both render with no reload and no toast. A chunk that always fails reloads
 * once (one automatic reload per path per 10 minutes on stateless routes), then prompts:
 * the persistent Reload toast, also used on /contact, /tools/* and when the window is
 * spent. Sentry stays off because the page is on localhost (D-10).
 *
 * GET-only: guardRequests aborts every non-GET and fulfils Sentry envelopes locally.
 */

test.setTimeout(60_000)

const CAC = '/projects/cac-unit-economics'
const CAC_TITLE = 'Customer Acquisition Cost Breakdown by Channel'
const MARKERS = ['Customer Acquisition Cost', 'Lifetime Value']

let chunkPromise: Promise<string> | undefined
function cacChunk(browser: Browser): Promise<string> {
  chunkPromise ??= (async () => {
    const page = await browser.newPage()
    try {
      await guardRequests(page)
      return await findLazyChunk(page, CAC, MARKERS)
    } finally {
      await page.close()
    }
  })()
  return chunkPromise
}

const CARD_WITH = (inner: string) =>
  `xpath=ancestor::*[.//*[contains(@class,"${inner}")]][1]`

function cacSurface(page: Page) {
  return page
    .locator('[data-slot="chart-title"]', { hasText: CAC_TITLE })
    .locator(CARD_WITH('recharts-surface'))
    .locator('.recharts-surface')
    .first()
}

async function expectPrompt(page: Page, loads: () => number, expectedLoads: number) {
  await expect.poll(loads, { timeout: 20_000 }).toBe(expectedLoads)
  const toast = reloadToast(page)
  await expect(toast).toBeVisible({ timeout: 20_000 })
  await expect(toast.getByRole('button', { name: 'Reload' })).toBeVisible()
  expect(loads()).toBe(expectedLoads)
}

const TRANSIENT_CASES = [
  { name: 'a chunk that fails once renders on the runtime retry', times: 1 },
  { name: 'a chunk that fails twice renders on the safeLazy retry', times: 2 },
]

for (const c of TRANSIENT_CASES) {
  test(c.name, async ({ page, browser }) => {
    await guardRequests(page)
    await failChunk(page, await cacChunk(browser), c.times)
    const loads = countLoads(page)
    await page.goto(CAC)
    await expect(cacSurface(page)).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Failed to load chart')).toHaveCount(0)
    await expect(reloadToast(page)).toHaveCount(0)
    expect(loads()).toBe(1)
  })
}

test('a chunk that keeps failing reloads once, then prompts', async ({ page, browser }) => {
  await page.setViewportSize({ width: 320, height: 900 })
  await guardRequests(page)
  await failChunk(page, await cacChunk(browser))
  const loads = countLoads(page)
  await page.goto(CAC)
  await expectPrompt(page, loads, 2)
  const inCard = page
    .getByText('Failed to load chart')
    .first()
    .locator('xpath=ancestor::*[.//button[normalize-space()="Reload"]][1]')
  await expect(inCard.getByRole('button', { name: 'Reload' })).toBeVisible()
  const cardBox = await inCard.boundingBox()
  const buttonBox = await inCard.getByRole('button', { name: 'Reload' }).boundingBox()
  expect(cardBox).not.toBeNull()
  expect(buttonBox).not.toBeNull()
  if (cardBox && buttonBox) {
    expect(buttonBox.x).toBeGreaterThanOrEqual(cardBox.x - 1)
    expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1)
  }
})

const STAMP_CASES: { name: string; seed: { ageMs: number } | 'block'; loads: 1 | 2 }[] = [
  { name: 'a recent reload stamp prompts without reloading', seed: { ageMs: 60_000 }, loads: 1 },
  {
    name: 'an expired reload stamp allows one reload',
    seed: { ageMs: RELOAD_WINDOW_MS + 60_000 },
    loads: 2,
  },
  { name: 'storage that refuses the stamp never auto-reloads', seed: 'block', loads: 1 },
]

for (const c of STAMP_CASES) {
  test(c.name, async ({ page, browser }) => {
    await guardRequests(page)
    const chunk = await cacChunk(browser)
    if (c.seed === 'block') {
      await blockReloadStamps(page)
    } else {
      await page.goto('/about')
      await stampReload(page, CAC, c.seed.ageMs)
    }
    const loads = countLoads(page)
    await failChunk(page, chunk)
    await page.goto(CAC)
    await expectPrompt(page, loads, c.loads)
  })
}

test('/contact prompts, keeps typed input, and dedupes', async ({ page }) => {
  await guardRequests(page)
  const loads = countLoads(page)
  await page.goto('/contact')
  await page.waitForLoadState('networkidle')
  await page.locator('#name').fill('Chunk Test')
  await throwChunkError(page, 'rejection')
  await throwChunkError(page, 'rejection')
  await expect(reloadToast(page)).toHaveCount(1)
  await expect(reloadToast(page)).toBeVisible()
  expect(loads()).toBe(1)
  await expect(page.locator('#name')).toHaveValue('Chunk Test')
  await reloadToast(page).getByRole('button', { name: 'Reload' }).click()
  await expect.poll(loads, { timeout: 20_000 }).toBe(2)
})

test('/tools/pipeline-coverage-calculator prompts on a window error', async ({ page }) => {
  await guardRequests(page)
  const loads = countLoads(page)
  await page.goto('/tools/pipeline-coverage-calculator')
  await page.waitForLoadState('networkidle')
  const target = page.getByLabel('Revenue target (this period)')
  await target.fill('500000')
  await throwChunkError(page, 'error')
  await expect(reloadToast(page)).toBeVisible()
  expect(loads()).toBe(1)
  await expect(target).toHaveValue('500,000')
})

test('a stateless route reloads once on a listener error, then prompts', async ({ page }) => {
  await guardRequests(page)
  const loads = countLoads(page)
  await page.goto('/about')
  await page.waitForLoadState('networkidle')
  await throwChunkError(page, 'rejection')
  await expect.poll(loads, { timeout: 20_000 }).toBe(2)
  await page.waitForLoadState('networkidle')
  await throwChunkError(page, 'rejection')
  await expect(reloadToast(page)).toBeVisible()
  expect(loads()).toBe(2)
})

test('localhost never sends a Sentry envelope', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'one browser is enough for D-10')
  // Meaningful on a build that inlines a DSN (38-06's gate serves one); on this plan's
  // e2e-prefix build and on CI (no DSN) it is trivially true.
  await guardRequests(page)
  let envelopes = 0
  page.on('request', (request) => {
    if (SENTRY_INGEST.test(request.url())) envelopes += 1
  })
  await page.goto('/contact')
  await page.waitForLoadState('networkidle')
  await throwChunkError(page, 'error')
  await expect(reloadToast(page)).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(envelopes).toBe(0)
})
