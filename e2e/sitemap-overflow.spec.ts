import AxeBuilder from '@axe-core/playwright'
import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { CHART_PAGES } from './_helpers/chart-pages'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly, settleLayout } from './_helpers/settle'
import { focusablePre, tableScrollLabel, wrapTables } from '../src/lib/table-scroll'

/**
 * SCALE-01 narrow-phone guard (25.1): every sitemap URL plus the extra routes
 * and every project tab, at 320/360/375/390, never scrolls sideways, never clips a
 * heading, and never makes an H1/H2 word break mid-word. Each URL loads once, at
 * 320px, and is then resized to each wider width (charts re-render from a
 * ResizeObserver, so every resized measurement waits for the layout to hold still).
 * The sweep is split into route-group tests so CI's count-based shards balance; a
 * coverage test proves no URL is dropped. GET-only: getOnly aborts every non-GET,
 * so nothing is ever submitted.
 *
 * Scrollbars: Chromium and WebKit draw a worst-case 17px classic scrollbar (Windows'
 * width; CI's Linux Chromium draws a 10px one, macOS none), so the layout is checked
 * on the narrowest content width a real desktop gives, wherever the suite runs.
 * Chromium also needs Playwright's --hide-scrollbars dropped, or the scrollbar takes
 * no space. Firefox keeps its native scrollbars. mobile-chrome is skipped: it is the
 * Chromium engine again, and its 375px viewport is one of the swept widths.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']
/** The first width is the one each URL loads at; the rest are reached by resizing. */
const WIDTHS = [320, 360, 375, 390] as const
const GROUPS = 10
const MAX_PER_GROUP = 12
const MISSING = '/this-page-does-not-exist'
const EXTRA = ['/resume/view', '/contact/sent', MISSING]
const TAB_PATHS = CHART_PAGES.flatMap((p) => p.urls.map((u) => u.url)).filter((u) =>
  u.includes('?tab='),
)
if (TAB_PATHS.length === 0) {
  throw new Error('sitemap-overflow: no project ?tab= URLs discovered from source')
}

/** Classic scrollbar width the Chromium and WebKit runs emulate. */
const SCROLLBAR = 17
/**
 * The page sets `scrollbar-width: thin` and `scrollbar-color`, and either one turns
 * ::-webkit-scrollbar off for that element, so both are reset everywhere first.
 */
const SCROLLBAR_CSS = `
*, *::before, *::after { scrollbar-width: auto !important; scrollbar-color: auto !important; }
::-webkit-scrollbar { width: ${SCROLLBAR}px; height: ${SCROLLBAR}px; background: #e5e5e5; }
::-webkit-scrollbar-track { background: #e5e5e5; }
::-webkit-scrollbar-thumb { background: #8a8a8a; }
`

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name === 'mobile-chrome',
    'Chromium engine again; its 375px viewport is one of the swept widths',
  )
})

/**
 * Chromium and WebKit: a constructed stylesheet, adopted before any page script runs,
 * so it adds no node for React to hydrate against. Returns the gutter the layout must
 * then show, or null where scrollbars stay native (Firefox).
 */
async function emulateClassicScrollbar(page: Page, browserName: string): Promise<number | null> {
  if (browserName === 'firefox') return null
  await page.addInitScript((css) => {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  }, SCROLLBAR_CSS)
  return SCROLLBAR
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

interface Measured {
  sw: number
  cw: number
  /** h1/h2/h3 whose content is wider than their box. */
  clipped: string[]
  /** h1/h2 words that broke across lines or are wider than the heading's content box. */
  brokenWords: string[]
}

/**
 * The document's width, clipped headings, and H1/H2 words that do not fit. A word is
 * measured with a Range over its characters: client rects on more than one line mean
 * the line broke inside it (overflow-wrap: break-word turns what would be an overflow
 * into such a break, so the clip check alone no longer sees it), and a rect wider than
 * the heading's content box would overflow it. Words split after a hyphen, dash or slash,
 * where a line may break between words anyway.
 */
function measure(page: Page): Promise<Measured> {
  return page.evaluate(() => {
    const root = document.documentElement
    const visible = (el: HTMLElement) => {
      const rect = el.getBoundingClientRect()
      if (rect.width <= 1 || rect.height <= 1) return false
      if (el.closest('.sr-only')) return false
      return getComputedStyle(el).textOverflow !== 'ellipsis'
    }
    const label = (el: HTMLElement) =>
      `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 40)}"`
    const clipped: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>('h1, h2, h3')) {
      if (!visible(el)) continue
      if (el.scrollWidth > el.clientWidth) {
        clipped.push(`${label(el)} ${el.scrollWidth}/${el.clientWidth}`)
      }
    }
    const brokenWords: string[] = []
    const range = document.createRange()
    for (const el of document.querySelectorAll<HTMLElement>('h1, h2')) {
      if (!visible(el)) continue
      const cs = getComputedStyle(el)
      const content =
        el.clientWidth - Number.parseFloat(cs.paddingLeft) - Number.parseFloat(cs.paddingRight)
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent ?? ''
        for (const m of text.matchAll(/[^\s\-\u2010-\u2014/]+[\-\u2010-\u2014/]*/g)) {
          range.setStart(node, m.index)
          range.setEnd(node, m.index + m[0].length)
          const rects = [...range.getClientRects()]
            .filter((r) => r.width > 0 && r.height > 0)
            .sort((a, b) => a.top - b.top)
          if (rects.length === 0) continue
          // Rects whose vertical centre lies within the previous line's box are one line:
          // Chromium's line-clamp gives a word on the clamped line a second, same-line
          // rect for the ellipsis, and adjacent lines' boxes may overlap by a pixel or two.
          let lines = 0
          let lineBottom = Number.NEGATIVE_INFINITY
          for (const r of rects) {
            if ((r.top + r.bottom) / 2 > lineBottom) {
              lines += 1
              lineBottom = r.bottom
            } else {
              lineBottom = Math.max(lineBottom, r.bottom)
            }
          }
          const widest = Math.max(...rects.map((r) => r.width))
          if (lines > 1) {
            brokenWords.push(`${label(el)}: "${m[0]}" breaks across ${lines} lines`)
          } else if (widest > content + 0.5) {
            brokenWords.push(
              `${label(el)}: "${m[0]}" is ${widest.toFixed(1)}px in a ${content.toFixed(1)}px box`,
            )
          }
        }
      }
    }
    return { sw: root.scrollWidth, cw: root.clientWidth, clipped, brokenWords }
  })
}

for (let index = 0; index < GROUPS; index += 1) {
  test(`no sideways scroll, clipped heading or broken heading word @${WIDTHS.join('/')}px, group ${index + 1}/${GROUPS}`, async ({
    page,
    request,
    browserName,
  }) => {
    test.setTimeout(180_000)
    await getOnly(page)
    const gutter = await emulateClassicScrollbar(page, browserName)
    const paths = group(await allPaths(request), index)
    expect(paths.length).toBeGreaterThan(0)

    const failures: string[] = []
    for (const path of paths) {
      await page.setViewportSize({ width: WIDTHS[0], height: 800 })
      const response = await page.goto(path)
      const want = path === MISSING ? 404 : 200
      if (response?.status() !== want) {
        failures.push(`${path}: status ${response?.status()} (want ${want})`)
      }
      await page.waitForLoadState('networkidle')
      await page.evaluate(() => document.fonts.ready)
      for (const width of WIDTHS) {
        if (width !== WIDTHS[0]) {
          await page.setViewportSize({ width, height: 800 })
          if (!(await settleLayout(page))) {
            failures.push(`${path} @${width}: layout still changing 5s after the resize`)
          }
        }
        const measured = await measure(page)
        // The emulated scrollbar must take exactly its width, or the check is on the
        // wrong layout; native scrollbars (Firefox) take 0-20px.
        const fits =
          gutter === null
            ? measured.cw >= width - 20 && measured.cw <= width
            : measured.cw === width - gutter
        if (!fits) {
          const want = gutter === null ? `within ${width}px` : `${width - gutter}px`
          failures.push(`${path} @${width}: clientWidth ${measured.cw}, want ${want}`)
        }
        if (measured.sw > measured.cw) {
          failures.push(`${path} @${width}: document scrollWidth ${measured.sw} > ${measured.cw}`)
        }
        for (const c of measured.clipped) failures.push(`${path} @${width}: clipped ${c}`)
        for (const w of measured.brokenWords) failures.push(`${path} @${width}: ${w}`)
      }
    }
    expect(failures, `every page in group ${index + 1} fits at ${WIDTHS.join(', ')}px`).toEqual([])
  })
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

test('wide tables, code and long tokens stay inside a post @320px', async ({
  page,
  request,
  browserName,
}) => {
  test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
  const post = (await sitemapPaths(request)).find((p) => POST_PATH.test(p))
  expect(post, 'sitemap lists a post').toBeTruthy()

  await getOnly(page)
  const gutter = await emulateClassicScrollbar(page, browserName)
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
  if (gutter !== null) expect(doc.cw, 'the emulated scrollbar takes its width').toBe(320 - gutter)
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
