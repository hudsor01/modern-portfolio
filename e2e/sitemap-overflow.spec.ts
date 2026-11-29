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

async function sitemapPaths(request: APIRequestContext): Promise<string[]> {
  const response = await request.get('/sitemap.xml')
  expect(response.ok(), '/sitemap.xml responds 2xx').toBe(true)
  const xml = await response.text()
  const paths = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(
    (m) => new URL(m[1] as string).pathname,
  )
  expect(paths.length, 'sitemap lists at least 20 URLs').toBeGreaterThanOrEqual(20)
  return paths
}

async function allPaths(request: APIRequestContext): Promise<string[]> {
  const all = [...(await sitemapPaths(request)), ...EXTRA, ...TAB_PATHS]
  return [...new Set(all)]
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
  const union = groups.flat()
  expect(union.length).toBe(paths.length)
  expect([...union].sort()).toEqual([...paths].sort())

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
// Content set through dangerouslySetInnerHTML is not re-diffed by React, so the
// injection is stable.
test('wide tables and code scroll inside their own box on a post @320px', async ({
  page,
  request,
}) => {
  test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
  const post = (await sitemapPaths(request)).find((p) => /^\/blog\/(?!category\/)[^/]+$/.test(p))
  expect(post, 'sitemap lists a post').toBeTruthy()

  await getOnly(page)
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto(post as string)
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)

  const cells = (tag: 'th' | 'td', word: string) =>
    Array.from({ length: 60 }, (_, i) => `<${tag}>${word} ${i + 1}</${tag}>`).join('')
  const table = `<table><thead><tr>${cells('th', 'Column')}</tr></thead><tbody><tr>${cells('td', 'Value')}</tr></tbody></table>`
  const probe =
    '<div data-overflow-probe>' +
    wrapTables(table + table) +
    focusablePre(`<pre>${'x'.repeat(300)}</pre>`) +
    '</div>'

  const content = page.locator('.blog-content')
  await expect(content).toHaveCount(1)
  await content.evaluate((el, html) => el.insertAdjacentHTML('beforeend', html), probe)
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )

  const doc = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }))
  expect(doc.sw, 'document does not scroll sideways').toBeLessThanOrEqual(doc.cw)

  const scrollers = page.locator('[data-overflow-probe] .table-scroll')
  await expect(scrollers).toHaveCount(2)
  for (let i = 0; i < 2; i += 1) {
    const box = scrollers.nth(i)
    expect(await box.evaluate((el) => el.scrollWidth > el.clientWidth), `table ${i + 1} scrolls`).toBe(
      true,
    )
    await expect(box).toHaveAttribute('tabindex', '0')
    await expect(box).toHaveAttribute('role', 'region')
    await expect(box).toHaveAttribute('aria-label', tableScrollLabel(i + 1))
  }

  const pre = page.locator('[data-overflow-probe] pre')
  await expect(pre).toHaveCount(1)
  expect(await pre.evaluate((el) => el.scrollWidth > el.clientWidth), 'pre scrolls').toBe(true)
  expect(await pre.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto')
  await expect(pre).toHaveAttribute('tabindex', '0')

  const results = await new AxeBuilder({ page })
    .include('[data-overflow-probe]')
    .withTags(TAGS)
    .analyze()
  expect(results.violations).toEqual([])
})
