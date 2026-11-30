import { expect, test } from '@playwright/test'
import { JSDOM } from 'jsdom'
import { unsanitizedBlogBody } from '../src/lib/blog-body'
import {
  BLOG_ID_PREFIX,
  type BlogPurifier,
  type BlogSanitizeMode,
  createBlogPurifier,
  sanitizeBlogHtml,
} from '../src/lib/blog-sanitize'
import {
  LEGIT_FULL,
  LEGIT_INLINE,
  MARKDOWN_FIXTURE,
  PARITY_INPUTS,
  PAYLOAD_BODIES,
  PAYLOADS,
} from '../src/lib/__tests__/blog-sanitize-fixtures'
import { bundleForBrowser } from './_helpers/bundle'

/**
 * Server (jsdom) against browser (Chromium, Firefox, WebKit) for the shared blog
 * sanitizer.
 *
 * The server sanitizes with DOMPurify over a jsdom window; a soft navigation runs
 * the same module over the browser's window. Vitest cannot compare the two (its
 * "browser" is jsdom too), so this spec bundles src/lib/blog-sanitize.ts for the
 * browser (e2e/_helpers/blog-sanitize-browser.ts) and checks, for every fixture
 * and in the mode it is rendered with:
 * - parity: the browser's output is the same string as jsdom's;
 * - every id either side keeps starts with `user-content-`;
 * - the soft-navigation pass (the browser over the server string) leaves nothing
 *   active, by the fixtures' checker run in the browser;
 * - a hard load and a soft navigation build the same DOM: the server string and
 *   the Chromium pass over it, each parsed into a div, serialize the same. (The
 *   strings may differ: see the nested-anchor note in blog-sanitize.ts.)
 * No server or database: the page is a blank document. Runs on the chromium,
 * firefox and webkit projects (mobile-chrome is the Chromium engine again).
 */

interface Fixture {
  name: string
  mode: BlogSanitizeMode
  html: string
  server: string
}

interface BrowserResult {
  name: string
  browser: string
  activeInServer: string[]
  activeInSecondPass: string[]
  /** Ids in the browser's output that lack the prefix. */
  unprefixedIds: string[]
  hardDom: string
  softDom: string
}


function fixtures(server: BlogPurifier): Fixture[] {
  const list: Omit<Fixture, 'server'>[] = []
  const modes: BlogSanitizeMode[] = ['full', 'inline']
  for (const mode of modes) {
    for (const [name, html] of Object.entries(PAYLOADS)) list.push({ name, mode, html })
    list.push({ name: 'legit full', mode, html: LEGIT_FULL })
    list.push({ name: 'legit inline', mode, html: LEGIT_INLINE })
    PARITY_INPUTS.forEach((html, i) => list.push({ name: `parity input ${i}`, mode, html }))
  }
  // The exact strings the server render sanitizes, part by part, for whole bodies.
  const bodies = [
    ['markdown fixture', MARKDOWN_FIXTURE, 'MARKDOWN'],
    ['markdown payload body', PAYLOAD_BODIES.MARKDOWN, 'MARKDOWN'],
    ['html payload body', PAYLOAD_BODIES.HTML, 'HTML'],
  ] as const
  for (const [name, content, contentType] of bodies) {
    unsanitizedBlogBody({ content, contentType }).forEach((part, i) => {
      if (part.kind === 'html') list.push({ name: `${name} part ${i}`, mode: part.mode, html: part.html })
    })
  }
  return list.map((f) => ({ ...f, server: sanitizeBlogHtml(server, f.html, f.mode) }))
}

test.describe('blog sanitizer: jsdom (server) and the browser (client) agree', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      !['chromium', 'firefox', 'webkit'].includes(testInfo.project.name),
      'one run per engine; mobile-chrome is Chromium again'
    )
  })

  test('same output, safe second pass, same DOM on every fixture', async ({ page }) => {
    test.setTimeout(120_000)
    const jsdomWindow = new JSDOM('').window
    const all = fixtures(createBlogPurifier(jsdomWindow))
    expect(all.length).toBeGreaterThan(130)

    await page.setContent('<!DOCTYPE html><html><head></head><body></body></html>')
    await page.addScriptTag({
      content: await bundleForBrowser('./blog-sanitize-browser.ts', 'BlogSanitize'),
    })

    // The id fixtures probe a real engine difference: properties of this browser's
    // document that jsdom's lacks, which is what SANITIZE_DOM used to key on.
    const probes = ['timeline', 'domain', 'all', 'fonts', 'designMode', 'body', 'cookie', 'images']
    const inBrowser = await page.evaluate((names) => names.filter((n) => n in document), probes)
    const inJsdom = probes.filter((n) => n in jsdomWindow.document)
    expect(inBrowser.filter((n) => !inJsdom.includes(n)).length).toBeGreaterThanOrEqual(1)

    const results = await page.evaluate(({ list, prefix }) => {
      type Api = {
        createBlogPurifier: (w: Window) => unknown
        sanitizeBlogHtml: (p: unknown, html: string, mode: string) => string
        activeContent: (html: string, parse: (doc: string) => Document) => string[]
      }
      const api = (globalThis as unknown as { BlogSanitize: Api }).BlogSanitize
      const purifier = api.createBlogPurifier(window)
      const parse = (doc: string) => new DOMParser().parseFromString(doc, 'text/html')
      const dom = (html: string) => {
        const div = document.createElement('div')
        div.innerHTML = html
        return div.innerHTML
      }
      return list.map((f) => {
        const browser = api.sanitizeBlogHtml(purifier, f.html, f.mode)
        const second = api.sanitizeBlogHtml(purifier, f.server, f.mode)
        const kept = parse(browser).body.querySelectorAll('[id]')
        return {
          name: `${f.mode}: ${f.name}`,
          browser,
          unprefixedIds: Array.from(kept, (el) => el.id).filter((id) => !id.startsWith(prefix)),
          activeInServer: api.activeContent(f.server, parse),
          activeInSecondPass: api.activeContent(second, parse),
          hardDom: dom(f.server),
          softDom: dom(second),
        }
      })
    }, { list: all, prefix: BLOG_ID_PREFIX })

    expect(results).toHaveLength(all.length)
    results.forEach((r: BrowserResult, i) => {
      const f = all[i] as Fixture
      expect(r.browser, `${r.name}: browser output equals jsdom output`).toBe(f.server)
      expect(r.unprefixedIds, `${r.name}: every kept id is prefixed`).toEqual([])
      expect(r.activeInServer, `${r.name}: server output, checked in Chromium`).toEqual([])
      expect(r.activeInSecondPass, `${r.name}: soft-navigation pass`).toEqual([])
      expect(r.softDom, `${r.name}: soft navigation builds the hard-load DOM`).toBe(r.hardDom)
    })

    // The kept ids really are kept on both sides (SANITIZE_DOM dropped them in Chromium).
    const ids = results.find((r) => r.name === 'full: parity input 0')
    expect(ids?.browser).toBe(
      '<h2 id="user-content-timeline">Timeline</h2><h2 id="user-content-domain">Domain</h2><h2 id="user-content-all">All</h2><h2 id="user-content-fonts">Fonts</h2>'
    )
    const kept = all.reduce((n, f) => n + (f.server.match(/\sid="/g)?.length ?? 0), 0)
    expect(kept, 'the fixtures keep ids, so the prefix check is not vacuous').toBeGreaterThan(20)
  })
})
