import { expect, type Page, test } from '@playwright/test'
import { LINK_HIT_AREA_PHONE, WORDMARK_HIT_AREA_PHONE } from '../src/components/ui/control'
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
  checkedRouteGroups,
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
 * breadcrumbs, header, card and tile links are excluded by rule in `standaloneLinks`,
 * never by route (D-10). The footer is covered by its own blocks at the end of this file
 * (A11Y-10): phones get the same checks on its 16 links, and 768/1024 prove the desktop
 * footer is unchanged (D-01). Each route loads once at 390 and is resized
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
  const groups = checkedRouteGroups(routes, GROUPS, MAX_PER_GROUP)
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

/** Height, overlap, clip, shift and click checks for already-tagged links. */
async function linkFailures(
  page: Page,
  links: Awaited<ReturnType<typeof standaloneLinks>>,
  where: string,
  tokenSets?: string[][]
) {
  const failures: string[] = []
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
      const shift = await extensionShift(page, link.index, tokenSets)
      if (tokenSets && !shift.constant) failures.push(`${label} carries none of the expected hit-area class sets`)
      if (
        shift.top > TOLERANCE ||
        shift.left > TOLERANCE ||
        shift.prev > TOLERANCE ||
        shift.next > TOLERANCE ||
        shift.scrollHeight !== 0
      ) {
        failures.push(
          `${label} extension moves its text by ${shift.top.toFixed(1)}/${shift.left.toFixed(1)}px, the boxes before/after it by ${shift.prev.toFixed(1)}/${shift.next.toFixed(1)}px and the page by ${shift.scrollHeight}px (hit-area classes ${shift.constant ? 'removed' : 'absent'})`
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
  return failures
}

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

  failures.push(...(await linkFailures(page, links, where)))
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

const FOOTER_LINKS = 16
/** 320 minus a 17px classic scrollbar: no breakpoint lies between 303 and 320, so this reproduces it. */
const FOOTER_PHONE_WIDTHS = [390, 320, 303] as const
const FOOTER_DESKTOP_WIDTHS = [768, 1024] as const
const PHONE_TOKEN_SETS = [LINK_HIT_AREA_PHONE, WORDMARK_HIT_AREA_PHONE].map((c) =>
  c.split(/\s+/)
)

/** Phone footer arithmetic (14px root): `max-md:space-y-8` between items, `max-md:gap-y-4` under a heading. */
const PHONE_LIST_GAP = 28
const PHONE_HEADING_GAP = 14
/** A list item is its text lines plus the strut slack of an inline-flex link in a line box. */
const ITEM_STRUT_SLACK = 4

/**
 * Per-section height arithmetic for the phone footer, so a spacing regression that still
 * clears 44px (a larger gap, a taller item) fails: each list is its items plus the 28px
 * gaps, each item is its line count x 1lh plus the strut slack, each nav is heading + 14px
 * + list.
 */
async function footerHeightFailures(page: Page, width: number): Promise<string[]> {
  const sections = await page.evaluate(() =>
    [...document.querySelectorAll('footer nav')].map((nav) => {
      const h = (el: Element) => el.getBoundingClientRect().height
      const items = [...nav.querySelectorAll('li')].map((li) => {
        const a = li.querySelector('a') as HTMLElement
        const range = document.createRange()
        range.selectNodeContents(a)
        const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
        return {
          height: h(li),
          lines: tops.size,
          lh: Number.parseFloat(getComputedStyle(a).lineHeight),
        }
      })
      return {
        label: nav.getAttribute('aria-label') ?? '',
        nav: h(nav),
        heading: h(nav.querySelector('h2') as Element),
        list: h(nav.querySelector('ul') as Element),
        items,
      }
    })
  )
  const failures: string[] = []
  if (sections.length !== 3) failures.push(`expected 3 footer sections, found ${sections.length}`)
  for (const s of sections) {
    const at = `footer ${s.label} at ${width}px`
    for (const item of s.items) {
      const max = item.lines * item.lh + ITEM_STRUT_SLACK
      if (item.height > max + TOLERANCE) {
        failures.push(`${at}: item ${item.height}px exceeds ${item.lines} line(s) + slack (${max}px)`)
      }
    }
    const list = s.items.reduce((sum, i) => sum + i.height, 0) + (s.items.length - 1) * PHONE_LIST_GAP
    if (Math.abs(s.list - list) > TOLERANCE) {
      failures.push(`${at}: list is ${s.list}px, items + 28px gaps are ${list}px`)
    }
  }
  // The first two sections share subgrid rows (the tallest heading, then the tallest list); the
  // odd last one spans the full row and sizes itself.
  const rows = [sections.slice(0, 2), sections.slice(2)]
  for (const row of rows) {
    const heading = Math.max(...row.map((s) => s.heading))
    const list = Math.max(...row.map((s) => s.list))
    for (const s of row) {
      const expected = heading + PHONE_HEADING_GAP + list
      if (Math.abs(s.nav - expected) > TOLERANCE) {
        failures.push(
          `footer ${s.label} at ${width}px: nav ${s.nav}px, heading + 14px + list is ${expected}px`
        )
      }
    }
  }
  return failures
}

async function openFooterPage(page: Page, width: number) {
  await getOnly(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width, height: 900 })
  await page.goto('/about')
  await page.waitForLoadState('networkidle')
  expect(await settleLayout(page), 'layout settles').toBe(true)
}

for (const width of FOOTER_PHONE_WIDTHS) {
  test(`footer links have 44px hit areas that take the click @${width}px (A11Y-10)`, async ({
    page,
  }) => {
    await openFooterPage(page, width)

    const links = await standaloneLinks(page, 'footer')
    const failures: string[] = []
    if (links.length !== FOOTER_LINKS) {
      failures.push(`expected ${FOOTER_LINKS} footer links, found ${links.length}`)
    }
    failures.push(...(await linkFailures(page, links, `footer at ${width}px`, PHONE_TOKEN_SETS)))
    if (width <= 320) {
      const tops = await page.evaluate(() => {
        const top = (sel: string) =>
          document.querySelector(sel)?.getBoundingClientRect().top ?? Number.NaN
        return {
          h2: [
            top('footer nav[aria-label="Explore"] h2'),
            top('footer nav[aria-label="Revenue Operations"] h2'),
          ],
          link: [
            top('footer nav[aria-label="Explore"] li a'),
            top('footer nav[aria-label="Revenue Operations"] li a'),
          ],
        }
      })
      for (const [name, [a, b]] of Object.entries(tops) as Array<[string, [number, number]]>) {
        if (!(Math.abs(a - b) <= TOLERANCE)) {
          failures.push(`footer ${name} tops differ at ${width}px: ${a} vs ${b}`)
        }
      }
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
    if (overflow > 0) failures.push(`footer page scrolls sideways by ${overflow}px at ${width}px`)
    failures.push(...(await footerHeightFailures(page, width)))
    expect(failures, `every footer link at ${width}px`).toEqual([])
  })
}

for (const width of FOOTER_DESKTOP_WIDTHS) {
  test(`footer keeps its desktop geometry @${width}px (A11Y-10, D-01)`, async ({ page }) => {
    await openFooterPage(page, width)

    const m = await page.evaluate(() => {
      const links = [...document.querySelectorAll<HTMLElement>('footer a[href]')].map((a) => {
        const cs = getComputedStyle(a)
        return {
          label: (a.textContent ?? '').trim(),
          // A flex item is blockified: Privacy and Built-by compute `block` in the flex row.
          display:
            cs.display === 'block' && getComputedStyle(a.parentElement as Element).display === 'flex'
              ? 'inline'
              : cs.display,
          pad: [cs.paddingTop, cs.paddingBottom, cs.marginTop, cs.marginBottom],
          // One line box at most: a label that wraps at 768 is two of them.
          height: Math.max(...[...a.getClientRects()].map((r) => r.height)),
        }
      })
      const gaps = [...document.querySelectorAll('footer ul')].flatMap((ul) => {
        const items = [...ul.children]
        return items.slice(1).map((li, i) => {
          const prev = (items[i] as Element).getBoundingClientRect()
          return li.getBoundingClientRect().top - prev.bottom
        })
      })
      const gap = (el: Element | null, prop: 'rowGap' | 'columnGap') =>
        el ? getComputedStyle(el)[prop] : 'missing'
      const bottom = document.querySelector('footer .border-t.flex')
      return {
        links,
        gaps,
        navRowGaps: [...document.querySelectorAll('footer nav')].map((n) => gap(n, 'rowGap')),
        bottomGap: gap(bottom, 'columnGap'),
        innerRowGap: gap(bottom?.firstElementChild ?? null, 'rowGap'),
      }
    })

    const failures: string[] = []
    if (m.links.length !== FOOTER_LINKS) failures.push(`found ${m.links.length} footer links`)
    for (const l of m.links) {
      if (l.display !== 'inline') failures.push(`"${l.label}" display ${l.display}`)
      if (l.pad.some((v) => v !== '0px')) failures.push(`"${l.label}" padding/margin ${l.pad}`)
      if (l.height >= 30) failures.push(`"${l.label}" is ${l.height.toFixed(1)}px tall`)
    }
    for (const g of m.gaps) {
      if (Math.abs(g - 7) > TOLERANCE) failures.push(`list item gap ${g.toFixed(2)}px, want 7`)
    }
    if (m.navRowGaps.length !== 3 || m.navRowGaps.some((g) => g !== '10.5px')) {
      failures.push(`nav row-gaps ${m.navRowGaps}, want 10.5px x3`)
    }
    if (m.bottomGap !== '10.5px') failures.push(`bottom row column-gap ${m.bottomGap}`)
    if (m.innerRowGap !== '3.5px') failures.push(`copyright row row-gap ${m.innerRowGap}`)
    expect(failures, `footer at ${width}px`).toEqual([])
  })
}
