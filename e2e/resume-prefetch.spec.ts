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
      if (/preload/i.test(m.text())) preloadMessages.push(m.text())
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

    const late = await page
      .waitForEvent('console', { predicate: (m) => /preload/i.test(m.text()), timeout: 6000 })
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
