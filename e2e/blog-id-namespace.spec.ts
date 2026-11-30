import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import { BLOG_ID_PREFIX } from '../src/lib/blog-sanitize'
import { postCards } from './_helpers/blog'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly } from './_helpers/settle'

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

const POST_PATH = /^\/blog\/(?!category\/)[^/]+$/
const MIN_POSTS = 15

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function postPaths(request: APIRequestContext): Promise<string[]> {
  const response = await request.get('/sitemap.xml')
  expect(response.ok(), '/sitemap.xml responds').toBe(true)
  const xml = await response.text()
  const paths = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(
    (m) => new URL(m[1] as string).pathname,
  )
  return [...new Set(paths.filter((p) => POST_PATH.test(p)))]
}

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
    const paths = await postPaths(request)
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
      expect(ids.body.filter((id) => ids.shell.includes(id)), path).toEqual([])
    }
    await context.close()
  })

  test('after a soft navigation every body id is prefixed and none equals a shell id', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await getOnly(page)
    await page.goto('/blog')
    await page.waitForLoadState('networkidle')
    const hrefs = await postCards(page).evaluateAll((links) =>
      links.map((a) => a.getAttribute('href') ?? ''),
    )
    expect(hrefs.length, 'listing shows posts').toBeGreaterThanOrEqual(5)

    for (const href of hrefs) {
      await page.goto('/blog')
      await page.waitForLoadState('networkidle')
      // Survives only a client-side navigation; a document load would reset it.
      await page.evaluate(() => {
        ;(window as unknown as { __softNav?: boolean }).__softNav = true
      })
      await postCards(page).and(page.locator(`[href="${href}"]`)).first().click()
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(href)}$`))
      await expect(page.locator('.blog-content')).toBeVisible()
      expect(
        await page.evaluate(() => (window as unknown as { __softNav?: boolean }).__softNav),
        `${href} was a client-side navigation`,
      ).toBe(true)
      const ids = await pageIds(page)
      expect(ids.shell.filter((id) => id.startsWith(BLOG_ID_PREFIX)), href).toEqual([])
      expect(ids.body.filter((id) => !id.startsWith(BLOG_ID_PREFIX)), href).toEqual([])
      expect(ids.body.filter((id) => ids.shell.includes(id)), href).toEqual([])
    }
  })
})
