import { expect, test } from '@playwright/test'
import { postCards } from './_helpers/blog'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly, settlePage } from './_helpers/settle'

/**
 * SCALE-04: the computed section rhythm per role, measured in the browser (the cascade result,
 * not the class names). Every site renders `data-rhythm="top|band|cta"` from SECTION_RHYTHM
 * (src/lib/section-rhythm.ts); the root is 14px, so one spacing unit is 3.5px.
 *
 *   top : pt-24 pb-16 lg:pt-32 lg:pb-20 -> 24*3.5=84 / 16*3.5=56  below 1024px;  32*3.5=112 / 20*3.5=70 at >=1024px
 *   band: py-16 lg:py-20                 -> 56 / 56 below 1024px;                  70 / 70 at >=1024px
 *   cta : py-16 lg:py-20                 -> equal to band (owner choice A)
 *
 * 390px is below `lg`, 1440px above it (`lg` = 64rem = 1024px; media queries ignore the root size).
 */
type Role = 'top' | 'band' | 'cta'
const EXPECTED: Record<number, Record<Role, [number, number]>> = {
  390: { top: [84, 56], band: [56, 56], cta: [56, 56] },
  1440: { top: [112, 70], band: [70, 70], cta: [70, 70] },
}

interface RouteCase {
  name: string
  path: string
  /** Counts of top/band/cta sites on the route. */
  counts: [number, number, number]
  db?: boolean
  notFound?: boolean
}

const FIRST_POST = '__first_blog_post__'

const ROUTES: RouteCase[] = [
  { name: 'home', path: '/', counts: [1, 3, 1] },
  { name: 'about', path: '/about', counts: [1, 3, 1] },
  { name: 'projects', path: '/projects', counts: [1, 1, 1] },
  { name: 'contact', path: '/contact', counts: [1, 1, 0] },
  { name: 'contact sent', path: '/contact/sent', counts: [1, 0, 0] },
  { name: 'tools hub', path: '/tools', counts: [1, 0, 0] },
  { name: 'pipeline calculator', path: '/tools/pipeline-coverage-calculator', counts: [1, 0, 0] },
  { name: 'revops scorecard', path: '/tools/revops-maturity-scorecard', counts: [1, 0, 0] },
  { name: 'privacy', path: '/privacy', counts: [1, 0, 0] },
  { name: 'resume', path: '/resume', counts: [1, 0, 0] },
  { name: 'resume view', path: '/resume/view', counts: [1, 0, 0] },
  { name: 'project detail', path: '/projects/revenue-kpi', counts: [1, 0, 0] },
  { name: 'blog', path: '/blog', counts: [1, 0, 0], db: true },
  { name: 'blog post', path: FIRST_POST, counts: [1, 0, 0], db: true },
  { name: 'blog category', path: '/blog/category/__first_category__', counts: [1, 0, 0], db: true },
  { name: '404 root', path: '/this-route-does-not-exist', counts: [1, 0, 0], notFound: true },
  { name: '404 project', path: '/projects/no-such-project', counts: [1, 0, 0], notFound: true },
  { name: '404 blog post', path: '/blog/no-such-post', counts: [1, 0, 0], db: true, notFound: true },
  {
    name: '404 blog category',
    path: '/blog/category/no-such-category',
    counts: [1, 0, 0],
    db: true,
    notFound: true,
  },
]

for (const route of ROUTES) {
  for (const width of [390, 1440] as const) {
    test(`${route.name} rhythm @${width}px`, async ({ page, request }) => {
      if (route.db) test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
      await getOnly(page)
      await page.setViewportSize({ width, height: 900 })

      let target = route.path
      if (route.path === FIRST_POST) {
        await page.goto('/blog')
        await page.waitForLoadState('networkidle')
        target = (await postCards(page).first().getAttribute('href')) ?? ''
        expect(target).toMatch(/^\/blog\/[^/]+$/)
      } else if (route.path.endsWith('__first_category__')) {
        await page.goto('/blog')
        await page.waitForLoadState('networkidle')
        const href = await page
          .locator('a[href^="/blog/category/"]')
          .first()
          .getAttribute('href')
        expect(href).toMatch(/^\/blog\/category\/[^/]+$/)
        target = href ?? ''
      }

      const response = await page.goto(target)
      if (route.notFound) expect(response?.status(), `${target} status`).toBe(404)
      await settlePage(page)

      const sites = await page.evaluate(() => {
        // The hook sits inside <main>, on <main> itself (tools, privacy, not-found shells), or on
        // a wrapper around <main> (ProjectPageLayout), so read the document, not `main [..]`.
        const all = Array.from(document.querySelectorAll<HTMLElement>('[data-rhythm]'))
        return {
          firstInMain: all[0]?.dataset.rhythm ?? null,
          sites: all.map((el) => {
            const cs = getComputedStyle(el)
            return {
              role: el.dataset.rhythm ?? '',
              top: Number.parseFloat(cs.paddingTop),
              bottom: Number.parseFloat(cs.paddingBottom),
            }
          }),
        }
      })

      expect(sites.firstInMain, `${target} first [data-rhythm] in main`).toBe('top')
      const counts = (['top', 'band', 'cta'] as const).map(
        (role) => sites.sites.filter((s) => s.role === role).length,
      )
      expect(counts, `${target} top/band/cta counts`).toEqual(route.counts)
      expect(counts[0], `${target} exactly one top`).toBe(1)

      for (const site of sites.sites) {
        const [top, bottom] = EXPECTED[width]?.[site.role as Role] ?? [Number.NaN, Number.NaN]
        expect(site.top, `${target} ${site.role} padding-top @${width}`).toBeCloseTo(top, 1)
        expect(site.bottom, `${target} ${site.role} padding-bottom @${width}`).toBeCloseTo(
          bottom,
          1,
        )
      }
    })
  }
}
