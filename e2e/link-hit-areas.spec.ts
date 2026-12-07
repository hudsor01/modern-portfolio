import { expect, type Page, test } from '@playwright/test'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import {
  extensionShift,
  FLOOR_PX,
  HIT_TARGET_PX,
  hitProbeMisses,
  otherTargets,
  standaloneLinks,
} from './_helpers/link-hit-areas'
import { getOnly, settleLayout } from './_helpers/settle'
import {
  EXTRA_ROUTES,
  MISSING_ROUTE,
  routeGroup,
  sitemapListing,
  sweptSitemapPaths,
} from './_helpers/sitemap'

/**
 * HDR-03 (AUD-24, D-08..D-11): every standalone text link in <main>, on every sitemap
 * URL plus /resume/view, /contact/sent, the not-found pages and a /blog search, has a
 * hit box at least 44px tall at 390 and 320 that overlaps no other target, takes the
 * click (elementFromPoint above and below the text line and inside both box edges
 * resolves to the link), moves nothing when its extension is taken away (text line,
 * the boxes before and after it and the page height, against the link's pre-phase
 * display), and keeps
 * its focus outline unclipped. Sized controls (Button links, BackButton: fixed control
 * heights) are measured against the 24px floor only. Running-text links, nav,
 * breadcrumbs, header, footer, card and tile links are excluded by rule in
 * `standaloneLinks`, never by route (D-10). Each route loads once at 390 and is resized
 * to 320. The sweep is split into route groups so CI's count-based shards balance; a
 * coverage test proves no route is dropped. GET-only.
 */

const WIDTHS = [390, 320] as const
const TOLERANCE = 0.5
const GROUPS = 8
const MAX_PER_GROUP = 12

/** Not-found templates of their own (the project one) and the search render of /blog. */
const EXTRA = [...EXTRA_ROUTES, '/projects/nope', '/blog?q=revenue']
const NOT_FOUND_ROUTES = new Set([MISSING_ROUTE, '/projects/nope'])
const POST = /^\/blog\/(?!category\/)[^/]+$/
const CATEGORY = /^\/blog\/category\/[^/]+$/

interface Expected {
  selector: string
  count: number
}

const NOT_FOUND: Expected = { selector: 'main a[data-track-location="not-found"]', count: 1 }

/** Links the sweep must find on a route (standalone, or a sized control). Every other route still runs every check. */
function expectedOn(route: string): Expected[] {
  if (NOT_FOUND_ROUTES.has(route)) return [NOT_FOUND]
  if (route === '/') {
    return [{ selector: 'main a[data-track-location="home-featured"][href="/projects"]', count: 1 }]
  }
  if (route === '/about') return [{ selector: 'main a[data-track="Email Click"]', count: 1 }]
  if (route === '/privacy') return [{ selector: 'main a[href="/contact"]', count: 1 }]
  if (/^\/tools\/[^/]+$/.test(route)) {
    return [{ selector: 'main a[data-track-location="tool-related"]', count: 4 }]
  }
  if (/^\/projects\/[^/]+$/.test(route)) {
    return [{ selector: '[data-testid="back-button"]', count: 1 }]
  }
  if (POST.test(route)) return [{ selector: 'main a[href="/blog"]', count: 2 }]
  if (CATEGORY.test(route)) return [{ selector: 'main a[href="/blog"]', count: 1 }]
  return []
}

/** Every route the sweep covers, sorted so every worker computes the same groups. */
async function allRoutes(page: Page): Promise<string[]> {
  return [...new Set([...(await sweptSitemapPaths(page.request)), ...EXTRA])].sort()
}

test.describe.configure({ mode: 'parallel' })

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name === 'mobile-chrome',
    'Chromium engine again; its 390px viewport is one of the swept widths'
  )
})

test('route groups cover every sitemap URL and extra route exactly once', async ({ page }) => {
  const routes = await allRoutes(page)
  const groups = Array.from({ length: GROUPS }, (_, i) => routeGroup(routes, i, GROUPS))
  for (const [i, g] of groups.entries()) {
    expect(g.length, `group ${i + 1} is non-empty`).toBeGreaterThan(0)
    expect(g.length, `group ${i + 1} stays within ${MAX_PER_GROUP}`).toBeLessThanOrEqual(
      MAX_PER_GROUP
    )
  }
  const { rawPaths } = await sitemapListing(page.request)
  for (const route of [...rawPaths, ...EXTRA]) {
    expect(groups.filter((g) => g.includes(route)).length, `${route} runs once`).toBe(1)
  }
  if (await databaseAvailable(page.request)) {
    expect(routes.some((r) => POST.test(r)), 'at least one /blog/<slug> post').toBe(true)
    expect(routes.some((r) => CATEGORY.test(r)), 'at least one /blog/category/<slug>').toBe(true)
  } else {
    test.info().annotations.push({ type: 'coverage', description: NEEDS_DATABASE })
  }
})

/** Measures every standalone link on the loaded page and returns the failures. */
async function sweep(page: Page, route: string, width: number, expected: Expected[]) {
  const failures: string[] = []
  const links = await standaloneLinks(page)
  const where = `${route} at ${width}px`

  for (const { selector, count } of expected) {
    const found = await page.locator(`${selector}[data-hit-probe]`).count()
    if (found !== count) {
      failures.push(`${where}: expected ${count} swept link(s) for ${selector}, found ${found}`)
    }
  }

  const overlaps = await otherTargets(page)
  for (const link of links) {
    const label = `${where}: "${link.label}" (${link.selectorHint})`
    const height = link.rect.height
    if (link.sized) {
      if (height < FLOOR_PX - TOLERANCE) {
        failures.push(`${label} is a sized control ${height.toFixed(1)}px tall, below ${FLOOR_PX}px`)
      }
    } else if (height < HIT_TARGET_PX - TOLERANCE) {
      failures.push(`${label} is ${height.toFixed(1)}px tall, below ${HIT_TARGET_PX}px`)
    }
    const hit = overlaps[link.index]?.overlaps ?? []
    if (hit.length > 0) failures.push(`${label} overlaps ${hit.join('; ')}`)
    if (link.clipped) failures.push(`${label} focus outline clipped by ${link.clipped}`)
    if (!link.sized) {
      const shift = await extensionShift(page, link.index)
      if (
        shift.top > TOLERANCE ||
        shift.left > TOLERANCE ||
        shift.prev > TOLERANCE ||
        shift.next > TOLERANCE ||
        shift.scrollHeight !== 0
      ) {
        failures.push(
          `${label} extension moves its text by ${shift.top.toFixed(1)}/${shift.left.toFixed(1)}px, the boxes before/after it by ${shift.prev.toFixed(1)}/${shift.next.toFixed(1)}px and the page by ${shift.scrollHeight}px (LINK_HIT_AREA ${shift.constant ? 'removed' : 'absent'})`
        )
      }
    }
  }
  // Last: hit-testing scrolls each link into view.
  for (const link of links) {
    for (const miss of await hitProbeMisses(page, link.index)) {
      failures.push(`${where}: "${link.label}" (${link.selectorHint}) ${miss}`)
    }
  }
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }))
  return failures
}

for (let index = 0; index < GROUPS; index += 1) {
  test(`standalone links have 44px hit areas that take the click @${WIDTHS.join('/')}px, group ${index + 1}/${GROUPS} (HDR-03)`, async ({
    page,
  }) => {
    test.setTimeout(240_000)
    await getOnly(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const routes = routeGroup(await allRoutes(page), index, GROUPS)
    expect(routes.length).toBeGreaterThan(0)

    const failures: string[] = []
    for (const route of routes) {
      await page.setViewportSize({ width: WIDTHS[0], height: 900 })
      const response = await page.goto(route)
      const want = NOT_FOUND_ROUTES.has(route) ? 404 : 200
      if (response?.status() !== want) {
        failures.push(`${route}: status ${response?.status()} (want ${want})`)
      }
      await page.waitForLoadState('networkidle')
      for (const width of WIDTHS) {
        if (width !== WIDTHS[0]) await page.setViewportSize({ width, height: 900 })
        if (!(await settleLayout(page))) {
          failures.push(`${route} at ${width}px: layout did not settle`)
          continue
        }
        failures.push(...(await sweep(page, route, width, expectedOn(route))))
      }
    }
    expect(failures, `every standalone link in group ${index + 1}`).toEqual([])
  })
}
