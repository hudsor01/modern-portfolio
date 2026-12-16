import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { marked } from 'marked'
import { describe, it, expect } from 'vitest'
import { tableScrollOpen } from '@/lib/table-scroll'
import { EDGE_INPUTS } from './blog-sanitize-fixtures'
import { renderBlogBody } from '@/lib/blog-body'
import { markdownToHtml, decodeHtmlEntities, stripLeadingTitleHeading } from '@/lib/markdown'

describe('markdownToHtml', () => {
  it('demotes headings one level so body markdown never emits an <h1>', () => {
    const html = markdownToHtml('# Title\n\n## Sub\n\n### Deep')
    expect(html).not.toMatch(/<h1[ >]/)
    expect(html).toContain('<h2>Title</h2>')
    expect(html).toContain('<h3>Sub</h3>')
    expect(html).toContain('<h4>Deep</h4>')
  })

  it('renders bold, italic, and inline code', () => {
    const html = markdownToHtml('**b** _i_ `c`')
    expect(html).toContain('<strong>b</strong>')
    expect(html).toContain('<em>i</em>')
    expect(html).toContain('<code>c</code>')
  })

  it('renders images (the old parser never did — the link pass consumed them)', () => {
    const html = markdownToHtml('![a cat](https://x.test/cat.png)')
    expect(html).toContain('<img')
    expect(html).toContain('src="https://x.test/cat.png"')
    expect(html).toContain('alt="a cat"')
  })

  it('adds target/rel to external links but not relative ones', () => {
    const external = markdownToHtml('[ext](https://x.test/a)')
    expect(external).toContain('href="https://x.test/a"')
    expect(external).toContain('target="_blank"')
    expect(external).toContain('rel="noopener noreferrer"')

    const relative = markdownToHtml('[home](/about)')
    expect(relative).toContain('href="/about"')
    expect(relative).not.toContain('target="_blank"')
  })

  it('preserves relative URLs (old parser turned / into &#x2F; and dropped them)', () => {
    const html = markdownToHtml('[home](/blog/x)')
    expect(html).toContain('href="/blog/x"')
  })

  it('emits fenced code as <pre><code class="language-…"> with escaped body', () => {
    const html = markdownToHtml('```js\nconst x = 1 < 2 && "hi";\n```')
    expect(html).toContain('<pre><code class="language-js">')
    expect(html).toContain('&lt;') // body is HTML-escaped, not raw
    expect(html).toContain('&amp;&amp;')
  })

  it('does not double-escape URLs (regression from the old whole-doc escape)', () => {
    const html = markdownToHtml('[x](https://a.test/b?c=1&d=2)')
    // single escape at most — never the &amp;amp; / &amp;#x2F; double-escape
    expect(html).not.toContain('&amp;amp;')
    expect(html).not.toContain('&#x2F;')
  })
})

describe('decodeHtmlEntities', () => {
  it('reverses the five entities marked escapes in code', () => {
    expect(decodeHtmlEntities('&lt;a&gt; &amp; &quot;x&quot; &#39;y&#39;')).toBe(`<a> & "x" 'y'`)
  })

  it('decodes &amp; last so it does not re-introduce other entities', () => {
    // "&amp;lt;" must decode to the literal "&lt;", not to "<"
    expect(decodeHtmlEntities('&amp;lt;')).toBe('&lt;')
  })
})

describe('stripLeadingTitleHeading (B-3)', () => {
  const title = 'Salesloft Admin Basics: Settings and Data Hygiene'

  it('drops an opening heading that repeats the title', () => {
    const html = markdownToHtml(`# ${title}\n\nFirst paragraph.\n\n## Next`)
    const out = stripLeadingTitleHeading(html, title)
    expect(out).not.toContain(title)
    expect(out).toContain('First paragraph.')
    // Sections were h3 under the dropped title; they now sit directly under the page h1.
    expect(out).toContain('<h2>Next</h2>')
    expect(out).not.toMatch(/<h3/)
  })

  it('keeps relative heading levels when promoting', () => {
    const html = markdownToHtml(`# ${title}\n\n## A\n\n### B`)
    const out = stripLeadingTitleHeading(html, title)
    expect(out).toContain('<h2>A</h2>')
    expect(out).toContain('<h3>B</h3>')
  })

  it('demotes a later h1 and still promotes an opening h3 so order never skips', () => {
    const html = `<h1>${title}</h1><p>Intro</p><h3>First</h3><p>x</p><h4>Sub</h4><h1>Later</h1><p>y</p>`
    const out = stripLeadingTitleHeading(html, title)
    expect(out).not.toMatch(/<h1/i)
    expect(out).not.toMatch(/<\/h1/i)
    const levels = [...out.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]))
    expect(levels).toEqual([2, 3, 2])
    // After the page h1, no heading may jump more than one level deeper than the one before.
    let prev = 1
    for (const level of levels) {
      expect(level - prev).toBeLessThanOrEqual(1)
      prev = level
    }
  })

  it('never promotes a heading above h2, even when a later heading is shallower', () => {
    const html = `<h2>${title}</h2><h4>A</h4><h3>B</h3><h2>C</h2>`
    const out = stripLeadingTitleHeading(html, title)
    expect([...out.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]))).toEqual([2, 2, 2])
  })

  it('matches through emphasis, curly quotes and case', () => {
    const html = markdownToHtml('## **It\u2019s Here**\n\nBody')
    expect(stripLeadingTitleHeading(html, "it's here")).not.toContain('Here')
  })

  // v1.8 integration check: the title is markdown, so it is read by the InlineMarkdown parser
  // before comparing (an escaped marker is a literal character, a code span is its text).
  it.each([
    ['Use \\*literal\\* stars', '# Use \\*literal\\* stars'],
    ['Fix `A*B` totals', '# Fix `A*B` totals'],
    ['Use Stage__c', '# Use Stage__c'],
    ['**Bold** move', '# Bold move'],
  ])('drops a body heading that repeats the title %j', (t, heading) => {
    const html = markdownToHtml(`${heading}\n\nBody text`)
    expect(stripLeadingTitleHeading(html, t)).not.toMatch(/<h[1-3]/)
  })

  it('keeps an opening heading that is not the title, and a repeated title further down', () => {
    const other = markdownToHtml('## The Foundation\n\nBody')
    expect(stripLeadingTitleHeading(other, title)).toBe(other)
    const later = markdownToHtml(`Intro\n\n## ${title}`)
    expect(stripLeadingTitleHeading(later, title)).toBe(later)
  })
})

describe('markdownToHtml table scrolling (25.1)', () => {
  const table = '| a | b |\n|---|---|\n| 1 | 2 |'

  it('wraps a table in the focusable scroll region from table-scroll.ts', () => {
    const html = markdownToHtml(table)
    expect(html).toContain(`${tableScrollOpen(1)}<table>`)
    expect(html).toContain('</table></div>')
  })

  it('labels tables in document order', () => {
    const html = markdownToHtml(`${table}\n\ntext\n\n${table}`)
    expect(html).toContain('aria-label="Table 1"')
    expect(html).toContain('aria-label="Table 2"')
  })

  it('imports the wrapper from ./table-scroll', () => {
    const src = readFileSync(join(__dirname, '..', 'markdown.ts'), 'utf8')
    expect(src).toContain("from './table-scroll'")
  })
})

describe('blank table header cells', () => {
  const body = '\n|---|---:|\n| Row | 1 |'
  const blanks: Record<string, string> = {
    empty: '|   | Rate |',
    spaces: '|     | Rate |',
    nbsp: '| \u00A0 | Rate |',
    'nbsp entity': '| &nbsp; | Rate |',
    'decimal entity': '| &#160; | Rate |',
    'hex entity': '| &#xA0; | Rate |',
    comment: '| <!-- --> | Rate |',
    'text comment': '| <!-- corner --> | Rate |',
    br: '| <br> | Rate |',
    'self-closing br': '| <br/> | Rate |',
    'spaced self-closing BR': '| <BR /> | Rate |',
    'comment, space and br': '| <!-- a --> <br> | Rate |',
    'zero-width space': '| ​ | Rate |',
    'zero-width space entity': '| &#8203; | Rate |',
    'BOM entity': '| &#xFEFF; | Rate |',
    'word joiner': '| ⁠ | Rate |',
    'word joiner entity': '| &#x2060; | Rate |',
    'zero-width and nbsp entities': '| &#8203;&nbsp;&#xFEFF; | Rate |',
  }

  for (const [name, head] of Object.entries(blanks)) {
    it(`renders a ${name} header cell as td`, () => {
      const html = markdownToHtml(head + body)
      expect(html).toContain('<td></td>')
      expect(html).not.toContain('<th></th>')
      expect(html).not.toContain('<th>&nbsp;</th>')
      expect(html).toContain('<th align="right">Rate</th>')
    })
  }

  it('keeps align on a blank header cell', () => {
    const html = markdownToHtml('|   | Rate |\n|--:|---|\n| 1 | 2 |')
    expect(html).toContain('<td align="right"></td>')
  })

  it('leaves nbsp mixed with text as a th', () => {
    expect(markdownToHtml(`| &nbsp;x | Rate |${body}`)).toContain('<th>&nbsp;x</th>')
  })

  it('leaves a comment or br next to text, or other inline html, as a th', () => {
    expect(markdownToHtml(`| <!-- x -->Stage | Rate |${body}`)).toContain(
      '<th><!-- x -->Stage</th>'
    )
    expect(markdownToHtml(`| Stage<br>Name | Rate |${body}`)).toContain('<th>Stage<br>Name</th>')
    expect(markdownToHtml(`| <br clear="all"> | Rate |${body}`)).toContain(
      '<th><br clear="all"></th>'
    )
    expect(markdownToHtml(`| <span></span> | Rate |${body}`)).toContain('<th><span></span></th>')
    expect(markdownToHtml(`| &#8203;x | Rate |${body}`)).toMatch(/<th>(?:&#8203;|​)x<\/th>/)
  })

  it('keeps an escaped entity as literal header text in a th', () => {
    const html = markdownToHtml(`| \\&nbsp; | Rate |${body}`)
    expect(html).toContain('<th>&amp;nbsp;</th>')
    expect(html).not.toContain('<td></td>')
    // The same text the default renderer emits.
    const plain = marked.parse(`| \\&nbsp; | Rate |${body}`, { gfm: true, breaks: true }) as string
    expect(plain).toContain('<th>&amp;nbsp;</th>')
  })

  it('leaves an image-only or inline-html header as a th', () => {
    const img = markdownToHtml(`| ![a](https://x.test/a.png) | Rate |${body}`)
    expect(img).toMatch(/<th><img/)
    const inline = markdownToHtml(`| <b>x</b> | Rate |${body}`)
    expect(inline).toContain('<th><b>x</b></th>')
  })

  it('keeps empty body cells as td', () => {
    const html = markdownToHtml('| A | B |\n|---|---|\n|  | 1 |')
    expect(html).toContain('<td></td>')
    expect(html).toContain('<th>A</th>')
  })

  it('leaves the global marked untouched', () => {
    const html = marked.parse(`|   | Rate |${body}`, { gfm: true, breaks: true }) as string
    expect(html).toContain('<th></th>')
  })

  it('renderBlogBody output has no empty header cell', () => {
    const parts = renderBlogBody({ content: `|   | Rate |${body}`, contentType: 'MARKDOWN' })
    const joined = JSON.stringify(parts)
    expect(joined).toContain('<td></td>')
    expect(joined).not.toMatch(/<th[^>]*>\s*(?:&nbsp;|&#160;|&#xA0;|\u00A0)?\s*<\/th>/i)
  })
})

describe('corner-less table parity fixtures', () => {
  const CORNERLESS_TABLE_MD = '|   | Rate |\n|---|---:|\n| Row | 1 |'
  const CORNERLESS_NBSP_MD = '| &nbsp; | Q1 | Q2 |\n|:--|--|--|\n| Leads | 4 | 5 |'

  it('keeps EDGE_INPUTS equal to the real renderer output', () => {
    expect(EDGE_INPUTS).toContain(markdownToHtml(CORNERLESS_TABLE_MD))
    expect(EDGE_INPUTS).toContain(markdownToHtml(CORNERLESS_NBSP_MD))
  })

  it.each(['<!-- -->', '<BR />', '&#8203;', '⁠'])(
    'renders a %j corner to the fixture already in EDGE_INPUTS (no new parity case needed)',
    (corner) => {
      expect(EDGE_INPUTS).toContain(
        markdownToHtml(CORNERLESS_TABLE_MD.replace('   ', ` ${corner} `))
      )
    }
  )
})
