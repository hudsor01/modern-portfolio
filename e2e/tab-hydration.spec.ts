import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type ConsoleMessage, expect, test } from '@playwright/test'
import { stripComments } from '../src/lib/__tests__/source-scan'
import { tabFile, tabsFor } from './_helpers/chart-pages'
import { getOnly } from './_helpers/settle'

/**
 * Tab pages are prerendered with `force-static`, so their HTML cannot know `?tab=`
 * and holds the default (first) tab. Loading any tab URL directly must hydrate
 * cleanly (no React #418 page error), show that tab's content, press that tab's
 * button, and not shift the layout (CLS < 0.1 at 390 and 1440). Discovered from
 * source: every *PageContent.tsx that calls useTabQueryState, every tab in its
 * `const tabs = [...] as const`, plus the bare URL and, for one page, an unknown
 * ?tab= (both the first tab). With JavaScript off, the bare URL must show the
 * default tab's headings and captions. Chromium only.
 *
 * GET-only: getOnly aborts every non-GET; Sentry envelopes are fulfilled so a
 * reported error cannot leave the machine and an aborted envelope logs nothing.
 */

const PROJECTS_DIR = join(process.cwd(), 'src/app/projects')

const TAB_PAGES = readdirSync(PROJECTS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .filter((slug) => {
    const dir = join(PROJECTS_DIR, slug, '_components')
    let files: string[]
    try {
      files = readdirSync(dir)
    } catch {
      return false
    }
    return files.some(
      (f) =>
        f.endsWith('PageContent.tsx') &&
        /\buseTabQueryState\(/.test(stripComments(readFileSync(join(dir, f), 'utf8'))),
    )
  })
  .sort()
  .map((slug) => ({ slug, tabs: tabsFor(slug) }))

if (TAB_PAGES.length < 6) {
  throw new Error(`tab-hydration: found ${TAB_PAGES.length} tab pages, expected at least 6`)
}
for (const { slug, tabs } of TAB_PAGES) {
  if (tabs.length < 2) throw new Error(`tab-hydration: ${slug} calls useTabQueryState but has no tabs tuple`)
}

/** useTabQueryState's key -> button label ('top-performers' -> 'Top performers'). */
function label(tab: string): string {
  const spaced = tab.replace(/-/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/**
 * Tabs whose first heading is computed: OperationsTab titles each department card
 * `${dept.department} Operations`, and departmentMetrics starts with Sales. Both
 * halves are checked against the source below, so a change fails here, not silently.
 */
const COMPUTED_HEADINGS: Record<string, { heading: string; template: string; data: [string, string] }> = {
  'revenue-operations-center/operations': {
    heading: 'Sales Operations',
    template: '`${dept.department} Operations`',
    data: ['src/app/projects/revenue-operations-center/data/constants.ts', "department: 'Sales'"],
  },
}

/** The tab's first heading as written in its *Tab.tsx: a static `title="..."` or `<h3>...</h3>`. */
function headingFor(slug: string, tab: string): string {
  const file = tabFile(slug, tab)
  const computed = COMPUTED_HEADINGS[`${slug}/${tab}`]
  if (computed) {
    const src = readFileSync(file, 'utf8')
    const data = readFileSync(join(process.cwd(), computed.data[0]), 'utf8')
    const firstDepartment = /department: '[^']+'/.exec(data)?.[0]
    if (!src.includes(computed.template) || firstDepartment !== computed.data[1]) {
      throw new Error(`tab-hydration: ${slug}/${tab} heading source changed: update COMPUTED_HEADINGS`)
    }
    return computed.heading
  }
  const m = /\btitle="([^"]+)"|<h3\b[^>]*>([^<{]+)<\/h3>/.exec(stripComments(readFileSync(file, 'utf8')))
  const heading = (m?.[1] ?? m?.[2])?.trim()
  if (!heading) throw new Error(`tab-hydration: no static heading in ${file}: add it to COMPUTED_HEADINGS`)
  return heading
}

const SENTRY_INGEST = /^https:\/\/[^/]+\.ingest\.(?:[a-z]+\.)?sentry\.io\//

/**
 * The only console errors a local production server logs on these pages: Vercel Web
 * Analytics and Speed Insights load /_vercel/* scripts that only Vercel serves, so the
 * standalone server answers 404 (text/plain) and the browser refuses to run them.
 */
const VERCEL_SCRIPTS = ['/_vercel/insights/script.js', '/_vercel/speed-insights/script.js']

function isLocalVercelScriptError(message: ConsoleMessage, origin: string): boolean {
  const text = message.text()
  return VERCEL_SCRIPTS.some((path) => {
    const src = `${origin}${path}`
    return (
      (text === 'Failed to load resource: the server responded with a status of 404 (Not Found)' &&
        message.location().url === src) ||
      text ===
        `Refused to execute script from '${src}' because its MIME type ('text/plain') is not executable, and strict MIME type checking is enabled.`
    )
  })
}

declare global {
  interface Window {
    __tabCls: number
  }
}

/** The page TAB_PAGES lists first also gets an unknown `?tab=`, which must fall back to its first tab. */
const UNKNOWN_TAB = 'not-a-tab'
const WIDTHS = [390, 1440]

for (const [index, { slug, tabs }] of TAB_PAGES.entries()) {
  const headings = new Map(tabs.map((t) => [t, headingFor(slug, t)]))
  if (new Set(headings.values()).size !== tabs.length) {
    throw new Error(`tab-hydration: ${slug} tabs share a heading, so the spec cannot tell them apart`)
  }
  const first = tabs[0] as string

  const cases = [
    { url: `/projects/${slug}`, tab: first },
    ...tabs.map((tab) => ({ url: `/projects/${slug}?tab=${tab}`, tab })),
    ...(index === 0 ? [{ url: `/projects/${slug}?tab=${UNKNOWN_TAB}`, tab: first }] : []),
  ]

  for (const width of WIDTHS) {
    for (const { url, tab } of cases) {
      test(`${url} @${width}px hydrates with the ${tab} tab shown and pressed`, async ({ page, baseURL }, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'hydration is engine-independent; runs once')
        const origin = new URL(baseURL as string).origin
        await page.setViewportSize({ width, height: 900 })

        const errors: string[] = []
        page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
        page.on('console', (m) => {
          if (m.type() === 'error' && !isLocalVercelScriptError(m, origin)) {
            errors.push(`console.error: ${m.text()}`)
          }
        })
        await page.addInitScript(() => {
          window.__tabCls = 0
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number }
              if (!shift.hadRecentInput) window.__tabCls += shift.value
            }
          }).observe({ type: 'layout-shift', buffered: true })
        })
        await getOnly(page)
        // Registered after getOnly, so it handles Sentry envelopes before getOnly aborts them.
        await page.route(SENTRY_INGEST, (route) =>
          route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
        )

        await page.goto(url)
        await page.waitForLoadState('networkidle')

        await expect(page.getByRole('heading', { name: headings.get(tab), exact: true })).toBeVisible()
        for (const [other, heading] of headings) {
          if (other === tab) continue
          await expect(page.getByRole('heading', { name: heading, exact: true }), `${other} content`).toHaveCount(0)
        }
        await expect(page.locator('[data-slot="tab-skeleton"]')).toHaveCount(0)

        const pills = page.locator('[data-testid="timeframe-selector"] button')
        const pressed = pills.and(page.locator('[aria-pressed="true"]'))
        await expect(pressed).toHaveCount(1)
        await expect(pressed).toHaveText(label(tab))
        // The live pills replaced the disabled prerendered ones.
        await expect(pills.and(page.locator(':disabled'))).toHaveCount(0)

        // Deep links swap the prerendered default tab for the URL's tab at hydration.
        const cls = await page.evaluate(() => window.__tabCls)
        testInfo.annotations.push({ type: 'cls', description: `${url} @${width}px: ${cls.toFixed(4)}` })
        expect(cls, 'cumulative layout shift').toBeLessThan(0.1)
        expect(errors).toEqual([])
      })
    }
  }

  /**
   * Without JavaScript, the canonical (bare) URL shows what crawlers that don't render
   * JS index: the default tab's headings and captions, with its pill pressed. The
   * captions must read exactly as the browser renders them.
   */
  test(`/projects/${slug} without JavaScript shows the ${first} tab`, async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'prerendered HTML is engine-independent; runs once')
    const url = `/projects/${slug}`
    const captionsOf = (page: import('@playwright/test').Page) =>
      page.locator('main [data-slot="chart-caption"]').allTextContents()

    const live = await browser.newContext()
    const noJs = await browser.newContext({ javaScriptEnabled: false })
    try {
      const livePage = await live.newPage()
      await getOnly(livePage)
      await livePage.route(SENTRY_INGEST, (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
      )
      await livePage.goto(url)
      await livePage.waitForLoadState('networkidle')
      const liveCaptions = await captionsOf(livePage)

      const page = await noJs.newPage()
      await getOnly(page)
      await page.goto(url)
      const titles = [...stripComments(readFileSync(tabFile(slug, first), 'utf8')).matchAll(/\btitle="([^"]+)"/g)].map(
        (m) => m[1] as string,
      )
      expect(titles.length, `${first} tab has no static titles`).toBeGreaterThan(0)
      for (const title of titles) {
        await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
      }
      for (const [other, heading] of headings) {
        if (other !== first) await expect(page.getByRole('heading', { name: heading, exact: true })).toHaveCount(0)
      }
      expect(liveCaptions.length, 'no captions rendered').toBeGreaterThan(0)
      expect(await captionsOf(page)).toEqual(liveCaptions)
      await expect(page.locator('[data-slot="tab-skeleton"]')).toHaveCount(0)

      const pressed = page.locator('[data-testid="timeframe-selector"] button[aria-pressed="true"]')
      await expect(pressed).toHaveText(label(first))
      await expect(page.locator('[data-testid="timeframe-selector"] button:not(:disabled)')).toHaveCount(0)
    } finally {
      await live.close()
      await noJs.close()
    }
  })
}
