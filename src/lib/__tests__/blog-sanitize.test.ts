// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

// The server entry is `server-only`, which throws outside a react-server build.
vi.mock('server-only', () => ({}))

import { renderBlogBody } from '../blog-body'
import { type BlogPurifier, type BlogSanitizeMode, sanitizeBlogHtml } from '../blog-sanitize'
import { clientBlogPurifier } from '../blog-sanitize.client'
import { serverBlogPurifier } from '../blog-sanitize.server'
import { markdownToHtml } from '../markdown'
import { focusablePre } from '../table-scroll'
import { PAYLOADS, activeContent as activeIn } from './blog-active-content'

/**
 * The shared blog sanitizer, run through both of its entries: the server purifier
 * (a window of the `jsdom` package, created by blog-sanitize.server.ts) and the
 * client purifier (this test environment's global `window`, as in the browser).
 */

const MODES: readonly BlogSanitizeMode[] = ['full', 'inline']
const PURIFIERS: readonly [string, () => BlogPurifier][] = [
  ['server', serverBlogPurifier],
  ['client', clientBlogPurifier],
]

/** Lists active content in sanitized output, parsed as the page parses it. */
const activeContent = (html: string) =>
  activeIn(html, (doc) => new DOMParser().parseFromString(doc, 'text/html'))

const sanitize = (purifier: () => BlogPurifier, html: string, mode: BlogSanitizeMode) =>
  sanitizeBlogHtml(purifier(), html, mode)

describe('blog sanitizer entries', () => {
  it('server and client purifiers are separate instances over separate windows', () => {
    expect(serverBlogPurifier()).not.toBe(clientBlogPurifier())
    expect(serverBlogPurifier()).toBe(serverBlogPurifier())
    expect(clientBlogPurifier()).toBe(clientBlogPurifier())
    expect(serverBlogPurifier().isSupported).toBe(true)
    expect(clientBlogPurifier().isSupported).toBe(true)
  })
})

describe('no payload survives either sanitizer, in either mode', () => {
  for (const [which, purifier] of PURIFIERS) {
    for (const mode of MODES) {
      for (const [name, payload] of Object.entries(PAYLOADS)) {
        it(`${which} / ${mode}: ${name}`, () => {
          const out = sanitize(purifier, payload, mode)
          expect(activeContent(out), out).toEqual([])
        })
      }
    }
  }

  it('the checker itself flags every payload before sanitizing (non-vacuous)', () => {
    for (const [name, payload] of Object.entries(PAYLOADS)) {
      if (name === 'comment hiding markup') continue // inert as served; only the raw check sees it
      expect(activeContent(payload).length, name).toBeGreaterThan(0)
    }
  })
})

// Canonical serialization (what the parser writes back), so survival is byte-for-byte.
const TABLE =
  '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table><thead><tr><th>Stage</th><th>Rate</th></tr></thead><tbody><tr><td>SQL</td><td>42%</td></tr></tbody></table></div>'
const LEGIT_INLINE = [
  '<h2>Heading two</h2><h3>Three</h3><h4>Four</h4><h5>Five</h5><h6>Six</h6>',
  '<p>Text with <strong>bold</strong>, <em>emphasis</em>, <code>inline</code> and a<br>break.</p>',
  '<ul><li>One</li><li>Two<ul><li>Nested</li></ul></li></ul><ol><li>First</li></ol>',
  '<blockquote><p>Quoted.</p></blockquote>',
  '<p><a href="https://example.com/x?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">external</a> ',
  '<a href="/blog/other-post">relative</a> <a href="#section">anchor</a> <a href="mailto:a@example.com">mail</a></p>',
  '<p><img src="https://images.unsplash.com/photo-1.jpg" alt="A chart" loading="lazy"> <img src="/images/a.png" alt=""></p>',
  TABLE,
  '<pre tabindex="0"><code class="language-ts" data-language="ts">const a = 1 &lt; 2</code></pre>',
  '<div class="callout"><span class="label">Note</span></div>',
].join('')
const LEGIT_FULL = [
  LEGIT_INLINE,
  '<h2 id="pricing">Pricing</h2>',
  '<p><small>Fine print</small></p>',
  '<p><img src="/images/b.png" alt="B" width="640" height="360" style="max-width: 100%; height: auto;"></p>',
  '<div style="border: 1px solid;">boxed</div>',
].join('')

describe('legitimate content survives byte-identically', () => {
  for (const [which, purifier] of PURIFIERS) {
    it(`${which} / full keeps every allowed tag and attribute`, () => {
      expect(sanitize(purifier, LEGIT_FULL, 'full')).toBe(LEGIT_FULL)
    })
    it(`${which} / inline keeps every inline-allowed tag and attribute`, () => {
      expect(sanitize(purifier, LEGIT_INLINE, 'inline')).toBe(LEGIT_INLINE)
    })
    it(`${which} / inline drops only what only the full config allows`, () => {
      const out = sanitize(purifier, LEGIT_FULL, 'inline')
      expect(out.startsWith(LEGIT_INLINE)).toBe(true)
      expect(out.slice(LEGIT_INLINE.length)).toBe(
        '<h2>Pricing</h2><p>Fine print</p><p><img src="/images/b.png" alt="B"></p><div>boxed</div>'
      )
    })
    it(`${which}: tabindex and role are kept only where the keep-hook allows`, () => {
      const out = sanitize(
        purifier,
        '<p tabindex="0" role="region">a</p><pre tabindex="5">b</pre><div class="table-scroll" tabindex="0" role="region"><p>c</p></div>',
        'full'
      )
      expect(out).toBe('<p>a</p><pre>b</pre><div class="table-scroll"><p>c</p></div>')
    })
  }
})

/**
 * The same parse DOMPurify does (body of a quirks-mode document), serialized back,
 * with the leading whitespace DOMPurify carries over (the body parse drops it).
 */
function reparse(html: string): string {
  const lead = /^[ \t\r\n]*/.exec(html)?.[0] ?? ''
  return lead + new DOMParser().parseFromString(html, 'text/html').body.innerHTML
}

const MARKDOWN = [
  '# Title Repeated',
  '',
  'Intro with **bold**, _em_, `code` and a [link](https://example.com/a) plus [local](/blog/x).',
  '',
  '![Alt text](/images/chart.png)',
  '',
  '- one',
  '- two',
  '',
  '1. first',
  '',
  '> quote',
  '',
  '| Stage | Rate |',
  '|---|---|',
  '| SQL | 42% |',
  '',
  '<pre class="raw">raw block</pre>',
  '',
  '```ts',
  'if (a < b && c > d) {}',
  '```',
  '',
  'After the fence.',
].join('\n')

describe('renderBlogBody (server render path)', () => {
  it('markdown: every HTML part equals the unsanitized post-pass output, reparsed', () => {
    const parts = renderBlogBody(
      { content: MARKDOWN, contentType: 'MARKDOWN', title: 'Something else' },
      serverBlogPurifier()
    )
    const expected = markdownToHtml(MARKDOWN).split(
      /(<pre><code(?: class="language-[\w-]+")?>[\s\S]*?<\/code><\/pre>)/g
    )
    expect(parts).toHaveLength(expected.length)
    parts.forEach((part, i) => {
      const source = expected[i] as string
      if (part.kind === 'code') {
        expect(part).toEqual({ kind: 'code', language: 'ts', code: 'if (a < b && c > d) {}\n' })
        return
      }
      expect(part.mode).toBe('inline')
      expect(part.html).toBe(reparse(focusablePre(source)))
    })
    const html = parts.map((p) => (p.kind === 'html' ? p.html : '')).join('')
    expect(html).toContain(
      '<a href="https://example.com/a" target="_blank" rel="noopener noreferrer">link</a>'
    )
    expect(html).toContain('<a href="/blog/x">local</a>')
    expect(html).toContain('<img src="/images/chart.png" alt="Alt text">')
    expect(html).toContain(
      '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table>'
    )
    expect(html).toContain('<pre tabindex="0" class="raw">raw block</pre>')
    expect(html).toContain('<h2>Title Repeated</h2>')
  })

  it('markdown: the leading title heading is still dropped before sanitizing', () => {
    const parts = renderBlogBody(
      { content: MARKDOWN, contentType: 'MARKDOWN', title: 'Title Repeated' },
      serverBlogPurifier()
    )
    const first = parts[0]
    expect(first?.kind === 'html' && first.html.trimStart().startsWith('<p>Intro')).toBe(true)
    expect(first?.kind === 'html' && first.html.includes('Title Repeated')).toBe(false)
  })

  it('HTML: one full-config part, with h1 demoted, tables wrapped and pre focusable', () => {
    const content =
      '<h1>Body title</h1><p id="a" style="color: red;">x <small>s</small></p>' +
      '<table><tr><td>1</td></tr></table><pre>p</pre><img src="/a.png" alt="a" width="1" height="2">' +
      '<script>alert(1)</script><a href="javascript:alert(1)" onclick="alert(1)">bad</a>'
    const parts = renderBlogBody({ content, contentType: 'HTML' }, serverBlogPurifier())
    expect(parts).toEqual([
      {
        kind: 'html',
        mode: 'full',
        html:
          '<h2>Body title</h2><p id="a" style="color: red;">x <small>s</small></p>' +
          '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table><tbody><tr><td>1</td></tr></tbody></table></div>' +
          '<pre tabindex="0">p</pre><img src="/a.png" alt="a" width="1" height="2"><a>bad</a>',
      },
    ])
  })

  it('markdown: raw HTML payloads in the body are removed from every part', () => {
    const md = `Intro\n\n${Object.values(PAYLOADS).join('\n\n')}\n\n\`\`\`js\nalert(1)\n\`\`\`\n\nEnd`
    const parts = renderBlogBody({ content: md, contentType: 'MARKDOWN' }, serverBlogPurifier())
    expect(parts.some((p) => p.kind === 'code')).toBe(true)
    for (const part of parts) {
      if (part.kind === 'html') expect(activeContent(part.html), part.html).toEqual([])
    }
  })
})

describe('server and client give the same string, and their output is a fixed point', () => {
  const inputs = [
    ...Object.values(PAYLOADS),
    LEGIT_FULL,
    LEGIT_INLINE,
    ...renderBlogBody({ content: MARKDOWN, contentType: 'MARKDOWN' }, serverBlogPurifier()).flatMap(
      (p) => (p.kind === 'html' ? [p.html] : [])
    ),
    `${MARKDOWN.replace(/\n/g, '<br>')}<p>a < b && c > d "quoted" 'single'</p>`,
    '<table><div>foster</div><tr><td>x</td></tr></table><p>after</p>',
    '<p>unclosed <strong>bold <em>both</p><p>next',
  ]
  for (const mode of MODES) {
    it(`${mode}: client(x) === server(x), and both passes leave their output unchanged`, () => {
      for (const input of inputs) {
        const server = sanitize(serverBlogPurifier, input, mode)
        expect(sanitize(clientBlogPurifier, input, mode), input).toBe(server)
        expect(sanitize(serverBlogPurifier, server, mode), input).toBe(server)
        expect(sanitize(clientBlogPurifier, server, mode), input).toBe(server)
      }
    })
  }
})
