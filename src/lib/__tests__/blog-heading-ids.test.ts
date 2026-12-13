import { parseFragment } from 'parse5'
import { describe, expect, it } from 'vitest'
import { addHeadingIds } from '../blog-heading-ids'
import { BLOG_ID_PREFIX, isSafeBlogId } from '../blog-sanitize-policy'

const idsOf = (html: string): string[] =>
  [...html.matchAll(/<h2\b[^>]*?\sid="([^"]*)"/gi)].map((m) => m[1] as string)

describe('addHeadingIds', () => {
  it('parse5 reports exact start-tag and attribute offsets (assumption A1)', () => {
    const html = '<p>a</p><h2 class="x">T</h2>'
    const frag = parseFragment(html, { sourceCodeLocationInfo: true, scriptingEnabled: false })
    const h2 = frag.childNodes[1] as unknown as {
      sourceCodeLocation: {
        startTag: { startOffset: number; endOffset: number }
        attrs: Record<string, unknown>
      }
    }
    const { startTag, attrs } = h2.sourceCodeLocation
    expect(html.slice(startTag.startOffset, startTag.endOffset)).toBe('<h2 class="x">')
    expect(Object.keys(attrs)).toEqual(['class'])
  })

  it('slugs decoded text and keeps source bytes', () => {
    expect(addHeadingIds('<h2>Pricing &amp; Plans</h2>')).toBe(
      '<h2 id="pricing-plans">Pricing &amp; Plans</h2>'
    )
  })

  it('uses nested text and folds accents', () => {
    expect(idsOf(addHeadingIds('<h2><strong>Why</strong> it <em>matters</em></h2>'))).toEqual([
      'why-it-matters',
    ])
    expect(idsOf(addHeadingIds('<h2>Café Résumé</h2>'))).toEqual(['cafe-resume'])
  })

  it('falls back to section for text with no [a-z0-9]', () => {
    expect(idsOf(addHeadingIds('<h2>???</h2><h2>😀</h2><h2>日本語</h2>'))).toEqual([
      'section',
      'section-2',
      'section-3',
    ])
  })

  it('dedupes until free', () => {
    expect(idsOf(addHeadingIds('<h2>FAQ</h2><h2>FAQ</h2><h2>FAQ</h2>'))).toEqual([
      'faq',
      'faq-2',
      'faq-3',
    ])
    expect(idsOf(addHeadingIds('<h2>X</h2><h2>X 2</h2><h2>X</h2>'))).toEqual(['x', 'x-2', 'x-3'])
  })

  it('caps long slugs without a trailing hyphen', () => {
    const out = idsOf(addHeadingIds(`<h2>${'abcdefghi '.repeat(20)}</h2>`))[0] as string
    expect(out.length).toBeLessThanOrEqual(80)
    expect(out.endsWith('-')).toBe(false)
  })

  it('never generates a slug starting with the prefix', () => {
    expect(idsOf(addHeadingIds('<h2>User content intro</h2>'))).toEqual([
      'section-user-content-intro',
    ])
  })

  it('keeps and reserves stored safe ids', () => {
    expect(addHeadingIds('<h2 id="pricing">A</h2><h2>Pricing</h2>')).toBe(
      '<h2 id="pricing">A</h2><h2 id="pricing-2">Pricing</h2>'
    )
    expect(addHeadingIds('<p id="faq">x</p><h2>FAQ</h2>')).toBe(
      '<p id="faq">x</p><h2 id="faq-2">FAQ</h2>'
    )
  })

  it('keeps prefixed ids as written and reserves the bare slug', () => {
    expect(addHeadingIds('<h2 id="user-content-intro">A</h2><h2>Intro</h2>')).toBe(
      '<h2 id="user-content-intro">A</h2><h2 id="intro-2">Intro</h2>'
    )
  })

  it('replaces unsafe stored ids with exactly one id attribute', () => {
    const out = addHeadingIds('<h2 id="__next_f">Bad</h2><h2 id="Bad Id">Worse</h2>')
    expect(out).toBe('<h2 id="bad">Bad</h2><h2 id="worse">Worse</h2>')
  })

  it('gives a repeated stored id to the first only', () => {
    expect(addHeadingIds('<h2 id="a">One</h2><h2 id="a">Two</h2>')).toBe(
      '<h2 id="a">One</h2><h2 id="two">Two</h2>'
    )
  })

  it('handles upper-case tags with attributes, ignores other levels', () => {
    expect(addHeadingIds('<H2 class="x">T</H2>')).toBe('<H2 id="t" class="x">T</H2>')
    const other = '<h1>A</h1><h3>B</h3>'
    expect(addHeadingIds(other)).toBe(other)
  })

  it('returns the input unchanged without h2 and ignores escaped text', () => {
    const none = '<p>x</p>'
    expect(addHeadingIds(none)).toBe(none)
    const esc = '<pre><code>&lt;h2&gt;not a heading&lt;/h2&gt;</code></pre>'
    expect(addHeadingIds(esc)).toBe(esc)
  })

  it('survives 12000 nested divs', () => {
    const html = `${'<div>'.repeat(12_000)}<h2>Deep</h2>`
    expect(idsOf(addHeadingIds(html))).toEqual(['deep'])
  })

  it('only inserts id attributes (byte preservation) and every id is safe', () => {
    const html =
      '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table><tr><td>1</td></tr></table></div>' +
      '<h2>First &amp; Best</h2><pre tabindex="0"><code>x</code></pre><p><a href="#a">l</a></p><h2 class="c">Second</h2>'
    const out = addHeadingIds(html)
    expect(out.replace(/ id="[^"]*"/g, '')).toBe(html)
    const ids = idsOf(out)
    expect(ids).toHaveLength(2)
    for (const id of ids) {
      expect(isSafeBlogId(id)).toBe(true)
      expect(id.startsWith(BLOG_ID_PREFIX)).toBe(false)
    }
  })
  it('de-duplicates 50,000 identical headings in linear time', () => {
    const start = performance.now()
    const out = addHeadingIds('<h2>FAQ</h2>'.repeat(50_000))
    const elapsed = performance.now() - start
    const ids = idsOf(out)
    expect(ids).toHaveLength(50_000)
    expect(ids.slice(0, 3)).toEqual(['faq', 'faq-2', 'faq-3'])
    expect(ids.at(-1)).toBe('faq-50000')
    expect(new Set(ids).size).toBe(50_000)
    expect(elapsed).toBeLessThan(5_000)
  })

  it('de-duplicates 50,000 empty headings in linear time', () => {
    const start = performance.now()
    const ids = idsOf(addHeadingIds('<h2></h2>'.repeat(50_000)))
    const elapsed = performance.now() - start
    expect(ids.slice(0, 3)).toEqual(['section', 'section-2', 'section-3'])
    expect(new Set(ids).size).toBe(50_000)
    expect(elapsed).toBeLessThan(5_000)
  })

  it('skips suffixes already reserved by stored ids, in order', () => {
    const html = '<p id="faq-2"></p><h2>FAQ</h2><h2>FAQ</h2><h2>FAQ</h2>'
    expect(idsOf(addHeadingIds(html))).toEqual(['faq', 'faq-3', 'faq-4'])
  })

  it('reserves a prefixed stored id held by a non-h2 element', () => {
    const html = '<div id="user-content-x"></div><h2>X</h2>'
    expect(idsOf(addHeadingIds(html))).toEqual(['x-2'])
  })

  it('keeps a prefixed stored id on an h2 when free', () => {
    const html = '<h2 id="user-content-x">Other</h2>'
    expect(addHeadingIds(html)).toBe(html)
  })

  it('leaves an unterminated start tag byte-identical', () => {
    const html = '<h2>A</h2><h2 '
    const out = addHeadingIds(html)
    expect(out.startsWith('<h2 id="a">A</h2>')).toBe(true)
    expect(out.replace(/ id="[^"]*"/g, '')).toBe(html)
  })

  it('splices at correct offsets with CRLF input', () => {
    const html = '<p>a\r\nb</p>\r\n<h2>One</h2>\r\n<h2\r\nclass="c">Two</h2>\r\n'
    const out = addHeadingIds(html)
    expect(idsOf(out)).toEqual(['one', 'two'])
    expect(out.replace(/ id="[^"]*"/g, '')).toBe(html)
  })
})
