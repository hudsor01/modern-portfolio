import { expect, test } from '@playwright/test'
import { JSDOM } from 'jsdom'
import { renderBlogBody } from '../src/lib/blog-body'
import {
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
 * Server (jsdom) against browser (Chromium) for the shared blog sanitizer.
 *
 * The server sanitizes with DOMPurify over a jsdom window; a soft navigation runs
 * the same module over the browser's window. Vitest cannot compare the two (its
 * "browser" is jsdom too), so this spec bundles src/lib/blog-sanitize.ts for the
 * browser (e2e/_helpers/blog-sanitize-browser.ts) and checks, for every fixture
 * and in the mode it is rendered with:
 * - parity: Chromium's output is the same string as jsdom's;
 * - the soft-navigation pass (Chromium over the server string) leaves nothing
 *   active, by the fixtures' checker run in Chromium;
 * - a hard load and a soft navigation build the same DOM: the server string and
 *   the Chromium pass over it, each parsed into a div, serialize the same. (The
 *   strings may differ: see the nested-anchor note in blog-sanitize.ts.)
 * No server or database: the page is a blank document. Chromium only.
 */

interface Fixture {
  name: string
  mode: BlogSanitizeMode
  html: string
  server: string
}

interface BrowserResult {
  name: string
  chromium: string
  activeInServer: string[]
  activeInSecondPass: string[]
  hardDom: string
  softDom: string
}

/** A purifier stand-in that returns its input: captures the parts renderBlogBody sanitizes. */
const IDENTITY = { sanitize: (html: string) => html } as unknown as BlogPurifier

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
    renderBlogBody({ content, contentType }, IDENTITY).forEach((part, i) => {
      if (part.kind === 'html') list.push({ name: `${name} part ${i}`, mode: part.mode, html: part.html })
    })
  }
  return list.map((f) => ({ ...f, server: sanitizeBlogHtml(server, f.html, f.mode) }))
}

test.describe('blog sanitizer: jsdom (server) and Chromium (client) agree', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'checked once, on chromium')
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

    // The id fixtures probe a real engine difference: these are properties of
    // Chromium's document and not of jsdom's, which is what SANITIZE_DOM keyed on.
    const probes = ['timeline', 'domain', 'all', 'fonts', 'designMode']
    const inChromium = await page.evaluate((names) => names.filter((n) => n in document), probes)
    const inJsdom = probes.filter((n) => n in jsdomWindow.document)
    expect(inChromium.filter((n) => !inJsdom.includes(n)).length).toBeGreaterThanOrEqual(3)

    const results = await page.evaluate((list) => {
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
        const chromium = api.sanitizeBlogHtml(purifier, f.html, f.mode)
        const second = api.sanitizeBlogHtml(purifier, f.server, f.mode)
        return {
          name: `${f.mode}: ${f.name}`,
          chromium,
          activeInServer: api.activeContent(f.server, parse),
          activeInSecondPass: api.activeContent(second, parse),
          hardDom: dom(f.server),
          softDom: dom(second),
        }
      })
    }, all)

    expect(results).toHaveLength(all.length)
    results.forEach((r: BrowserResult, i) => {
      const f = all[i] as Fixture
      expect(r.chromium, `${r.name}: Chromium output equals jsdom output`).toBe(f.server)
      expect(r.activeInServer, `${r.name}: server output, checked in Chromium`).toEqual([])
      expect(r.activeInSecondPass, `${r.name}: soft-navigation pass`).toEqual([])
      expect(r.softDom, `${r.name}: soft navigation builds the hard-load DOM`).toBe(r.hardDom)
    })

    // The kept ids really are kept on both engines (SANITIZE_DOM would drop them in Chromium).
    const ids = results.find((r) => r.name === 'full: parity input 0')
    expect(ids?.chromium).toBe(
      '<h2 id="timeline">Timeline</h2><h2 id="domain">Domain</h2><h2 id="all">All</h2><h2 id="fonts">Fonts</h2>'
    )
  })
})
