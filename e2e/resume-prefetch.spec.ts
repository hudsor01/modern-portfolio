import { expect, type Page, test } from '@playwright/test'
import { PRINT_FONT_FACES } from '../src/lib/print-fonts'
import { getOnly } from './_helpers/settle'

/**
 * PERF-02 (AUD2-09), D-05/D-06. A `<Link href="/resume">` that enters the viewport in a
 * production build prefetches `/resume?_rsc=...`; React then inserts a
 * `<link rel="preload" as="style">` for the résumé print-fonts CSS chunk into the current
 * document, and Chromium and WebKit warn "preloaded using link preload but not used"
 * seconds later (the audit warning was Safari's).
 *
 * Before-state: chromium and webkit both fetched `/resume?_rsc=` and inserted the print CSS
 * preload on /, /about and /blog (recorded in the Plan 03 RED run). Prefetch only runs in
 * production builds, which is what e2e serves.
 */

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'chromium' && testInfo.project.name !== 'webkit',
    'Next prefetch on a production build, checked in Chromium and WebKit',
  )
  await page.setViewportSize({ width: 1280, height: 900 })
  await getOnly(page)
})

const LINK_TAG = /<link\b[^>]*>/gi

function stylesheetHrefs(html: string): string[] {
  const out: string[] = []
  for (const tag of html.match(LINK_TAG) ?? []) {
    if (!/\brel=["']stylesheet["']/i.test(tag)) continue
    const href = /\bhref=["']([^"']+)["']/i.exec(tag)?.[1]
    if (href) out.push(href.replaceAll('&amp;', '&'))
  }
  return out
}

/** Stylesheets on /resume, absent on /, whose text declares the print faces. */
async function printCssHrefs(page: Page): Promise<string[]> {
  const resume = stylesheetHrefs(await (await page.request.get('/resume')).text())
  const home = new Set(stylesheetHrefs(await (await page.request.get('/')).text()))
  const found: string[] = []
  for (const href of resume.filter((h) => !home.has(h))) {
    const res = await page.request.get(href)
    if ((await res.text()).includes('Spline Sans Print')) found.push(href)
  }
  expect(found.length, 'the print-font CSS chunk is found').toBeGreaterThan(0)
  return found
}

const pathOf = (href: string) => new URL(href, 'http://localhost').pathname

const PRINT_FACE_FILES = /SplineSans-|PlayfairDisplay-|print-fonts/

/**
 * The defect's console signature: a "preloaded ... but not used" warning that names the print
 * CSS chunk or a print font file. Unrelated preload warnings (next/font, cover images) do
 * not count.
 */
function isPrintPreloadWarning(text: string, printHrefs: string[]): boolean {
  return (
    /preload/i.test(text) && (printHrefs.some((h) => text.includes(h)) || PRINT_FACE_FILES.test(text))
  )
}

for (const path of ['/', '/about', '/blog']) {
  test(`no résumé prefetch or print-CSS preload on ${path}`, async ({ page }) => {
    const printHrefs = (await printCssHrefs(page)).map(pathOf)
    const resumeRequests: string[] = []
    const preloadMessages: string[] = []
    page.on('request', (r) => {
      const u = new URL(r.url())
      if (u.pathname === '/resume' && u.search.includes('_rsc=')) resumeRequests.push(r.url())
    })
    page.on('console', (m) => {
      if (isPrintPreloadWarning(m.text(), printHrefs)) preloadMessages.push(m.text())
    })
    const sibling = page.waitForResponse((r) => {
      const u = new URL(r.url())
      return u.pathname === '/contact' && u.search.includes('_rsc=')
    })

    await page.goto(path)
    await page.waitForLoadState('load')
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await sibling // the prefetcher ran

    expect(resumeRequests, 'no /resume?_rsc= prefetch').toEqual([])
    const preloads = await page.evaluate(() =>
      [...document.querySelectorAll('link[rel="preload"]')].map(
        (l) => new URL((l as HTMLLinkElement).href, location.href).pathname,
      ),
    )
    expect(
      preloads.filter((p) => printHrefs.includes(p) || /SplineSans-|PlayfairDisplay-/.test(p)),
      'no print CSS or print face preload',
    ).toEqual([])

    // Chromium reports an unused preload a few seconds after load. Absence has no event, so
    // this is a bounded race that ends the moment a matching warning arrives; the DOM
    // assertion above already carries the real check.
    const late = await page
      .waitForEvent('console', {
        predicate: (m) => isPrintPreloadWarning(m.text(), printHrefs),
        timeout: 4000,
      })
      .catch(() => null)
    expect(late, 'no preload console warning').toBeNull()
    expect(preloadMessages).toEqual([])
  })
}

test('/resume keeps the print stylesheet and warms the five print faces (positive control)', async ({
  page,
}) => {
  const printHrefs = (await printCssHrefs(page)).map(pathOf)
  await page.goto('/resume')
  const linked = await page.evaluate(
    () =>
      [...document.querySelectorAll('link[rel="stylesheet"]')].map(
        (l) => new URL((l as HTMLLinkElement).href, location.href).pathname,
      ),
  )
  expect(linked.some((p) => printHrefs.includes(p))).toBe(true)

  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            [...document.fonts].filter((f) => f.family.includes('Print') && f.status === 'loaded')
              .length,
        ),
      { timeout: 10_000 },
    )
    .toBe(PRINT_FONT_FACES.length)
})

test('the console predicate catches a print-CSS preload warning and ignores unrelated ones (negative control)', async ({
  page,
}) => {
  const printHrefs = (await printCssHrefs(page)).map(pathOf)
  await page.goto('/about')
  const hit = page.waitForEvent('console', {
    predicate: (m) => isPrintPreloadWarning(m.text(), printHrefs),
    timeout: 5000,
  })
  await page.evaluate((href) => {
    console.warn('/_next/static/media/other.woff2 was preloaded using link preload but not used')
    console.warn(`The resource ${href} was preloaded using link preload but not used`)
  }, printHrefs[0])
  expect((await hit).text()).toContain(printHrefs[0])
  expect(isPrintPreloadWarning('/blog cover.jpg was preloaded but not used', printHrefs)).toBe(
    false,
  )
})
