import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import { JSDOM } from 'jsdom'
import { BLOG_ID_PREFIX, createBlogPurifier, sanitizeBlogHtml } from '../src/lib/blog-sanitize'
import { activeContent } from '../src/lib/__tests__/blog-sanitize-fixtures'
import { postCards } from './_helpers/blog'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly } from './_helpers/settle'

/**
 * Served post pages and the blog sanitizer (src/lib/blog-sanitize.ts), against
 * the real posts of the database under test. Read-only: posts are only fetched,
 * getOnly aborts any non-GET, and ViewBeacon never counts an automated browser.
 * Chromium only.
 *
 * What this spec can and cannot prove. The real posts carry no payloads, so the
 * first two tests audit content: they would still pass if the server pass were
 * removed. Putting a payload into a served page needs either a DB write or a
 * test-only route in the production build, and this suite allows neither (a
 * route intercept would bypass the server render it is meant to test). The
 * server render path is therefore guarded by
 * src/app/blog/[slug]/__tests__/page-sanitized-html.test.tsx (the real page
 * rendered to HTML with payload bodies, only the DB read mocked), and the
 * browser side by e2e/blog-sanitize-parity.spec.ts (jsdom against Chromium on
 * every payload, on Chromium, Firefox and WebKit). The hydration test does depend
 * on the sanitizer: it injects the sanitizer's own output for id payloads (and,
 * as a control, the raw payload) into a served page. The id-namespace test checks
 * the other half of the id design on every real post: the page shell itself uses
 * no `user-content-` id, so no prefixed content id can ever equal one of its ids.
 */

const POST_PATH = /^\/blog\/(?!category\/)[^/]+$/
const MIN_POSTS = 15

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const parse = (doc: string) => new JSDOM(doc).window.document

async function postPaths(request: APIRequestContext): Promise<string[]> {
  const response = await request.get('/sitemap.xml')
  expect(response.ok(), '/sitemap.xml responds').toBe(true)
  const xml = await response.text()
  const paths = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(
    (m) => new URL(m[1] as string).pathname,
  )
  return [...new Set(paths.filter((p) => POST_PATH.test(p)))]
}

interface BodyReport {
  /** innerHTML of each stored-HTML part div (BlogPostArticle draws each as a bare <div>). */
  parts: string[]
  /** Children of .blog-content that are neither a part div nor a CodeBlock. */
  unexpected: string[]
}

/** Reads `.blog-content` as parsed from the served HTML (run with JS disabled). */
function readBody(page: Page): Promise<BodyReport> {
  return page.evaluate(() => {
    const report = { parts: [] as string[], unexpected: [] as string[] }
    const body = document.querySelector('.blog-content')
    if (!body) {
      report.unexpected.push('no .blog-content')
      return report
    }
    for (const child of Array.from(body.children)) {
      if (child.localName === 'div' && !child.hasAttribute('class')) {
        report.parts.push(child.innerHTML)
        continue
      }
      // A CodeBlock: a copy button (icons) and a pre > code that React renders as text.
      const isCodeBlock =
        child.querySelector(':scope > pre > code') !== null &&
        Array.from(child.querySelectorAll('*')).every(
          (el) =>
            ['pre', 'code', 'svg', 'path', 'rect'].includes(el.localName) ||
            (el.localName === 'button' &&
              /^Cop(y code|ied)$/.test(el.getAttribute('aria-label') ?? '')),
        )
      if (!isCodeBlock) report.unexpected.push(child.outerHTML.slice(0, 200))
    }
    return report
  })
}

// Where the body starts in the served HTML, and the opening tag of its first part div.
const BLOG_CONTENT_OPEN = /<div class="blog-content(?:\s[^"]*)?"[^>]*>/
const PART_OPEN = '<div>'

/** The served post HTML with `markup` as the first content of the first part div. */
function injectIntoFirstPart(html: string, markup: string): string {
  const open = BLOG_CONTENT_OPEN.exec(html)
  if (!open) throw new Error('post HTML has no .blog-content element')
  const part = html.indexOf(PART_OPEN, open.index + open[0].length)
  if (part === -1) throw new Error('post HTML has no part div inside .blog-content')
  const at = part + PART_OPEN.length
  return html.slice(0, at) + markup + html.slice(at)
}

interface LoadResult {
  hydrated: boolean
  errors: string[]
}

/**
 * Hard-loads `post` with `markup` written into its served HTML before the browser
 * parses it (as a stored body would be), then reports whether React hydrated the
 * article and which page errors were thrown.
 */
async function loadWithMarkup(page: Page, post: string, markup: string): Promise<LoadResult> {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await getOnly(page)
  let injected = false
  await page.route(
    (url) => url.pathname === post,
    async (route) => {
      const req = route.request()
      if (req.method() !== 'GET' || req.resourceType() !== 'document') {
        await route.fallback()
        return
      }
      const response = await route.fetch()
      const body = injectIntoFirstPart(await response.text(), markup)
      injected = true
      const headers = { ...response.headers() }
      delete headers['content-encoding']
      delete headers['content-length']
      await route.fulfill({ status: response.status(), headers, body })
    },
  )
  await page.goto(post)
  expect(injected, 'the post document was intercepted').toBe(true)
  await page.waitForLoadState('networkidle')
  const hydrated = await page
    .waitForFunction(
      () => {
        const el = document.querySelector('.blog-content')
        return el !== null && Object.keys(el).some((k) => k.startsWith('__reactFiber'))
      },
      undefined,
      { timeout: 10_000 },
    )
    .then(() => true)
    .catch(() => false)
  return { hydrated, errors }
}

test.describe('served post pages and the blog sanitizer', () => {
  test.beforeEach(async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'checked once, on chromium')
    test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
  })

  test('real posts hard-load with no active or off-policy content in .blog-content', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000)
    const paths = await postPaths(request)
    expect(paths.length, 'sitemap lists enough posts to be meaningful').toBeGreaterThanOrEqual(
      MIN_POSTS,
    )
    // JS off: the DOM is exactly the parse of the served HTML, nothing hydrates or patches it.
    const context = await browser.newContext({ javaScriptEnabled: false })
    const page = await context.newPage()
    await getOnly(page)
    let checked = 0
    for (const path of paths) {
      const response = await page.goto(path)
      expect(response?.status(), path).toBe(200)
      const report = await readBody(page)
      expect(report.unexpected, path).toEqual([])
      expect(report.parts.length, `${path} has stored-HTML parts`).toBeGreaterThan(0)
      for (const part of report.parts) expect(activeContent(part, parse), path).toEqual([])
      checked += 1
    }
    expect(checked).toBeGreaterThanOrEqual(MIN_POSTS)
    await context.close()
  })

  test('a soft navigation builds the same body DOM as a hard load (real posts)', async ({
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
      // Hard load: the browser parse of the server string, serialized.
      await page.goto(href)
      await page.waitForLoadState('networkidle')
      const hard = await page.locator('.blog-content').evaluate((el) => el.innerHTML)
      expect(hard.length, `${href} has a body`).toBeGreaterThan(500)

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
      // Soft navigation: the client pass's string set as innerHTML, serialized.
      const soft = await page.locator('.blog-content').evaluate((el) => el.innerHTML)
      expect(soft, href).toBe(hard)
    }
  })

  test('sanitized id payloads hydrate and collide with nothing; the raw payload breaks hydration', async ({
    browser,
    request,
  }) => {
    test.setTimeout(90_000)
    const post = (await postPaths(request))[0]
    expect(post, 'sitemap lists a post').toBeTruthy()
    const payload =
      '<h2 id="__next_f">x</h2><h2 id="va">v</h2><h2 id="related-posts-heading">Not related</h2>' +
      '<p id="main-content">m</p><h2 id="timeline">Timeline</h2><a href="#timeline">jump</a>'
    // Full mode is where ids are allowed (HTML/RICH_TEXT bodies); the server
    // render produces exactly this string for that stored body part.
    const sanitized = sanitizeBlogHtml(createBlogPurifier(new JSDOM('').window), payload, 'full')
    expect(sanitized).toBe(
      '<h2>x</h2><h2 id="user-content-va">v</h2><h2 id="user-content-related-posts-heading">Not related</h2>' +
        '<p id="user-content-main-content">m</p><h2 id="user-content-timeline">Timeline</h2>' +
        '<a href="#user-content-timeline">jump</a>',
    )

    const safeContext = await browser.newContext()
    const safePage = await safeContext.newPage()
    const safe = await loadWithMarkup(safePage, post as string, sanitized)
    expect(safe.errors, 'no page errors').toEqual([])
    expect(safe.hydrated, 'the article hydrated').toBe(true)
    await expect(safePage.locator('.blog-content #user-content-timeline')).toHaveCount(1)
    const state = await safePage.evaluate(() => {
      const body = document.querySelector('.blog-content')
      const inside = Array.from(body?.querySelectorAll('[id]') ?? [], (el) => el.id)
      const outside = Array.from(document.querySelectorAll('[id]'))
        .filter((el) => !body?.contains(el))
        .map((el) => el.id)
      const aside = document.querySelector('aside[aria-labelledby]')
      const label = aside ? document.getElementById(aside.getAttribute('aria-labelledby') ?? '') : null
      const main = document.getElementById('main-content')
      return {
        inside,
        collisions: inside.filter((id) => outside.includes(id)),
        nextF: typeof (self as unknown as { __next_f?: unknown }).__next_f,
        vaIsElement: (window as unknown as { va?: unknown }).va instanceof Element,
        asideLabelled: aside !== null,
        labelInsideBody: label === null ? null : body?.contains(label) === true,
        mainIsLandmark: main?.localName === 'main',
      }
    })
    expect(state.inside).toEqual([
      'user-content-va',
      'user-content-related-posts-heading',
      'user-content-main-content',
      'user-content-timeline',
    ])
    expect(state.collisions, 'no content id equals a page id').toEqual([])
    expect(state.nextF).toBe('object')
    expect(state.vaIsElement).toBe(false)
    expect(state.asideLabelled, 'the post shows Related reading').toBe(true)
    expect(state.labelInsideBody, 'the aside is still named by its own heading').toBe(false)
    expect(state.mainIsLandmark, '#main-content is still the main landmark').toBe(true)
    await safeContext.close()

    // Control: the same markup unsanitized is a real attack on this page.
    const rawContext = await browser.newContext()
    const raw = await loadWithMarkup(await rawContext.newPage(), post as string, payload)
    expect(raw.errors.some((e) => e.includes('push is not a function')), raw.errors.join('\n')).toBe(
      true,
    )
    expect(raw.hydrated, 'the raw payload stops hydration').toBe(false)
    await rawContext.close()
  })

  test('no page-shell id uses the user-content- prefix, and no body id equals a shell id', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000)
    const paths = await postPaths(request)
    expect(paths.length).toBeGreaterThanOrEqual(MIN_POSTS)
    for (const javaScriptEnabled of [false, true]) {
      const context = await browser.newContext({ javaScriptEnabled })
      const page = await context.newPage()
      await getOnly(page)
      // With JS: the hydrated page (client-rendered shell ids too), on a sample of posts.
      for (const path of javaScriptEnabled ? paths.slice(0, 3) : paths) {
        await page.goto(path)
        if (javaScriptEnabled) await page.waitForLoadState('networkidle')
        const ids = await page.evaluate(() => {
          const body = document.querySelector('.blog-content')
          const all = Array.from(document.querySelectorAll('[id]'))
          return {
            shell: all.filter((el) => !body?.contains(el)).map((el) => el.id),
            body: all.filter((el) => body?.contains(el)).map((el) => el.id),
          }
        })
        expect(ids.shell.length, `${path} has shell ids`).toBeGreaterThan(0)
        expect(
          ids.shell.filter((id) => id.startsWith(BLOG_ID_PREFIX)),
          `${path}: shell ids must not use ${BLOG_ID_PREFIX}`,
        ).toEqual([])
        expect(ids.body.filter((id) => !id.startsWith(BLOG_ID_PREFIX)), path).toEqual([])
        expect(ids.body.filter((id) => ids.shell.includes(id)), path).toEqual([])
      }
      await context.close()
    }
  })
})
