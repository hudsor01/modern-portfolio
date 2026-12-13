import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { stripComments } from '../src/lib/__tests__/source-scan'
import { watchHydration, openWithoutJs } from './_helpers/hydration'
import { acceptableChurnMonthWindows, acceptableLeadTrendMonthWindows } from './_helpers/months'
import { PROJECT_COUNT, PROJECT_SLUGS_ON_DISK } from './_helpers/project-slugs'
import { settleLayout, settlePage } from './_helpers/settle'

/**
 * HYD-06 / AUD2-01 guard: every case-study page loads without layout shift, and its
 * server HTML already carries the narrative and charts (no loading markup).
 * GET-only via guardRequests. CLS is Chromium-only (Firefox/WebKit have no
 * layout-shift API); the JavaScript-off checks run on every engine and every project.
 * Needs no database.
 */

const CLS_BUDGET = 0.01
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1440, height: 1000 },
  { width: 390, height: 844 },
  { width: 1440, height: 1600 },
]
const CASE_STUDIES = ['lead-attribution', 'churn-retention']

if (PROJECT_COUNT < 14) {
  throw new Error(`project-load-stability: found ${PROJECT_COUNT} projects, expected at least 14`)
}

function narrativeTitles(slug: string): string[] {
  const file = join(process.cwd(), 'src/app/projects', slug, '_components/NarrativeSections.tsx')
  const src = stripComments(readFileSync(file, 'utf8'))
  const titles = [...src.matchAll(/<NarrativeSection\b[^>]*?\btitle="([^"]+)"/g)].map((m) => m[1] ?? '')
  if (titles.length === 0) throw new Error(`project-load-stability: no NarrativeSection titles in ${slug}`)
  return titles
}

const TITLES = new Map(PROJECT_SLUGS_ON_DISK.map((slug) => [slug, narrativeTitles(slug)]))

/** Desktop-size load of a case study with the watch installed, settled after scrolling. */
async function loadAndSettle(page: Page, baseURL: string | undefined, slug: string) {
  await page.setViewportSize({ width: 1440, height: 900 })
  const watch = await watchHydration(page, baseURL)
  await page.goto(`/projects/${slug}`)
  await page.waitForLoadState('networkidle')
  await settlePage(page)
  return watch
}

test.describe('hard-load CLS', () => {
  test.beforeEach(({ browserName: _b }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'layout-shift API is Chromium-only')
  })

  for (const slug of PROJECT_SLUGS_ON_DISK) {
    for (const { width, height } of VIEWPORTS) {
      test(`${slug} ${width}x${height}`, async ({ page, baseURL }, testInfo) => {
        await page.setViewportSize({ width, height })
        const watch = await watchHydration(page, baseURL)
        await page.goto(`/projects/${slug}`)
        await page.waitForLoadState('networkidle')
        expect(await settleLayout(page)).toBe(true)
        const onLoad = await watch.cls()
        testInfo.annotations.push({ type: 'cls', description: `load ${onLoad.toFixed(3)}` })
        expect.soft(onLoad, `${slug} ${width}x${height} CLS (load)`).toBeLessThanOrEqual(CLS_BUDGET)
        await settlePage(page)
        const afterScroll = await watch.cls()
        testInfo.annotations.push({ type: 'cls', description: `after scroll ${afterScroll.toFixed(3)}` })
        expect.soft(afterScroll, `${slug} ${width}x${height} CLS (after scroll)`).toBeLessThanOrEqual(CLS_BUDGET)
        expect(watch.errors).toEqual([])
      })
    }
  }
})

/** Border-box height of each of the five revenue-kpi chart cards (the grid's children). */
async function revenueKpiCardHeights(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const grid = [...document.querySelectorAll('main .grid')].find(
      (g) => g.children.length === 5 && g.className.includes('lg:grid-cols-2'),
    )
    return grid ? [...grid.children].map((c) => c.getBoundingClientRect().height) : []
  })
}

test.describe('revenue-kpi skeleton heights', () => {
  test.beforeEach(({ browserName: _b }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'one engine is enough for box geometry')
  })

  for (const { width, height } of VIEWPORTS) {
    test(`each skeleton card is as tall as its loaded card at ${width}x${height}`, async ({
      browser,
      page,
    }) => {
      // Server HTML (JavaScript off) is the Suspense fallback grid: the same
      // ChartCardSkeleton the lazy charts show while their chunks load.
      const off = await openWithoutJs(browser, '/projects/revenue-kpi')
      await off.page.setViewportSize({ width, height })
      const skeleton = await revenueKpiCardHeights(off.page)
      await off.close()

      await page.setViewportSize({ width, height })
      await page.goto('/projects/revenue-kpi')
      await page.waitForLoadState('networkidle')
      await settlePage(page)
      expect(await settleLayout(page)).toBe(true)
      const loaded = await revenueKpiCardHeights(page)

      expect(skeleton).toHaveLength(5)
      expect(loaded).toHaveLength(5)
      skeleton.forEach((h, i) => {
        expect(Math.abs(h - (loaded[i] ?? 0)), `card ${i}: skeleton ${h} vs loaded ${loaded[i]}`).toBeLessThanOrEqual(0.5)
      })
    })
  }
})

test.describe('synthetic shift control', () => {
  test.beforeEach(({ browserName: _b }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'layout-shift API is Chromium-only')
  })

  test('an injected 300px block reads above the budget', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const watch = await watchHydration(page, baseURL)
    await page.addInitScript(() => {
      window.addEventListener('load', () => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const block = document.createElement('div')
            block.style.height = '300px'
            document.body.prepend(block)
          }),
        )
      })
    })
    await page.goto('/projects/deal-funnel')
    await page.waitForLoadState('networkidle')
    await settleLayout(page)
    expect(await watch.cls()).toBeGreaterThan(CLS_BUDGET)
  })
})

test.describe('timezone independence', () => {
  test.use({ timezoneId: 'Pacific/Auckland' })
  test.beforeEach(({ browserName: _b }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'Chromium only')
  })

  for (const slug of CASE_STUDIES) {
    test(`${slug} hydrates in Auckland`, async ({ page, baseURL }) => {
      const watch = await loadAndSettle(page, baseURL, slug)
      expect(watch.errors).toEqual([])
    })
  }
})

test.describe('server HTML (JavaScript off)', () => {
  for (const slug of PROJECT_SLUGS_ON_DISK) {
    test(`${slug} ships narrative and charts in the HTML`, async ({ browser }) => {
      const { page, close } = await openWithoutJs(browser, `/projects/${slug}`)
      try {
        for (const title of TITLES.get(slug) ?? []) {
          await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeAttached()
        }
        await expect(page.locator('[data-loading], [aria-busy="true"], [role="status"][aria-label="Loading"]')).toHaveCount(0)
        await expect(page.getByText('Loading chart...')).toHaveCount(0)
        if (CASE_STUDIES.includes(slug)) {
          expect(await page.locator('main [data-columns]').count()).toBeGreaterThanOrEqual(1)
          expect(await page.locator('[data-slot="chart-box"]').count()).toBeGreaterThanOrEqual(1)
          const text = await page.locator('main').innerText()
          expect(text.length).toBeGreaterThanOrEqual(3000)
        }
      } finally {
        await close()
      }
    })
  }
})

test.describe('month labels', () => {
  test.beforeEach(({ browserName: _b }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'Chromium only')
  })

  const PAGES = [
    { slug: 'churn-retention', windows: acceptableChurnMonthWindows },
    { slug: 'lead-attribution', windows: acceptableLeadTrendMonthWindows },
  ]

  for (const { slug, windows } of PAGES) {
    test(`${slug} month window follows the Chicago calendar`, async ({ page, baseURL, request }) => {
      const html = await (await request.get(`/projects/${slug}`)).text()
      const found: string[] = []
      for (const m of html.matchAll(/month\\?":\\?"([A-Z][a-z]{2}(?: \d{4})?)\\?"/g)) {
        const label = m[1] ?? ''
        if (!found.includes(label)) found.push(label)
      }
      const matched = windows().find((w) => w.join() === found.join())
      expect(matched, `${slug} labels in HTML: ${found.join(', ')}`).toBeDefined()

      const watch = await loadAndSettle(page, baseURL, slug)
      const ticks = await page.locator('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value').allTextContents()
      expect(ticks.length).toBeGreaterThan(0)
      for (const tick of ticks) expect(matched).toContain(tick.trim())
      expect(watch.errors).toEqual([])
    })
  }
})
