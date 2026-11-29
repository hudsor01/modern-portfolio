import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type ConsoleMessage, expect, test } from '@playwright/test'
import { stripComments } from '../src/lib/__tests__/source-scan'
import { tabFile, tabsFor } from './_helpers/chart-pages'
import { getOnly } from './_helpers/settle'

/**
 * Tab pages are prerendered with `force-static`, so their HTML cannot know `?tab=`.
 * Loading any tab URL directly must hydrate cleanly (no React #418 page error), show
 * that tab's content, press that tab's button, and not shift the layout. Discovered
 * from source: every *PageContent.tsx that calls useTabQueryState, every tab in its
 * `const tabs = [...] as const`, plus the bare URL (the first tab). Chromium only.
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

for (const { slug, tabs } of TAB_PAGES) {
  const headings = new Map(tabs.map((t) => [t, headingFor(slug, t)]))
  if (new Set(headings.values()).size !== tabs.length) {
    throw new Error(`tab-hydration: ${slug} tabs share a heading, so the spec cannot tell them apart`)
  }

  const cases = [
    { url: `/projects/${slug}`, tab: tabs[0] as string },
    ...tabs.map((tab) => ({ url: `/projects/${slug}?tab=${tab}`, tab })),
  ]

  for (const { url, tab } of cases) {
    test(`${url} hydrates with the ${tab} tab shown and pressed`, async ({ page, baseURL }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'hydration is engine-independent; runs once')
      const origin = new URL(baseURL as string).origin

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

      const pressed = page.locator('[data-testid="timeframe-selector"] button[aria-pressed="true"]')
      await expect(pressed).toHaveCount(1)
      await expect(pressed).toHaveText(label(tab))

      expect(await page.evaluate(() => window.__tabCls), 'cumulative layout shift').toBeLessThan(0.1)
      expect(errors).toEqual([])
    })
  }
}
