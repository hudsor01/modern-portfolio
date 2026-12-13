import { execFileSync } from 'node:child_process'
import { expect, type Locator, type Page, test } from '@playwright/test'
import type { TocIslandGlobals } from './_helpers/blog-toc-island'
import type { TocFixture } from './_helpers/blog-toc-fixture'
import { expectNoAxeViolations } from './_helpers/axe'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { routeDocument } from './_helpers/document-route'
import { guardRequests, openWatched } from './_helpers/hydration'
import { sitemapPostPaths } from './_helpers/sitemap'

/**
 * The post table of contents in real browsers.
 *
 * Section A needs no database: the post markup is rendered at test time by the
 * production renderer (e2e/_helpers/blog-toc-fixture.ts), served inside the running
 * server's own page shell and stylesheet, and the real TocCard hydrates on it
 * (e2e/_helpers/blog-toc-island.ts). Section B reads real posts and runs in CI.
 * Read-only: guardRequests aborts every non-GET.
 */

const FIXTURE_PATH = '/blog/toc-fixture'
const DESKTOP = ['chromium', 'firefox', 'webkit']
const HEADER_BOTTOM = 56
const DESKTOP_NAV = 'nav[aria-labelledby="post-toc-label"]'
const MOBILE_DETAILS = 'div.lg\\:hidden > details'
const EXEC = { cwd: process.cwd(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 } as const

interface Geometry {
  top: number
  height: number
  width: number
}

/** Each desktop row's box relative to its list, so the sticky aside moving does not count. */
function rowGeometry(page: Page): Promise<Geometry[]> {
  return page.evaluate((nav) => {
    const ol = document.querySelector(`${nav} ol`) as HTMLElement
    const base = ol.getBoundingClientRect().top
    return Array.from(ol.querySelectorAll('li')).map((li) => {
      const r = li.getBoundingClientRect()
      return { top: r.top - base, height: r.height, width: r.width }
    })
  }, DESKTOP_NAV)
}

function expectSameGeometry(after: Geometry[], before: Geometry[]): void {
  expect(after).toHaveLength(before.length)
  for (const [i, row] of after.entries()) {
    const was = before[i] as Geometry
    expect(Math.abs(row.top - was.top), `row ${i} top`).toBeLessThanOrEqual(0.5)
    expect(Math.abs(row.height - was.height), `row ${i} height`).toBeLessThanOrEqual(0.5)
    expect(Math.abs(row.width - was.width), `row ${i} width`).toBeLessThanOrEqual(0.5)
  }
}

/** Click the row link; its heading must settle between the fixed header and 90px. */
async function expectLandsBelowHeader(page: Page, link: Locator): Promise<void> {
  const id = ((await link.getAttribute('href')) as string).slice(1)
  await link.click()
  await expect
    .poll(
      () =>
        page.evaluate((target) => document.getElementById(target)?.getBoundingClientRect().top, id),
      { message: `#${id} lands below the header` },
    )
    .toBeGreaterThanOrEqual(HEADER_BOTTOM)
  const top = await page.evaluate(
    (target) => document.getElementById(target)?.getBoundingClientRect().top as number,
    id,
  )
  expect(top, `#${id} is not pushed far below the header`).toBeLessThanOrEqual(90)
}

/** Exactly one desktop row is current: `link`, with the tint and bar on its li. */
async function expectSingleCurrent(page: Page, link: Locator): Promise<void> {
  const href = await link.getAttribute('href')
  await expect
    .poll(() =>
      page.evaluate((nav) => {
        const current = Array.from(
          document.querySelectorAll(`${nav} a[aria-current="location"]`),
        )
        return current.map((a) => `${a.getAttribute('href')}|${a.parentElement?.className}`)
      }, DESKTOP_NAV),
    )
    .toEqual([expect.stringMatching(new RegExp(`^${href}\\|.*border-primary`))])
}

/** The focus outline of `link` (inflated by width + offset) lies inside `region`'s scrollport. */
async function expectOutlineInside(link: Locator, region: Locator): Promise<void> {
  const box = await link.evaluate((el, regionEl) => {
    const style = getComputedStyle(el)
    const grow = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
    const r = el.getBoundingClientRect()
    const g = (regionEl as HTMLElement).getBoundingClientRect()
    const h = regionEl as HTMLElement
    return {
      style: style.outlineStyle,
      grow,
      left: r.left - grow - (g.left + h.clientLeft),
      top: r.top - grow - (g.top + h.clientTop),
      right: g.left + h.clientLeft + h.clientWidth - (r.right + grow),
      bottom: g.top + h.clientTop + h.clientHeight - (r.bottom + grow),
    }
  }, await region.elementHandle())
  expect(box.style, 'the row shows an outline').not.toBe('none')
  expect(box.grow).toBeGreaterThan(0)
  expect(box.left).toBeGreaterThanOrEqual(0)
  expect(box.top).toBeGreaterThanOrEqual(0)
  expect(box.right).toBeGreaterThanOrEqual(0)
  expect(box.bottom).toBeGreaterThanOrEqual(0)
}

/** Keyboard modality, then focus: :focus-visible applies in every engine. */
async function focusByKeyboard(page: Page, link: Locator): Promise<void> {
  await page.keyboard.press('Shift')
  await link.focus()
}

function pageHeadings(page: Page): Promise<{ id: string; text: string }[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.blog-content h2')).map((h) => ({
      id: h.id,
      text: (h.textContent ?? '').replace(/\s+/g, ' ').trim(),
    })),
  )
}

function listRows(page: Page, selector: string): Promise<{ href: string; text: string }[]> {
  return page.evaluate(
    (sel) =>
      Array.from(document.querySelectorAll(`${sel} ol a`)).map((a) => ({
        href: a.getAttribute('href') ?? '',
        text: (a.textContent ?? '').replace(/\s+/g, ' ').trim(),
      })),
    selector,
  )
}

test.describe('table of contents fixture (no database)', () => {
  let fixture: TocFixture
  let bundle: string

  test.beforeAll(() => {
    fixture = JSON.parse(execFileSync('bun', ['e2e/_helpers/blog-toc-fixture.ts'], EXEC)) as TocFixture
    bundle = execFileSync(
      'bun',
      [
        'build',
        'e2e/_helpers/blog-toc-island.ts',
        '--target=browser',
        '--format=iife',
        '--define',
        'process.env.NODE_ENV="production"',
      ],
      EXEC,
    )
  })

  /** The server's own shell with the fixture post as <main>'s content and no Next script. */
  function buildFixtureDocument(shell: string): string {
    const html = shell.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    if (/<script\b/i.test(html)) throw new Error('a script survived the removal')
    const open = /<main\b[^>]*id="main-content"[^>]*>/.exec(html)
    if (!open) throw new Error('shell has no <main id="main-content">')
    const start = open.index + open[0].length
    const end = html.indexOf('</main>', start)
    if (end === -1) throw new Error('shell has no </main>')
    const close = html.lastIndexOf('</body>')
    if (close === -1) throw new Error('shell has no </body>')
    const entries = JSON.stringify(fixture.entries).replace(/</g, '\\u003c')
    const island = bundle.replace(/<\/script/gi, '<\\/script')
    return (
      html.slice(0, start) +
      fixture.main +
      html.slice(end, close) +
      `<script>window.__tocEntries=${entries}</script><script>${island}</script>` +
      html.slice(close)
    )
  }

  async function openFixture(page: Page, width: number, height: number) {
    await guardRequests(page)
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    const served = await routeDocument(page, FIXTURE_PATH, buildFixtureDocument, {
      source: '/about',
      status: 200,
    })
    await page.setViewportSize({ width, height })
    await page.goto(FIXTURE_PATH)
    expect(served.error(), 'the fixture document was built').toBeUndefined()
    expect(served.bodies).toHaveLength(1)
    await page.waitForFunction(
      () => (window as unknown as Window & TocIslandGlobals).__tocIslandReady === true,
    )
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY)
          .map((a) => a.finished),
      )
    })
    return {
      pageErrors,
      islandErrors: () =>
        page.evaluate(() => (window as unknown as Window & TocIslandGlobals).__tocIslandErrors),
    }
  }

  test('renders both lists from the production renderer; every link targets one existing id', async ({
    page,
  }, testInfo) => {
    const mobile = testInfo.project.name === 'mobile-chrome'
    const watch = await openFixture(page, mobile ? 393 : 1440, mobile ? 851 : 900)

    const headings = await pageHeadings(page)
    expect(headings).toHaveLength(12)
    const desktop = await listRows(page, DESKTOP_NAV)
    expect(desktop.map((r) => r.href)).toEqual(headings.map((h) => `#${h.id}`))
    expect(desktop.map((r) => r.text)).toEqual(headings.map((h) => h.text))
    const details = await listRows(page, MOBILE_DETAILS)
    expect(details).toEqual(desktop)

    for (const row of desktop) {
      const id = row.href.slice(1)
      const targets = await page.evaluate((target) => {
        const found = document.querySelectorAll(`[id="${target}"]`)
        return { count: found.length, tag: found[0]?.tagName, inBody: !!found[0]?.closest('.blog-content') }
      }, id)
      expect(targets, id).toEqual({ count: 1, tag: 'H2', inBody: true })
      expect(id.startsWith('user-content-')).toBe(true)
    }
    expect(new Set(desktop.map((r) => r.href)).size).toBe(12)
    expect(
      await page.locator('[aria-current="location"]').count(),
      'nothing is current at the top',
    ).toBe(0)

    if (mobile) {
      await expect(page.locator(DESKTOP_NAV)).toBeHidden()
      const disclosure = page.locator(MOBILE_DETAILS)
      expect(await disclosure.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false)
      const summary = disclosure.locator('summary')
      expect((await summary.boundingBox())?.height).toBeGreaterThanOrEqual(47.5)
      await summary.click()
      expect(await disclosure.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true)
      await expect(disclosure.locator('ol a').first()).toBeVisible()
    } else {
      await expect(page.locator(DESKTOP_NAV)).toBeVisible()
      await expect(page.locator(MOBILE_DETAILS)).toBeHidden()
    }
    expect(await watch.islandErrors()).toEqual([])
    expect(watch.pageErrors).toEqual([])
  })

  test('a TOC link lands its heading below the fixed header; marking is single and moves no row', async ({
    page,
  }, testInfo) => {
    test.skip(!DESKTOP.includes(testInfo.project.name), 'desktop card')
    const watch = await openFixture(page, 1440, 900)
    const rows = page.locator(`${DESKTOP_NAV} ol a`)
    const before = await rowGeometry(page)
    const third = rows.nth(2)
    await expectLandsBelowHeader(page, third)
    await expectSingleCurrent(page, third)
    expectSameGeometry(await rowGeometry(page), before)

    await page.evaluate(() => window.scrollTo(0, 0))
    await expect
      .poll(() => page.locator(`${DESKTOP_NAV} a[aria-current]`).count())
      .toBe(0)
    expect(await watch.islandErrors()).toEqual([])
  })

  test('mobile disclosure: link lands below the header', async ({ page }, testInfo) => {
    test.skip(!['mobile-chrome', 'chromium'].includes(testInfo.project.name), 'one chromium run')
    await openFixture(page, 390, 900)
    const disclosure = page.locator(MOBILE_DETAILS)
    await disclosure.locator('summary').click()
    await expectLandsBelowHeader(page, disclosure.locator('ol a').nth(1))
  })

  test('focus outline of the first and last row is never clipped', async ({ page }, testInfo) => {
    test.skip(!DESKTOP.includes(testInfo.project.name), 'desktop card')
    await openFixture(page, 1440, 900)
    const region = page.locator(`${DESKTOP_NAV} [role="region"]`)
    const overflow = await region.evaluate((el) => el.scrollHeight - el.clientHeight)
    expect(overflow, 'the list overflows its cap').toBeGreaterThan(0)
    const rows = page.locator(`${DESKTOP_NAV} ol a`)

    await region.evaluate((el) => {
      el.scrollTop = 0
    })
    await focusByKeyboard(page, rows.first())
    await expectOutlineInside(rows.first(), region)

    await region.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await focusByKeyboard(page, rows.last())
    await expectOutlineInside(rows.last(), region)
  })

  test('axe: no violations', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'checked once, on chromium')
    await openFixture(page, 1440, 900)
    await expectNoAxeViolations(page, [])
    await page.setViewportSize({ width: 390, height: 900 })
    await page.locator(MOBILE_DETAILS).locator('summary').click()
    await expectNoAxeViolations(page, [])
  })

  test('the long-word row stays inside its box', async ({ page }, testInfo) => {
    const longId = (fixture.entries[4] as { id: string }).id
    await openFixture(page, 320, 800)
    const disclosure = page.locator(MOBILE_DETAILS)
    await disclosure.locator('summary').click()
    const inside = (root: string) =>
      page.evaluate(
        ({ root, id }) => {
          const link = document.querySelector(`${root} a[href="#${id}"]`) as HTMLElement
          const row = link.parentElement?.getBoundingClientRect() as DOMRect
          const box = (document.querySelector(root) as HTMLElement).getBoundingClientRect()
          const doc = document.documentElement
          return {
            left: row.left - box.left,
            right: box.right - row.right,
            linkFits: link.scrollWidth <= link.clientWidth,
            pageFits: doc.scrollWidth <= doc.clientWidth,
          }
        },
        { root, id: longId },
      )
    const narrow = await inside(MOBILE_DETAILS)
    expect(narrow.left).toBeGreaterThanOrEqual(-1)
    expect(narrow.right).toBeGreaterThanOrEqual(-1)
    expect(narrow.linkFits).toBe(true)
    expect(narrow.pageFits).toBe(true)

    if (DESKTOP.includes(testInfo.project.name)) {
      await page.setViewportSize({ width: 1024, height: 768 })
      for (const root of [DESKTOP_NAV, 'article aside']) {
        const wide = await inside(root)
        expect(wide.left, root).toBeGreaterThanOrEqual(-1)
        expect(wide.right, root).toBeGreaterThanOrEqual(-1)
        expect(wide.linkFits, root).toBe(true)
        expect(wide.pageFits, root).toBe(true)
      }
    }
  })

  for (const [width, height] of [
    [1024, 768],
    [1440, 900],
  ] as const) {
    test(`the sticky aside fits the viewport at ${width}x${height}`, async ({ page }, testInfo) => {
      test.skip(!DESKTOP.includes(testInfo.project.name), 'desktop card')
      await openFixture(page, width, height)
      await expectLandsBelowHeader(page, page.locator(`${DESKTOP_NAV} ol a`).nth(2))
      const aside = await page.evaluate((nav) => {
        const el = document.querySelector('article aside') as HTMLElement
        const region = document.querySelector(`${nav} [role="region"]`) as HTMLElement
        return {
          cards: el.children.length,
          text: el.textContent ?? '',
          height: el.getBoundingClientRect().height,
          top: parseFloat(getComputedStyle(el).top),
          viewport: window.innerHeight,
          regionHeight: region.getBoundingClientRect().height,
          overflows: region.scrollHeight > region.clientHeight,
        }
      }, DESKTOP_NAV)
      console.log(`aside ${width}x${height}: ${aside.height}px, region ${aside.regionHeight}px`)
      expect(aside.cards).toBe(3)
      expect(aside.text).toContain('On this page')
      expect(aside.text).toContain('Post details')
      expect(aside.text).toContain('About Richard Hudson')
      expect(aside.overflows).toBe(true)
      expect(Math.abs(aside.regionHeight - 0.25 * aside.viewport)).toBeLessThanOrEqual(1)
      expect(aside.height).toBeLessThanOrEqual(aside.viewport - aside.top)
    })
  }
})

/** The first sitemap post whose JS-off HTML carries a table of contents. */
async function firstTocPost(request: Parameters<typeof databaseAvailable>[0]): Promise<string> {
  for (const path of await sitemapPostPaths(request)) {
    const html = await (await request.get(path)).text()
    if (html.includes('id="post-toc-label"')) return path
  }
  throw new Error('no sitemap post serves a table of contents')
}

test.describe('table of contents on real posts (database)', () => {
  test.beforeEach(async ({ request }) => {
    test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
  })

  test('every post: TOC present exactly at >= 4 headings, complete, JS off', async ({
    browser,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'checked once, on chromium')
    test.setTimeout(120_000)
    const paths = await sitemapPostPaths(request)
    const context = await browser.newContext({ javaScriptEnabled: false })
    const page = await context.newPage()
    await guardRequests(page)
    let withToc = 0
    for (const path of paths) {
      await page.goto(path)
      const prefixed = (await pageHeadings(page)).filter((h) => h.id.startsWith('user-content-'))
      const desktop = await listRows(page, DESKTOP_NAV)
      const mobile = await listRows(page, MOBILE_DETAILS)
      if (prefixed.length >= 4) {
        withToc++
        const want = prefixed.map((h) => ({ href: `#${h.id}`, text: h.text }))
        expect(desktop, path).toEqual(want)
        expect(mobile, path).toEqual(want)
      } else {
        expect(await page.locator('#post-toc-label').count(), path).toBe(0)
        expect(await page.locator(MOBILE_DETAILS).count(), path).toBe(0)
      }
      expect(await page.locator('[aria-current="location"]').count(), path).toBe(0)
    }
    await context.close()
    expect(withToc, 'at least one post has a table of contents').toBeGreaterThan(0)
  })

  test('the built island loads with no page error and no layout shift, and marking moves no row', async ({
    page,
    request,
    baseURL,
  }, testInfo) => {
    const mobile = testInfo.project.name === 'mobile-chrome'
    const post = await firstTocPost(request)
    const watch = await openWatched(page, baseURL, mobile ? 390 : 1440, post)
    expect(watch.errors).toEqual([])
    expect(await watch.cls()).toBeLessThan(0.1)
    if (mobile) {
      const disclosure = page.locator(MOBILE_DETAILS)
      await disclosure.locator('summary').click()
      await expectLandsBelowHeader(page, disclosure.locator('ol a').nth(1))
    } else {
      const before = await rowGeometry(page)
      const third = page.locator(`${DESKTOP_NAV} ol a`).nth(2)
      await expectLandsBelowHeader(page, third)
      await expectSingleCurrent(page, third)
      expectSameGeometry(await rowGeometry(page), before)
    }
  })
})
