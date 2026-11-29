import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import { postCards } from './_helpers/blog'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly } from './_helpers/settle'

/**
 * Post bodies are sanitized on the server render (src/lib/blog-body.ts, through
 * the shared sanitizer in src/lib/blog-sanitize.ts), so the HTML a hard load
 * serves already carries no active content, and the client pass over it changes
 * nothing. Read-only: every post is only fetched, getOnly aborts any non-GET, and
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

interface BodyReport {
  /** Stored-HTML part divs found (BlogPostArticle draws each as a bare <div>). */
  parts: number
  /** Code blocks found (the React-rendered CodeBlock; checked separately). */
  codeBlocks: number
  /** Everything active found in the part divs; must be empty. */
  found: string[]
}

/** Inspects `.blog-content` as parsed from the served HTML (run with JS disabled). */
function inspectBody(page: Page): Promise<BodyReport> {
  return page.evaluate(() => {
    const report = { parts: 0, codeBlocks: 0, found: [] as string[] }
    const body = document.querySelector('.blog-content')
    if (!body) {
      report.found.push('no .blog-content')
      return report
    }
    const forbidden =
      /^(script|iframe|frame|frameset|style|object|embed|form|input|button|textarea|select|svg|math|base|meta|link|template|noscript)$/
    const scheme = (v: string) =>
      [...v]
        .filter((c) => c.trim() !== '' && c.charCodeAt(0) > 31 && c.charCodeAt(0) !== 127)
        .join('')
        .toLowerCase()
        .split(':')[0]
    for (const child of Array.from(body.children)) {
      if (child.localName === 'div' && !child.hasAttribute('class')) {
        report.parts += 1
        const raw = child.innerHTML
        if (/<(script|iframe|style|object|embed|form|input|button|svg|math)[\s/>]/i.test(raw)) {
          report.found.push(`raw forbidden tag: ${raw.slice(0, 200)}`)
        }
        if (/<[^>]*[\s/](on[a-z]+|srcdoc|formaction)\s*=/i.test(raw)) {
          report.found.push('raw handler attribute')
        }
        for (const el of Array.from(child.querySelectorAll('*'))) {
          if (forbidden.test(el.localName) || el.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
            report.found.push(`<${el.localName}>`)
          }
          for (const attr of Array.from(el.attributes)) {
            const name = attr.name.toLowerCase()
            if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') {
              report.found.push(`${el.localName}[${name}]`)
            }
            if (
              (name === 'href' || name === 'src') &&
              ['javascript', 'vbscript', 'data'].includes(scheme(attr.value) ?? '')
            ) {
              report.found.push(`${el.localName}[${name}=${attr.value}]`)
            }
          }
        }
      } else if (child.querySelector(':scope > pre > code')) {
        report.codeBlocks += 1
        const extra = Array.from(child.querySelectorAll('*')).filter(
          (el) =>
            !['pre', 'code', 'button', 'svg', 'path', 'rect'].includes(el.localName) ||
            (el.localName === 'button' && !/^Cop(y code|ied)$/.test(el.getAttribute('aria-label') ?? '')),
        )
        if (extra.length > 0) report.found.push(`unexpected code block markup: ${child.outerHTML.slice(0, 200)}`)
      } else {
        report.found.push(`unexpected .blog-content child: ${child.outerHTML.slice(0, 200)}`)
      }
    }
    return report
  })
}

test.describe('served post HTML is sanitized', () => {
  test.beforeEach(async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'checked once, on chromium')
    test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
  })

  test('every post hard-loads with no active content in .blog-content', async ({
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
      const report = await inspectBody(page)
      expect(report.found, path).toEqual([])
      expect(report.parts, `${path} has stored-HTML parts`).toBeGreaterThan(0)
      checked += 1
    }
    expect(checked).toBeGreaterThanOrEqual(MIN_POSTS)
    await context.close()
  })

  test('a soft navigation renders the same body HTML as a hard load', async ({ page }) => {
    test.setTimeout(120_000)
    await getOnly(page)
    await page.goto('/blog')
    await page.waitForLoadState('networkidle')
    const hrefs = await postCards(page).evaluateAll((links) =>
      links.map((a) => a.getAttribute('href') ?? ''),
    )
    expect(hrefs.length, 'listing shows posts').toBeGreaterThanOrEqual(5)

    for (const href of hrefs) {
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
      const soft = await page.locator('.blog-content').evaluate((el) => el.innerHTML)
      expect(soft, href).toBe(hard)
    }
  })
})
