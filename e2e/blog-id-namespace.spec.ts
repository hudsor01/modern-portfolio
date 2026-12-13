import { expect, type Page, test } from '@playwright/test'
import { BLOG_ID_PREFIX } from '../src/lib/blog-sanitize'
import { clickPostFromIndex, expectClientSideNavigation, listedPostHrefs } from './_helpers/blog-soft-nav'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly } from './_helpers/settle'
import { sitemapPostPaths } from './_helpers/sitemap'

/**
 * The id namespace of the blog sanitizer (src/lib/blog-sanitize.ts), against the
 * real posts of the database under test. Every id the sanitizer keeps is
 * `user-content-<id>`, so it relies on the page shell never using that prefix:
 * then no sanitized content id can equal a page id. Checked on every post's
 * served page (JS off; sanitized on the server, src/lib/blog-sanitize.server.ts)
 * and on client renders (DOMPurify, after a soft navigation): every body id
 * carries the prefix and none equals a shell id. Read-only: posts are only fetched, getOnly aborts any non-GET, and
 * ViewBeacon never counts an automated browser. Chromium only.
 */

const MIN_POSTS = 15

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Ids inside `.blog-content` and everywhere else on the page. */
function pageIds(page: Page): Promise<{ shell: string[]; body: string[] }> {
  return page.evaluate(() => {
    const body = document.querySelector('.blog-content')
    const all = Array.from(document.querySelectorAll('[id]'))
    return {
      shell: all.filter((el) => !body?.contains(el)).map((el) => el.id),
      body: all.filter((el) => body?.contains(el)).map((el) => el.id),
    }
  })
}

/** Every body H2 carries a prefixed id and no id repeats inside the body. */
async function expectHeadingIds(page: Page, where: string): Promise<void> {
  const { headings, ids } = await page.evaluate(() => ({
    headings: Array.from(document.querySelectorAll('.blog-content h2')).map((h) => h.id),
    ids: Array.from(document.querySelectorAll('.blog-content [id]')).map((el) => el.id),
  }))
  expect(headings.filter((id) => !id.startsWith(BLOG_ID_PREFIX)), `${where}: H2 ids`).toEqual([])
  expect(new Set(ids).size, `${where}: body ids are unique`).toBe(ids.length)
}

test.describe('blog content ids and the page shell', () => {
  test.beforeEach(async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'checked once, on chromium')
    test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
  })

  test('as served, no shell id uses the user-content- prefix and every body id does', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000)
    const paths = await sitemapPostPaths(request)
    expect(paths.length, 'sitemap lists enough posts to be meaningful').toBeGreaterThanOrEqual(
      MIN_POSTS,
    )
    const context = await browser.newContext({ javaScriptEnabled: false })
    const page = await context.newPage()
    await getOnly(page)
    for (const path of paths) {
      const response = await page.goto(path)
      expect(response?.status(), path).toBe(200)
      const ids = await pageIds(page)
      expect(ids.shell.length, `${path} has shell ids`).toBeGreaterThan(0)
      expect(
        ids.shell.filter((id) => id.startsWith(BLOG_ID_PREFIX)),
        `${path}: shell ids must not use ${BLOG_ID_PREFIX}`,
      ).toEqual([])
      expect(ids.body.filter((id) => !id.startsWith(BLOG_ID_PREFIX)), path).toEqual([])
      await expectHeadingIds(page, path)
      expect(ids.body.filter((id) => ids.shell.includes(id)), path).toEqual([])
    }
    await context.close()
  })

  test('after a soft navigation every body id is prefixed and none equals a shell id', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await getOnly(page)
    const hrefs = await listedPostHrefs(page, 5)

    for (const href of hrefs) {
      await clickPostFromIndex(page, href)
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(href)}$`))
      await expect(page.locator('.blog-content')).toBeVisible()
      await expectClientSideNavigation(page, href)
      const ids = await pageIds(page)
      expect(ids.shell.filter((id) => id.startsWith(BLOG_ID_PREFIX)), href).toEqual([])
      expect(ids.body.filter((id) => !id.startsWith(BLOG_ID_PREFIX)), href).toEqual([])
      await expectHeadingIds(page, href)
      expect(ids.body.filter((id) => ids.shell.includes(id)), href).toEqual([])
    }
  })
})
