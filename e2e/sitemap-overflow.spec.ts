import AxeBuilder from '@axe-core/playwright'
import type { APIRequestContext } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { CHART_PAGES } from './_helpers/chart-pages'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly } from './_helpers/settle'
import { focusablePre, tableScrollLabel, wrapTables } from '../src/lib/table-scroll'

/**
 * SCALE-01 narrow-phone guard (25.1): every sitemap URL plus the extra routes
 * and every project tab, at 320/360/375/390, never scrolls sideways and never
 * clips a heading. The sweep is split into width x route-group tests so CI's
 * count-based shards balance; a coverage test proves no URL is dropped.
 * GET-only: getOnly aborts every non-GET, so nothing is ever submitted.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']
const WIDTHS = [320, 360, 375, 390] as const
const GROUPS = 8
const MAX_PER_GROUP = 12
const MISSING = '/this-page-does-not-exist'
const EXTRA = ['/resume/view', '/contact/sent', MISSING]
const TAB_PATHS = CHART_PAGES.flatMap((p) => p.urls.map((u) => u.url)).filter((u) =>
  u.includes('?tab='),
)
if (TAB_PATHS.length === 0) {
  throw new Error('sitemap-overflow: no project ?tab= URLs discovered from source')
}

interface Sitemap {
  /** Pathnames from the `<loc>` parse every test uses. */
  paths: string[]
  /** Pathnames read a second, independent way (string splitting, no regex), for the coverage test. */
  rawPaths: string[]
}

/**
 * One sitemap fetch per worker, shared by every test in it, so the coverage test and the
 * group tests in a worker read the same list. A rejected fetch fails every test in the
 * worker the same way.
 */
let sitemapCache: Promise<Sitemap> | undefined

function sitemap(request: APIRequestContext): Promise<Sitemap> {
  sitemapCache ??= (async () => {
    const response = await request.get('/sitemap.xml')
    if (!response.ok()) throw new Error(`/sitemap.xml responded ${response.status()}`)
    const xml = await response.text()
    const paths = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(
      (m) => new URL(m[1] as string).pathname,
    )
    const rawPaths = xml
      .split('<loc>')
      .slice(1)
      .map((chunk) => new URL(chunk.slice(0, chunk.indexOf('</loc>')).trim()).pathname)
    return { paths, rawPaths }
  })()
  return sitemapCache
}

async function sitemapPaths(request: APIRequestContext): Promise<string[]> {
  const { paths } = await sitemap(request)
  expect(paths.length, 'sitemap lists at least 20 URLs').toBeGreaterThanOrEqual(20)
  return paths
}

/**
 * Every URL the sweep covers, sorted. The sitemap is force-dynamic and ordered by
 * publishedAt only, so two workers can read posts that share a timestamp in different
 * orders; sorting makes every worker compute the same groups.
 */
async function allPaths(request: APIRequestContext): Promise<string[]> {
  const all = [...(await sitemapPaths(request)), ...EXTRA, ...TAB_PATHS]
  return [...new Set(all)].sort()
}

function group(paths: string[], index: number): string[] {
  return paths.filter((_, i) => i % GROUPS === index)
}

test.describe.configure({ mode: 'parallel' })

test('route groups cover every URL exactly once', async ({ request }) => {
  const paths = await allPaths(request)
  expect(paths.length, 'raise GROUPS: too many URLs for the groups').toBeLessThanOrEqual(
    GROUPS * MAX_PER_GROUP,
  )
  const groups = Array.from({ length: GROUPS }, (_, i) => group(paths, i))
  for (const [i, g] of groups.entries()) {
    expect(g.length, `group ${i + 1} is non-empty`).toBeGreaterThan(0)
    expect(g.length, `group ${i + 1} stays within ${MAX_PER_GROUP}`).toBeLessThanOrEqual(
      MAX_PER_GROUP,
    )
  }

  // Checked against the sitemap read independently of the parser the groups use, so a
  // <loc> the parse drops or a path no group runs fails here.
  const { rawPaths } = await sitemap(request)
  expect(new Set(rawPaths).size, 'the sitemap lists no URL twice').toBe(rawPaths.length)
  const extras = [...EXTRA, ...TAB_PATHS]
  expect(
    extras.filter((p) => rawPaths.includes(p)),
    'extras and tabs are not sitemap URLs',
  ).toEqual([])
  const runs = (path: string) => groups.filter((g) => g.includes(path)).length
  for (const path of [...rawPaths, ...extras]) {
    expect(runs(path), `${path} runs in exactly one group`).toBe(1)
  }
  expect(
    groups.reduce((sum, g) => sum + g.length, 0),
    'group sizes add up to the sitemap URLs plus the extras and tabs',
  ).toBe(rawPaths.length + EXTRA.length + TAB_PATHS.length)

  if (await databaseAvailable(request)) {
    expect(
      paths.some((p) => /^\/blog\/(?!category\/)[^/]+$/.test(p)),
      'at least one /blog/<slug> post',
    ).toBe(true)
    expect(
      paths.some((p) => /^\/blog\/category\/[^/]+$/.test(p)),
      'at least one /blog/category/<slug>',
    ).toBe(true)
  } else {
    test.info().annotations.push({ type: 'coverage', description: NEEDS_DATABASE })
  }
})

for (const width of WIDTHS) {
  for (let index = 0; index < GROUPS; index += 1) {
    test(`no sideways scroll or clipped heading @${width}px, group ${index + 1}/${GROUPS}`, async ({
      page,
      request,
    }) => {
      test.setTimeout(120_000)
      await getOnly(page)
      await page.setViewportSize({ width, height: 800 })
      const paths = group(await allPaths(request), index)
      expect(paths.length).toBeGreaterThan(0)

      const failures: string[] = []
      for (const path of paths) {
        const response = await page.goto(path)
        const want = path === MISSING ? 404 : 200
        if (response?.status() !== want) {
          failures.push(`${path} @${width}: status ${response?.status()} (want ${want})`)
        }
        await page.waitForLoadState('networkidle')
        await page.evaluate(() => document.fonts.ready)
        const measured = await page.evaluate(() => {
          const root = document.documentElement
          const clipped: string[] = []
          for (const el of document.querySelectorAll<HTMLElement>('h1, h2, h3')) {
            const rect = el.getBoundingClientRect()
            if (rect.width <= 1 || rect.height <= 1) continue
            if (el.closest('.sr-only')) continue
            if (getComputedStyle(el).textOverflow === 'ellipsis') continue
            if (el.scrollWidth > el.clientWidth) {
              const text = (el.textContent ?? '').trim().slice(0, 40)
              clipped.push(
                `${el.tagName.toLowerCase()} "${text}" ${el.scrollWidth}/${el.clientWidth}`,
              )
            }
          }
          return { sw: root.scrollWidth, cw: root.clientWidth, clipped }
        })
        if (measured.cw < width - 20 || measured.cw > width) {
          failures.push(`${path} @${width}: clientWidth ${measured.cw} not within ${width}px`)
        }
        if (measured.sw > measured.cw) {
          failures.push(`${path} @${width}: document scrollWidth ${measured.sw} > ${measured.cw}`)
        }
        for (const c of measured.clipped) failures.push(`${path} @${width}: clipped ${c}`)
      }
      expect(failures, `every page in group ${index + 1} fits at ${width}px`).toEqual([])
    })
  }
}

// ci-e2e posts carry no tables or code, prod posts do (they reached 602px before
// 25.1), so wide content is injected with the shipped post-pass markup helpers.
//
// The injection goes into the server HTML, not the live DOM: the post document is
// intercepted, and the probe is written into the first dangerouslySetInnerHTML part div
// inside .blog-content before the browser parses it. React does not compare or patch
// dangerouslySetInnerHTML content when it hydrates, so the probe survives hydration, and
// a later render with the same __html string leaves the DOM alone. Inserting into the
// hydrated page instead raced hydration: an extra node under a React-owned element
// before hydration finishes is a mismatch, and React discards it.
const POST_PATH = /^\/blog\/(?!category\/)[^/]+$/
const BLOG_CONTENT_OPEN = /<div class="blog-content(?:\s[^"]*)?"[^>]*>/
const PART_OPEN = '<div>'
const LONG_URL = `https://example.com/${'segment'.repeat(40)}`
const LONG_CODE = `veryLongIdentifier${'Without_Any_Break'.repeat(12)}`

function overflowProbe(): string {
  const cells = (tag: 'th' | 'td', word: string) =>
    Array.from({ length: 60 }, (_, i) => `<${tag}>${word} ${i + 1}</${tag}>`).join('')
  const table = `<table><thead><tr>${cells('th', 'Column')}</tr></thead><tbody><tr>${cells('td', 'Value')}</tr></tbody></table>`
  return (
    '<div data-overflow-probe>' +
    wrapTables(table + table) +
    focusablePre(`<pre>${'x'.repeat(300)}</pre>`) +
    `<p data-probe="url">See ${LONG_URL} for details.</p>` +
    `<p data-probe="code">Call <code>${LONG_CODE}</code> once.</p>` +
    '</div>'
  )
}

/** The server HTML with the probe as the first content of the first part div in .blog-content. */
function injectProbe(html: string, probe: string): string {
  const open = BLOG_CONTENT_OPEN.exec(html)
  if (!open) throw new Error('post HTML has no .blog-content element')
  const part = html.indexOf(PART_OPEN, open.index + open[0].length)
  if (part === -1) throw new Error('post HTML has no part div inside .blog-content')
  const at = part + PART_OPEN.length
  return html.slice(0, at) + probe + html.slice(at)
}

test('wide tables, code and long tokens stay inside a post @320px', async ({ page, request }) => {
  test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
  const post = (await sitemapPaths(request)).find((p) => POST_PATH.test(p))
  expect(post, 'sitemap lists a post').toBeTruthy()

  await getOnly(page)
  const probe = overflowProbe()
  const injections: string[] = []
  let injectError: string | undefined
  // Registered after getOnly, so it sees the post document first; everything else falls
  // back to getOnly, which still aborts every non-GET. A failed injection serves the
  // original document and is reported after the navigation, so it cannot hang it.
  await page.route(
    (url) => url.pathname === post,
    async (route) => {
      const req = route.request()
      if (req.method() !== 'GET' || req.resourceType() !== 'document') {
        await route.fallback()
        return
      }
      const response = await route.fetch()
      const original = await response.text()
      let body = original
      try {
        body = injectProbe(original, probe)
      } catch (error) {
        injectError = String(error)
      }
      injections.push(body)
      const headers = { ...response.headers() }
      delete headers['content-encoding']
      delete headers['content-length']
      await route.fulfill({ status: response.status(), headers, body })
    },
  )

  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto(post as string)
  expect(injectError, 'the probe was injected').toBeUndefined()
  expect(injections, 'the post document was intercepted once').toHaveLength(1)
  expect(injections[0], 'the probe is in the HTML before fulfil').toContain(probe)
  await page.waitForLoadState('networkidle')
  // Hydrated: React has attached its fiber to the article container.
  await page.waitForFunction(() => {
    const el = document.querySelector('.blog-content')
    return el !== null && Object.keys(el).some((k) => k.startsWith('__reactFiber'))
  })
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('.blog-content [data-overflow-probe]')).toHaveCount(1)

  const doc = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }))
  expect(doc.sw, 'document does not scroll sideways').toBeLessThanOrEqual(doc.cw)

  const column = await page.locator('.blog-content').evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { left: r.left, right: r.right }
  })
  /** The element's box stays inside the article column (1px rounding slack). */
  const withinColumn = async (selector: string, index = 0) => {
    const box = await page
      .locator(selector)
      .nth(index)
      .evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { left: r.left, right: r.right }
      })
    expect(box.left, `${selector} starts inside the column`).toBeGreaterThanOrEqual(column.left - 1)
    expect(box.right, `${selector} ends inside the column`).toBeLessThanOrEqual(column.right + 1)
  }

  const scrollers = page.locator('[data-overflow-probe] .table-scroll')
  await expect(scrollers).toHaveCount(2)
  for (let i = 0; i < 2; i += 1) {
    const box = scrollers.nth(i)
    expect(await box.evaluate((el) => el.scrollWidth > el.clientWidth), `table ${i + 1} scrolls`).toBe(
      true,
    )
    await withinColumn('[data-overflow-probe] .table-scroll', i)
    await expect(box).toHaveAttribute('tabindex', '0')
    await expect(box).toHaveAttribute('role', 'region')
    await expect(box).toHaveAttribute('aria-label', tableScrollLabel(i + 1))
  }

  const pre = page.locator('[data-overflow-probe] pre')
  await expect(pre).toHaveCount(1)
  expect(await pre.evaluate((el) => el.scrollWidth > el.clientWidth), 'pre scrolls').toBe(true)
  expect(await pre.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto')
  await withinColumn('[data-overflow-probe] pre')
  await expect(pre).toHaveAttribute('tabindex', '0')

  for (const kind of ['url', 'code']) {
    const selector = `[data-overflow-probe] [data-probe="${kind}"]`
    const wraps = await page
      .locator(selector)
      .evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }))
    expect(wraps.sw, `the long ${kind} token wraps inside its paragraph`).toBeLessThanOrEqual(wraps.cw)
    await withinColumn(selector)
  }
  await withinColumn('[data-overflow-probe] [data-probe="code"] code')

  const results = await new AxeBuilder({ page })
    .include('[data-overflow-probe]')
    .withTags(TAGS)
    .analyze()
  expect(results.violations).toEqual([])
})
