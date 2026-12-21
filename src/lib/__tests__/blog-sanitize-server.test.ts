// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
// The server sanitizer must never load jsdom (ERR_REQUIRE_ESM on Vercel, #272).
vi.mock('jsdom', () => {
  throw new Error('the server sanitizer must not load jsdom')
})

import { type BlogSanitizeMode, BLOG_ID_PREFIX } from '../blog-sanitize-policy'
import { sanitizeBlogHtmlServer as sanitize } from '../blog-sanitize.server'
import {
  activeContent,
  LEGIT_FULL,
  LEGIT_FULL_EXTRA_INLINE,
  LEGIT_FULL_SANITIZED,
  LEGIT_INLINE,
  PAYLOADS,
} from './blog-sanitize-fixtures'

/**
 * The server sanitizer on its own (what a hard load of /blog/[slug] serves). Its
 * equality with the browser sanitizer is blog-sanitize-parity.test.ts; this file
 * pins the policy directly, attack class by attack class.
 */

const MODES: readonly BlogSanitizeMode[] = ['full', 'inline']

/** The checker parses with the real jsdom, imported by the test only. */
async function activeIn(html: string): Promise<string[]> {
  const { JSDOM } = (await vi.importActual('jsdom')) as JsdomModule
  return activeContent(html, (doc) => new JSDOM(doc).window.document)
}

/** The part of jsdom's API used here (the package ships no types). */
interface JsdomModule {
  JSDOM: new (html: string) => { window: { document: Document } }
}

const full = (html: string) => sanitize(html, 'full')

describe('no payload survives, in either mode', () => {
  for (const mode of MODES) {
    for (const [name, payload] of Object.entries(PAYLOADS)) {
      it(`${mode}: ${name}`, async () => {
        const out = sanitize(payload, mode)
        expect(await activeIn(out), out).toEqual([])
        // A second pass over the output stays safe too.
        expect(await activeIn(sanitize(out, mode)), out).toEqual([])
      })
    }
  }
})

describe('attack classes, exact output', () => {
  const cases: [string, string, string][] = [
    ['script', '<script>alert(1)</script><p>t</p>', '<p>t</p>'],
    ['script inside a paragraph', '<p>a<script>alert(1)</script>b</p>', '<p>ab</p>'],
    [
      'on* handlers',
      '<p onclick="x()" OnMouseOver=y>t</p><img src="/a.png" onerror="z()">',
      '<p>t</p><img src="/a.png">',
    ],
    ['javascript: href', '<a href="  JaVa&#x09;Script&colon;alert(1)">x</a>', '<a>x</a>'],
    ['javascript: src', '<img src="javascript:alert(1)" alt="a">', '<img alt="a">'],
    [
      'data: href and src',
      '<a href="data:text/html,x">x</a><img src="d&#x0A;ata:image/png,x">',
      '<a>x</a><img>',
    ],
    ['vbscript: href', '<a href="vbscript:msgbox(1)">x</a>', '<a>x</a>'],
    [
      'iframe and srcdoc',
      '<iframe srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;">f</iframe><div srcdoc="x">d</div>',
      '<div>d</div>',
    ],
    [
      'style element and attribute',
      '<style>*{}</style><p style="position:fixed">t</p>',
      '<p>t</p>',
    ],
    [
      'object and embed',
      '<object data="/x.swf"><p>fallback</p></object><embed src="/x.swf">',
      '<p>fallback</p>',
    ],
    [
      'form controls',
      '<form action="/s"><input name="a"><select><option>o</option></select><textarea>t</textarea><button formaction="/b">b</button></form>',
      'otb',
    ],
    [
      'svg script vector',
      '<svg><script>alert(1)</script><a xlink:href="javascript:alert(1)"><text>x</text></a></svg><p>t</p>',
      '<p>t</p>',
    ],
    [
      'math link vector',
      '<math><mi><a href="javascript:alert(1)">m</a></mi></math><p>t</p>',
      '<p>t</p>',
    ],
    [
      'base, meta, link',
      '<base href="//e.example/"><meta http-equiv="refresh" content="0;url=javascript:alert(1)"><link rel="stylesheet" href="//e.example/x.css"><p>t</p>',
      '<p>t</p>',
    ],
    [
      'mXSS noscript attribute',
      '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
      '<p></p>',
    ],
    // `</p>` leaves foreign content, so <style> is HTML raw text that ends inside
    // the attribute: the img is a real element, kept without its handler.
    [
      'mXSS svg style',
      '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">',
      '<p></p><img src="1">"&gt;',
    ],
    [
      'mXSS textarea solidus',
      '<textarea></textarea/><img src=x onerror=alert(1)>',
      '<img src="x">',
    ],
    ['mXSS comment breakout', '<!--><img src=x onerror=alert(1)>-->', '<img src="x">--&gt;'],
    [
      'id clobbering',
      '<h2 id="__next_f">a</h2><p id="main-content">b</p>',
      `<h2>a</h2><p id="${BLOG_ID_PREFIX}main-content">b</p>`,
    ],
    [
      'ARIA references out of the body',
      '<p aria-owns="mobile-menu" aria-labelledby="note main-content">x</p><p id="note">n</p>',
      `<p aria-labelledby="${BLOG_ID_PREFIX}note">x</p><p id="${BLOG_ID_PREFIX}note">n</p>`,
    ],
    [
      'class tokens',
      '<div class="fixed inset-0 table-scroll">x</div><code class="sr-only language-ts">c</code>',
      '<div class="table-scroll">x</div><code class="language-ts">c</code>',
    ],
    [
      'target without rel',
      '<a href="https://e.example/" target="w" rel="OPENER nofollow">x</a>',
      '<a href="https://e.example/" target="w" rel="nofollow noopener noreferrer">x</a>',
    ],
    [
      'tabindex/role only on scroll boxes',
      '<p tabindex="0" role="region">a</p><pre tabindex="0">b</pre><div class="table-scroll" tabindex="0" role="region"><table></table></div><div class="table-scroll" tabindex="0" role="region"><p>c</p></div>',
      '<p>a</p><pre tabindex="0">b</pre><div class="table-scroll" tabindex="0" role="region"><table></table></div><div class="table-scroll"><p>c</p></div>',
    ],
    ['no body (leading frameset)', '<frameset><frame src="javascript:alert(1)"></frameset>', ''],
  ]
  for (const [name, input, expected] of cases) {
    it(name, () => {
      expect(full(input)).toBe(expected)
    })
  }
})

describe('legitimate content', () => {
  it('full keeps every allowed tag and attribute (ids prefixed, references followed)', () => {
    expect(full(LEGIT_FULL)).toBe(LEGIT_FULL_SANITIZED)
    expect(full(LEGIT_FULL_SANITIZED)).toBe(LEGIT_FULL_SANITIZED)
  })
  it('inline keeps every inline-allowed tag and attribute byte-for-byte', () => {
    expect(sanitize(LEGIT_INLINE, 'inline')).toBe(LEGIT_INLINE)
  })
  it('inline drops only what only the full config allows', () => {
    expect(sanitize(LEGIT_FULL, 'inline')).toBe(LEGIT_INLINE + LEGIT_FULL_EXTRA_INLINE)
  })
  it('text and entities round-trip as a browser serializes them', () => {
    expect(full('<p>a &lt; b &amp;&amp; c &gt; d "q" \'s\' &nbsp; &copy; é</p>')).toBe(
      '<p>a &lt; b &amp;&amp; c &gt; d "q" \'s\' &nbsp; © é</p>'
    )
  })
  it('keeps the leading whitespace of the input, as DOMPurify does', () => {
    expect(full('\n  <p>x</p>')).toBe('\n  <p>x</p>')
  })
})

describe('nesting deeper than sanitize-html 2.19 parses (MAX_PARSER_DEPTH 1000)', () => {
  const DEPTH = 1500
  const deep = `${'<div>'.repeat(DEPTH)}<img src=x onerror=alert(1)>${'</div>'.repeat(DEPTH)}`
  it('does not throw, keeps no more than the cap and no active content', () => {
    const out = full(deep)
    const divs = out.split('<div').length - 1
    expect(divs).toBeGreaterThan(0)
    expect(divs).toBeLessThanOrEqual(1000)
    expect(out).not.toContain('onerror')
    expect(out).not.toContain('<img')
  })
})
