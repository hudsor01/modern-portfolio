// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { addHeadingIds } from '../blog-heading-ids'
import { type BlogBodyPart, renderBlogBody } from '../blog-body'
import {
  type BlogSanitizeMode,
  BLOG_ID_PREFIX,
  isSafeBlogId,
  sanitizeBlogHtml,
} from '../blog-sanitize'
import { clientBlogPurifier } from '../blog-sanitize.client'
import { markdownToHtml } from '../markdown'
import { focusablePre } from '../table-scroll'
import {
  activeContent as activeIn,
  LEGIT_FULL,
  LEGIT_FULL_EXTRA_INLINE,
  LEGIT_FULL_SANITIZED,
  LEGIT_INLINE,
  MARKDOWN_FIXTURE,
  EDGE_INPUTS,
  HEADING_BODIES,
  PAYLOAD_BODIES,
  PAYLOADS,
} from './blog-sanitize-fixtures'

/**
 * The shared blog sanitizer through its client entry (blog-sanitize.client.ts,
 * over this environment's global `window`, which is jsdom here). These tests check
 * policy and wiring; the page renders it only on client renders (BlogPostArticle).
 */

const MODES: readonly BlogSanitizeMode[] = ['full', 'inline']

/** Lists active or off-policy content in sanitized output, parsed as the page parses it. */
const activeContent = (html: string) =>
  activeIn(html, (doc) => new DOMParser().parseFromString(doc, 'text/html'))

const sanitize = (html: string, mode: BlogSanitizeMode) =>
  sanitizeBlogHtml(clientBlogPurifier(), html, mode)
const full = (html: string) => sanitize(html, 'full')

describe('blog sanitizer entry', () => {
  it('the client purifier is one instance over the window, created once', () => {
    expect(clientBlogPurifier()).toBe(clientBlogPurifier())
    expect(clientBlogPurifier().isSupported).toBe(true)
  })
})

describe('no payload survives the sanitizer, in either mode', () => {
  for (const mode of MODES) {
    for (const [name, payload] of Object.entries(PAYLOADS)) {
      it(`${mode}: ${name}`, () => {
        const out = sanitize(payload, mode)
        expect(activeContent(out), out).toEqual([])
      })
    }
  }

  it('the checker itself flags every payload before sanitizing (non-vacuous)', () => {
    for (const [name, payload] of Object.entries(PAYLOADS)) {
      if (name === 'comment hiding markup') continue // inert as served; only the raw check sees it
      expect(activeContent(payload).length, name).toBeGreaterThan(0)
    }
  })
})

describe('legitimate content survives byte-identically', () => {
  it('full keeps every allowed tag and attribute', () => {
    expect(sanitize(LEGIT_FULL, 'full')).toBe(LEGIT_FULL_SANITIZED)
    // Sanitized output is stable under a second pass (ids not prefixed twice).
    expect(sanitize(LEGIT_FULL_SANITIZED, 'full')).toBe(LEGIT_FULL_SANITIZED)
  })
  it('inline keeps every inline-allowed tag and attribute', () => {
    expect(sanitize(LEGIT_INLINE, 'inline')).toBe(LEGIT_INLINE)
  })
  it('inline drops only what only the full config allows', () => {
    expect(sanitize(LEGIT_FULL, 'inline')).toBe(LEGIT_INLINE + LEGIT_FULL_EXTRA_INLINE)
  })
  it('tabindex and role are kept only where the keep-hook allows', () => {
    const out = sanitize(
      '<p tabindex="0" role="region">a</p><pre tabindex="5">b</pre><div class="table-scroll" tabindex="0" role="region"><p>c</p></div>',
      'full'
    )
    expect(out).toBe('<p>a</p><pre>b</pre><div class="table-scroll"><p>c</p></div>')
  })
})

describe('id policy (slug check, then the user-content- prefix)', () => {
  it('keeps slug-shaped ids, prefixed, including ones that are properties of a document', () => {
    for (const id of ['pricing', 'q3-2026-results', 'a1', 'timeline', 'domain', 'all', 'fonts']) {
      expect(isSafeBlogId(id), id).toBe(true)
      expect(full(`<h2 id="${id}">x</h2>`)).toBe(`<h2 id="${BLOG_ID_PREFIX}${id}">x</h2>`)
    }
  })

  it('page-shell and slug-shaped runtime names are kept only under the prefix', () => {
    for (const id of [
      'related-posts-heading',
      'main-content',
      'mobile-menu',
      'next',
      'va',
      'gtag',
    ]) {
      expect(full(`<h2 id="${id}">x</h2>`), id).toBe(`<h2 id="${BLOG_ID_PREFIX}${id}">x</h2>`)
    }
  })

  it('drops __next_f and every other non-slug id, keeping the element', () => {
    expect(full('<h2 id="__next_f">x</h2>')).toBe('<h2>x</h2>')
    for (const id of [
      '__next_f',
      '__SENTRY__',
      '$RC',
      'TURBOPACK',
      'Intro',
      'a_b',
      'a--b',
      '-a',
      'a-',
      '',
    ]) {
      expect(isSafeBlogId(id), id).toBe(false)
      expect(full(`<p id="${id}">x</p>`), id).toBe('<p>x</p>')
    }
  })

  it('an already-prefixed id is kept as written, so a second pass is stable', () => {
    const once = full('<h2 id="pricing">x</h2>')
    expect(full(once)).toBe(once)
  })

  it('every kept id starts with the prefix, for every fixture', () => {
    const inputs = [...Object.values(PAYLOADS), LEGIT_FULL, ...EDGE_INPUTS]
    let kept = 0
    for (const input of inputs) {
      const doc = new DOMParser().parseFromString(sanitize(input, 'full'), 'text/html')
      for (const el of doc.body.querySelectorAll('[id]')) {
        kept += 1
        expect(el.id.startsWith(BLOG_ID_PREFIX), el.id).toBe(true)
      }
    }
    expect(kept).toBeGreaterThan(20)
  })

  it('inline mode prefixes ids like full', () => {
    expect(sanitize('<h2 id="pricing">x</h2>', 'inline')).toBe(
      '<h2 id="user-content-pricing">x</h2>'
    )
  })
})

describe('in-body references follow the prefix (scopeReferences)', () => {
  it('a fragment link is rewritten only when the body keeps that id', () => {
    expect(full('<a href="#pricing">a</a><h2 id="pricing">P</h2>')).toBe(
      '<a href="#user-content-pricing">a</a><h2 id="user-content-pricing">P</h2>'
    )
    // No such id in the body (or the id was dropped): left as written.
    for (const href of ['#main-content', '#missing', '#', '#Intro']) {
      expect(full(`<a href="${href}">a</a><h2 id="Intro">P</h2>`), href).toBe(
        `<a href="${href}">a</a><h2>P</h2>`
      )
    }
    // Already prefixed: left alone.
    expect(full('<a href="#user-content-x">a</a><p id="x">t</p>')).toBe(
      '<a href="#user-content-x">a</a><p id="user-content-x">t</p>'
    )
  })

  it('ARIA id references keep only in-body targets and are dropped otherwise', () => {
    expect(
      full(
        '<p id="note">n</p><h3 aria-describedby="note main-content" aria-owns="mobile-menu">x</h3>'
      )
    ).toBe('<p id="user-content-note">n</p><h3 aria-describedby="user-content-note">x</h3>')
    expect(full('<p aria-labelledby="related-posts-heading">x</p>')).toBe('<p>x</p>')
    // aria-label is text, not a reference: untouched.
    expect(full('<div class="table-scroll" aria-label="Table 1"><table></table></div>')).toBe(
      '<div class="table-scroll" aria-label="Table 1"><table></table></div>'
    )
  })
})

describe('class and style policy (restrictClasses, no style)', () => {
  it('keeps table-scroll on a div and language-* on code/pre, drops every other token', () => {
    expect(full('<div class="table-scroll fixed inset-0">x</div>')).toBe(
      '<div class="table-scroll">x</div>'
    )
    expect(
      full('<pre class="language-sql sr-only"><code class="z-50 language-sql">q</code></pre>')
    ).toBe('<pre class="language-sql"><code class="language-sql">q</code></pre>')
    expect(full('<p class="table-scroll">a</p><div class="language-js">b</div>')).toBe(
      '<p>a</p><div>b</div>'
    )
    expect(full('<div class="fixed inset-0 z-50"><a href="/x">x</a></div>')).toBe(
      '<div><a href="/x">x</a></div>'
    )
  })

  it('drops style in both modes', () => {
    for (const mode of MODES) {
      expect(sanitize('<p style="color: red">x</p>', mode)).toBe('<p>x</p>')
    }
  })
})

describe('target/rel policy (hardenTargetRel)', () => {
  const cases: [string, string][] = [
    [
      '<a target="w" href="https://e.example/">x</a>',
      '<a target="w" href="https://e.example/" rel="noopener noreferrer">x</a>',
    ],
    [
      '<a target="_blank" rel="opener" href="https://e.example/">x</a>',
      '<a target="_blank" rel="noopener noreferrer" href="https://e.example/">x</a>',
    ],
    [
      '<a target="_blank" rel="nofollow OPENER noopener" href="/x">x</a>',
      '<a target="_blank" rel="nofollow noopener noreferrer" href="/x">x</a>',
    ],
    // Already hardened (marked's external links): byte-identical.
    [
      '<a href="https://e.example/" target="_blank" rel="noopener noreferrer">x</a>',
      '<a href="https://e.example/" target="_blank" rel="noopener noreferrer">x</a>',
    ],
    // No target: rel is the author's.
    ['<a href="/x" rel="nofollow">x</a>', '<a href="/x" rel="nofollow">x</a>'],
  ]
  for (const mode of MODES) {
    it(`${mode}: every link with a target gets noopener noreferrer and never opener`, () => {
      for (const [input, expected] of cases) {
        expect(sanitize(input, mode), input).toBe(expected)
      }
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

/** The client render's pass over one part (BlogPostArticle). */
const clientPass = (part: BlogBodyPart): BlogBodyPart =>
  part.kind === 'html' ? { ...part, html: sanitize(part.html, part.mode) } : part

describe('renderBlogBody (server render path, no sanitizer) and the client pass', () => {
  it('markdown: every HTML part is the post-pass output; the client pass only reparses it', () => {
    const parts = renderBlogBody({
      content: MARKDOWN_FIXTURE,
      contentType: 'MARKDOWN',
      title: 'Something else',
    })
    const expected = addHeadingIds(markdownToHtml(MARKDOWN_FIXTURE)).split(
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
      expect(part.html).toBe(focusablePre(source))
      // The fixture's only stored class, `raw` on a pre, is the one change.
      expect(sanitize(part.html, part.mode)).toBe(
        reparse(focusablePre(source))
          .replace(' class="raw"', '')
          .replace('<h2 id="title-repeated">', '<h2 id="user-content-title-repeated">')
      )
    })
    const html = parts.map((p) => (p.kind === 'html' ? sanitize(p.html, p.mode) : '')).join('')
    expect(html).toContain(
      '<a href="https://example.com/a" target="_blank" rel="noopener noreferrer">link</a>'
    )
    expect(html).toContain('<a href="/blog/x">local</a>')
    expect(html).toContain('<img src="/images/chart.png" alt="Alt text">')
    expect(html).toContain(
      '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table>'
    )
    expect(html).toContain('<pre tabindex="0">raw block</pre>')
    expect(html).toContain('<h2 id="user-content-title-repeated">Title Repeated</h2>')
  })

  it('markdown: the leading title heading is dropped on the server render', () => {
    const parts = renderBlogBody({
      content: MARKDOWN_FIXTURE,
      contentType: 'MARKDOWN',
      title: 'Title Repeated',
    })
    const first = parts[0]
    expect(first?.kind === 'html' && first.html.trimStart().startsWith('<p>Intro')).toBe(true)
    expect(first?.kind === 'html' && first.html.includes('Title Repeated')).toBe(false)
  })

  it('HTML: one full-config part, with h1 demoted, tables wrapped and pre focusable', () => {
    const content =
      '<h1>Body title</h1><p id="a" style="color: red;">x <small>s</small></p>' +
      '<table><tr><td>1</td></tr></table><pre>p</pre><img src="/a.png" alt="a" width="1" height="2">' +
      '<script>alert(1)</script><a href="javascript:alert(1)" onclick="alert(1)">bad</a>'
    const parts = renderBlogBody({ content, contentType: 'HTML' })
    expect(parts).toEqual([
      {
        kind: 'html',
        mode: 'full',
        html:
          '<h2 id="body-title">Body title</h2><p id="a" style="color: red;">x <small>s</small></p>' +
          '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table><tr><td>1</td></tr></table></div>' +
          '<pre tabindex="0">p</pre><img src="/a.png" alt="a" width="1" height="2">' +
          '<script>alert(1)</script><a href="javascript:alert(1)" onclick="alert(1)">bad</a>',
      },
    ])
    expect(parts.map(clientPass)).toEqual([
      {
        kind: 'html',
        mode: 'full',
        html:
          '<h2 id="user-content-body-title">Body title</h2><p id="user-content-a">x <small>s</small></p>' +
          '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table><tbody><tr><td>1</td></tr></tbody></table></div>' +
          '<pre tabindex="0">p</pre><img src="/a.png" alt="a" width="1" height="2"><a>bad</a>',
      },
    ])
  })

  for (const contentType of ['MARKDOWN', 'HTML'] as const) {
    it(`${contentType}: the client pass removes the stored body's payloads from every part`, () => {
      const parts = renderBlogBody({ content: PAYLOAD_BODIES[contentType], contentType })
      expect(parts.some((p) => p.kind === 'html')).toBe(true)
      for (const part of parts.map(clientPass)) {
        if (part.kind === 'html') expect(activeContent(part.html), part.html).toEqual([])
      }
    })
  }
})

describe('a second pass over sanitized output stays safe (it is not always a fixed point)', () => {
  const inputs = [...Object.values(PAYLOADS), LEGIT_FULL, LEGIT_INLINE, ...EDGE_INPUTS]
  for (const mode of MODES) {
    it(`${mode}: the first and second pass leave nothing active`, () => {
      for (const input of inputs) {
        const once = sanitize(input, mode)
        expect(activeContent(once), input).toEqual([])
        expect(activeContent(sanitize(once, mode)), input).toEqual([])
      }
    })
  }

  it('an unwrapped forbidden element can leave nested anchors that a re-parse splits', () => {
    const once = full('<a href="/x">1<object><a href="/y">2</a></object></a>')
    expect(once).toBe('<a href="/x">1<a href="/y">2</a></a>')
    expect(full(once)).toBe('<a href="/x">1</a><a href="/y">2</a>')
  })
})

describe('generated heading ids', () => {
  const htmlOf = (parts: BlogBodyPart[], sanitizeFn: (h: string, m: BlogSanitizeMode) => string) =>
    parts.flatMap((p) => (p.kind === 'html' ? [sanitizeFn(p.html, p.mode)] : [])).join('')

  it('MARKDOWN: every H2 is served as user-content-<slug>', () => {
    const parts = renderBlogBody({
      content: HEADING_BODIES.MARKDOWN,
      contentType: 'MARKDOWN',
      title: 'Doc title',
    })
    const out = htmlOf(parts, sanitize)
    for (const id of ['faq', 'faq-2', 'pricing-plans', 'why-it-matters', 'section']) {
      expect(out, id).toContain(`id="user-content-${id}"`)
    }
    expect(out).toContain('href="#user-content-pricing-plans"')
    const fence = parts.find((p) => p.kind === 'code')
    expect(fence && fence.kind === 'code' ? fence.code : '').toContain('## not a heading')
    expect(out).not.toContain('not-a-heading')
  })

  it('HTML: stored ids kept, unsafe ones replaced, h1 demoted and slugged', () => {
    const out = htmlOf(
      renderBlogBody({ content: HEADING_BODIES.HTML, contentType: 'HTML' }),
      sanitize
    )
    for (const id of ['doc-title', 'kept', 'bad-id', 'kept-2']) {
      expect(out, id).toContain(`id="user-content-${id}"`)
    }
    expect(out).not.toContain('__next_f')
  })
})
