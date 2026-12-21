import { expect, test } from '@playwright/test'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { openWithoutJs } from './_helpers/hydration'
import { MISSING_ROUTE } from './_helpers/sitemap'

/**
 * Segment 404s (vercel/next.js #62228), measured on Next.js 16.5.3.
 *
 * A `notFound()` thrown by a page still answers with Next's empty
 * `<html id="__next_error__">` shell: no `lang`, no stylesheet and no body content until
 * JavaScript renders the themed not-found.tsx. Two things do hold in the server HTML, and
 * this spec pins exactly those so they cannot regress: the HTTP 404 status, and the themed
 * `<title>` from the segment's not-found.tsx metadata (with JavaScript off it is the
 * document title). The lang, stylesheet, `data-rhythm` and h1 markers are deliberately not
 * asserted for the segment paths: they are the open part of the upstream bug.
 *
 * Both root 404 paths (an unmatched URL, rendered by src/app/not-found.tsx) are the
 * positive control: they server-render in full, so the same title reader plus every marker
 * the segment paths lack must pass there.
 *
 * The blog paths need a database: without one the post and category lookups fail and the
 * route answers 500, not 404.
 */

const BRAND_SUFFIX = ' | Richard Hudson'

const SEGMENT_404S = [
  { path: '/projects/no-such-project', title: '404 — Project not found', needsDatabase: false },
  { path: '/blog/no-such-post', title: '404 — Post not found', needsDatabase: true },
  {
    path: '/blog/category/no-such-category',
    title: '404 — Category not found',
    needsDatabase: true,
  },
] as const

const ROOT_404_PATHS = ['/no-such-page', MISSING_ROUTE] as const
const ROOT_404_TITLE = '404 — Page Not Found'
const ROOT_404_HEADING = 'Page not found'

/** Text of every `<title>` element in a server HTML document. */
function titlesOf(html: string): string[] {
  return [...html.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1] ?? '')
}

test.describe('Segment 404: status and themed title in the server HTML', () => {
  for (const { path, title, needsDatabase } of SEGMENT_404S) {
    test(`${path} answers 404 with its themed title`, async ({ page, browser }) => {
      test.skip(needsDatabase && !(await databaseAvailable(page.request)), NEEDS_DATABASE)

      const response = await page.request.get(path)
      expect(response.status(), `${path} status`).toBe(404)
      expect(titlesOf(await response.text()), `${path} <title> elements`).toEqual([
        `${title}${BRAND_SUFFIX}`,
      ])

      const jsOff = await openWithoutJs(browser, path)
      try {
        await expect(jsOff.page, `${path} title with JavaScript off`).toHaveTitle(
          `${title}${BRAND_SUFFIX}`,
        )
      } finally {
        await jsOff.close()
      }
    })
  }
})

test.describe('Root 404 (positive control): fully server-rendered', () => {
  for (const path of ROOT_404_PATHS) {
    test(`${path} serves the themed document`, async ({ page, browser }) => {
      const response = await page.request.get(path)
      expect(response.status(), `${path} status`).toBe(404)
      const html = await response.text()
      expect(titlesOf(html), `${path} <title> elements`).toEqual([
        `${ROOT_404_TITLE}${BRAND_SUFFIX}`,
      ])
      expect(html, `${path} html lang`).toContain('<html lang="en"')
      expect(html, `${path} stylesheet`).toContain('rel="stylesheet"')
      expect(html, `${path} themed main`).toContain('data-rhythm="top"')
      expect(html, `${path} error shell`).not.toContain('__next_error__')

      const jsOff = await openWithoutJs(browser, path)
      try {
        await expect(jsOff.page).toHaveTitle(`${ROOT_404_TITLE}${BRAND_SUFFIX}`)
        await expect(jsOff.page.getByRole('heading', { level: 1 })).toHaveText(ROOT_404_HEADING)
        await expect(jsOff.page.getByRole('heading', { level: 1 })).toBeVisible()
      } finally {
        await jsOff.close()
      }
    })
  }
})
