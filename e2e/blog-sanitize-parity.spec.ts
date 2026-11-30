import { execFileSync } from 'node:child_process'
import { expect, type Page, test } from '@playwright/test'
import { postCards } from './_helpers/blog'
import type { ServerCase } from './_helpers/blog-sanitize-server-cases'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly } from './_helpers/settle'

/**
 * Server/client sanitizer parity in real engines (Chromium, Firefox, WebKit).
 *
 * A hard load of /blog/[slug] serves HTML sanitized on the server
 * (src/lib/blog-sanitize.server.ts: parse5 + sanitize-html); a client render
 * sanitizes in the browser (src/lib/blog-sanitize.ts: DOMPurify over the page's
 * window). Both apply one policy and must give the same string.
 *
 * 1. Every unit fixture, every renderBlogBody part of the fixture bodies, and
 *    800 seeded fuzz cases: the server outputs are computed by
 *    `bun --conditions=react-server e2e/_helpers/blog-sanitize-server-cases.ts`
 *    (as Next resolves `server-only`), the client outputs by DOMPurify in this
 *    engine (e2e/_helpers/blog-sanitize-browser.ts, bundled with `bun build`).
 *    Fixtures must be identical (two marked ones: identical once the browser
 *    inserts the client output); fuzz differences must fall in the categories
 *    src/lib/__tests__/blog-sanitize-parity.test.ts allows, plus one only real
 *    engines need (engineParser, see verdict()).
 * 2. Every real post: the body served on a hard load (JS off) equals the body a
 *    soft navigation draws (DOMPurify over the server-sanitized parts).
 *    Read-only: getOnly aborts any non-GET, and ViewBeacon never counts an
 *    automated browser.
 */

const ROOT = process.cwd()
const bun = (args: string[]) =>
  execFileSync('bun', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

let cases: ServerCase[] = []
let bundle = ''

test.beforeAll(() => {
  cases = JSON.parse(
    bun(['--conditions=react-server', 'e2e/_helpers/blog-sanitize-server-cases.ts']),
  ) as ServerCase[]
  bundle = bun([
    'build',
    'e2e/_helpers/blog-sanitize-browser.ts',
    '--target=browser',
    '--format=iife',
  ])
})

async function withClientSanitizer(page: Page): Promise<void> {
  await page.setContent('<!DOCTYPE html><html><head></head><body></body></html>')
  await page.addScriptTag({ content: bundle })
}

type Verdict =
  | 'identical'
  | 'sameDom'
  | 'schemeOnly'
  | 'paragraphs'
  | 'engineParser'
  | 'different'

test.describe('blog sanitizer: server output === client output in this engine', () => {
  test('fixtures and renderBlogBody parts are identical', async ({ page }) => {
    await withClientSanitizer(page)
    const fixtures = cases.filter((c) => !c.fuzz)
    expect(fixtures.length).toBeGreaterThan(150)
    const failures = await page.evaluate((list) => {
      const article = document.body.appendChild(document.createElement('div'))
      const inserted = (html: string) => {
        article.innerHTML = html
        return article.innerHTML
      }
      const sanitize = window.__blogSanitize as NonNullable<typeof window.__blogSanitize>
      const out: string[] = []
      for (const c of list) {
        const client = sanitize(c.input, c.mode)
        const ok = c.exact ? client === c.server : inserted(client) === c.server
        if (!ok) out.push(`${c.name}\n  input  ${c.input}\n  client ${client}\n  server ${c.server}`)
      }
      return out
    }, fixtures)
    expect(failures).toEqual([])
  })

  test('seeded fuzz: every difference is equal or safer', async ({ page }) => {
    await withClientSanitizer(page)
    const fuzz = cases.filter((c) => c.fuzz)
    expect(fuzz.length).toBe(800)
    const result = await page.evaluate((list) => {
      const article = document.body.appendChild(document.createElement('div'))
      const inserted = (html: string) => {
        article.innerHTML = html
        return article.innerHTML
      }
      const shape = (html: string) => {
        article.innerHTML = html
        const signatures = new Set<string>()
        for (const el of article.querySelectorAll('*')) {
          const attrs = Array.from(el.attributes, (a) => `${a.name}=${a.value}`).sort()
          signatures.add(`${el.localName}[${attrs.join(' ')}]`)
        }
        return { signatures }
      }
      const verdict = (input: string, client: string, server: string): Verdict => {
        if (client === server) return 'identical'
        if (inserted(client) === inserted(server)) return 'sameDom'
        if (client.replace(/ (?:href|src)="a1:b"/g, '') === server) return 'schemeOnly'
        const pTag = /<\/?p(?:\s[^>]*)?>/g
        if (inserted(client).replace(pTag, '') === inserted(server).replace(pTag, '')) {
          return 'paragraphs'
        }
        // Where this engine's HTML parser and parse5 (the server's, and jsdom's)
        // build different trees from the INPUT: <select> content (browsers ship
        // the customizable-select parser change, parse5 8.1 does not) and WebKit's
        // breakout from foreign content. Text may then differ (parse5 keeps a
        // select's text where the engine keeps its markup), but every element and
        // attribute the server keeps is one this engine's DOMPurify keeps too.
        const c = shape(client)
        const s = shape(server)
        const subset = [...s.signatures].every((sig) => c.signatures.has(sig))
        if (subset && /<(?:select|svg|math)[\s>]/i.test(input)) return 'engineParser'
        return 'different'
      }
      const sanitize = window.__blogSanitize as NonNullable<typeof window.__blogSanitize>
      const counts: Record<string, number> = {}
      const different: string[] = []
      for (const c of list) {
        const client = sanitize(c.input, c.mode)
        const v = verdict(c.input, client, c.server)
        counts[v] = (counts[v] ?? 0) + 1
        if (v === 'different') {
          different.push(`${c.mode}\n  input  ${c.input}\n  client ${client}\n  server ${c.server}`)
        }
      }
      return { counts, different }
    }, fuzz)
    test.info().annotations.push({ type: 'parity', description: JSON.stringify(result.counts) })
    expect(result.different).toEqual([])
    expect(result.counts.identical ?? 0, JSON.stringify(result.counts)).toBeGreaterThan(760)
  })
})

test.describe('blog sanitizer: real posts', () => {
  test('a hard load serves the body a soft navigation draws', async ({ browser, page, request }) => {
    test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
    // Same engine as chromium; the walk is the slowest part of this spec.
    test.skip(test.info().project.name === 'mobile-chrome', 'covered by chromium')
    test.setTimeout(180_000)

    await getOnly(page)
    await page.goto('/blog')
    await page.waitForLoadState('networkidle')
    const hrefs = await postCards(page).evaluateAll((links) =>
      links.map((a) => a.getAttribute('href') ?? ''),
    )
    expect(hrefs.length, 'listing shows posts').toBeGreaterThanOrEqual(5)

    const noJs = await browser.newContext({ javaScriptEnabled: false })
    const hardPage = await noJs.newPage()
    await getOnly(hardPage)

    for (const href of hrefs) {
      const response = await hardPage.goto(href)
      expect(response?.status(), href).toBe(200)
      const served = await hardPage.locator('.blog-content').evaluate((el) => el.innerHTML)

      await page.goto('/blog')
      await page.waitForLoadState('networkidle')
      await page.evaluate(() => {
        ;(window as unknown as { __softNav?: boolean }).__softNav = true
      })
      await postCards(page).and(page.locator(`[href="${href}"]`)).first().click()
      await expect(page.locator('.blog-content')).toBeVisible()
      expect(
        await page.evaluate(() => (window as unknown as { __softNav?: boolean }).__softNav),
        `${href} was a client-side navigation`,
      ).toBe(true)
      const drawn = await page.locator('.blog-content').evaluate((el) => el.innerHTML)
      expect(drawn, href).toBe(served)
    }
    await noJs.close()
  })
})
