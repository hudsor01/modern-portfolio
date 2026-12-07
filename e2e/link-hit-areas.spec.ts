import { expect, type Page, test } from '@playwright/test'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { firstPostHref } from './_helpers/blog'
import {
  extensionShift,
  FLOOR_PX,
  HIT_TARGET_PX,
  hitProbeMisses,
  otherTargets,
  standaloneLinks,
} from './_helpers/link-hit-areas'
import { getOnly, settleLayout } from './_helpers/settle'

/**
 * HDR-03 (AUD-24, D-08..D-11): every standalone text link in <main> has a hit box
 * at least 44px tall at 390 and 320 that overlaps no other target, takes the click
 * (elementFromPoint above and below the text line and inside both box edges resolves
 * to the link), moves nothing when its extension is taken away (text line, the boxes
 * before and after it and the page height, against the link's pre-phase display), and
 * keeps its focus outline unclipped. Sized controls
 * (Button links, BackButton: fixed control heights) are measured against the 24px
 * floor only. Running-text links, nav, breadcrumbs, header and footer are out of
 * scope (D-10). GET-only; geometry is read at scroll position 0 without scrolling.
 */

const WIDTHS = [390, 320] as const
const TOLERANCE = 0.5

interface Expected {
  selector: string
  count: number
}

interface RouteCase {
  route: string
  /** Links the sweep must find on the route (standalone, or a sized control). */
  expected: Expected[]
}

const TOOL_RELATED: Expected = { selector: 'main a[data-track-location="tool-related"]', count: 4 }
const NOT_FOUND: Expected = { selector: 'main a[data-track-location="not-found"]', count: 1 }

const ROUTES: RouteCase[] = [
  {
    route: '/',
    expected: [
      { selector: 'main a[data-track-location="home-featured"][href="/projects"]', count: 1 },
    ],
  },
  { route: '/about', expected: [{ selector: 'main a[data-track="Email Click"]', count: 1 }] },
  { route: '/privacy', expected: [{ selector: 'main a[href="/contact"]', count: 1 }] },
  { route: '/nope-404', expected: [NOT_FOUND] },
  { route: '/projects/nope', expected: [NOT_FOUND] },
  { route: '/tools/pipeline-coverage-calculator', expected: [TOOL_RELATED] },
  { route: '/tools/revops-maturity-scorecard', expected: [TOOL_RELATED] },
  { route: '/projects', expected: [] },
  { route: '/tools', expected: [] },
  { route: '/contact', expected: [] },
  { route: '/contact/sent', expected: [] },
  { route: '/resume', expected: [] },
  { route: '/projects/revenue-kpi', expected: [{ selector: '[data-testid="back-button"]', count: 1 }] },
]

test.describe.configure({ mode: 'parallel' })

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name === 'mobile-chrome',
    'Chromium engine again; its 390px viewport is one of the swept widths'
  )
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

async function open(page: Page, route: string, width: number) {
  await getOnly(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width, height: 900 })
  await page.goto(route)
  await page.waitForLoadState('networkidle')
  expect(await settleLayout(page), `${route} at ${width}px: layout did not settle`).toBe(true)
}

for (const width of WIDTHS) {
  for (const { route, expected } of ROUTES) {
    test(`${route} at ${width}px: standalone links have 44px hit areas (HDR-03)`, async ({
      page,
    }) => {
      await open(page, route, width)
      expect(await sweep(page, route, width, expected)).toEqual([])
    })
  }

  test(`first blog post at ${width}px: standalone links have 44px hit areas (HDR-03)`, async ({
    page,
  }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    const post = await firstPostHref(page)
    await open(page, post, width)
    const expected = [{ selector: 'main a[href="/blog"]', count: 2 }]
    expect(await sweep(page, post, width, expected)).toEqual([])
  })

  test(`first blog category at ${width}px: standalone links have 44px hit areas (HDR-03)`, async ({
    page,
  }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    const post = await firstPostHref(page)
    await page.goto(post)
    const category = await page.locator('main a[href^="/blog/category/"]').first().getAttribute('href')
    expect(category, `${post} links no category`).toBeTruthy()
    await open(page, category as string, width)
    const expected = [{ selector: 'main a[href="/blog"]', count: 1 }]
    expect(await sweep(page, category as string, width, expected)).toEqual([])
  })
}
