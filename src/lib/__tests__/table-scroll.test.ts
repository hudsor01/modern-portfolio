import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import {
  focusablePre,
  tableScrollLabel,
  tableScrollOpen,
  wrapTables,
  TABLE_SCROLL_CLOSE,
} from '../table-scroll'

/**
 * Parse `body` the way a browser parses the server document: inside the article
 * column, inside the React part div, followed by the sidebar. Corrupt output
 * (a wrapper that never closes, a stray `</div>`) moves `aside` or `#after`.
 */
function page(body: string): Document {
  return new DOMParser().parseFromString(
    `<!doctype html><html><body><main><article><div class="blog-content"><div id="part">${body}</div></div></article><aside id="sidebar">side</aside></main></body></html>`,
    'text/html'
  )
}

function part(doc: Document): Element {
  const el = doc.getElementById('part')
  if (!el) throw new Error('part div missing')
  return el
}

/** The page keeps its shape: the part div sits directly in .blog-content, the sidebar outside. */
function expectIntact(doc: Document): void {
  const content = doc.querySelector('.blog-content')
  expect(content?.children).toHaveLength(1)
  expect(content?.firstElementChild?.id).toBe('part')
  const aside = doc.getElementById('sidebar')
  expect(aside?.parentElement?.tagName).toBe('MAIN')
  expect(content?.contains(aside)).toBe(false)
}

function wrappers(doc: Document): Element[] {
  return Array.from(doc.querySelectorAll('.table-scroll'))
}

describe('table-scroll contract', () => {
  it('builds the exact wrapper markup', () => {
    expect(tableScrollOpen(2)).toBe(
      '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 2">'
    )
    expect(tableScrollLabel(3)).toBe('Table 3')
    expect(TABLE_SCROLL_CLOSE).toBe('</div>')
  })

  it('has no import statements', () => {
    const src = readFileSync(join(__dirname, '..', 'table-scroll.ts'), 'utf8')
    expect(/^\s*import\s/m.test(src)).toBe(false)
  })
})

describe('focusablePre', () => {
  it('adds tabindex to every pre start tag, keeping attributes and the tag text', () => {
    const out = focusablePre('<pre>a</pre><PRE class="x">b</PRE>')
    expect(out).toBe('<pre tabindex="0">a</pre><PRE tabindex="0" class="x">b</PRE>')
    const pres = part(page(out)).querySelectorAll('pre')
    expect(Array.from(pres, (p) => p.getAttribute('tabindex'))).toEqual(['0', '0'])
    expect(pres[1]?.getAttribute('class')).toBe('x')
  })

  it('keeps an existing tabindex in any case or form, and leaves preview and p untouched', () => {
    for (const tag of [
      '<pre tabindex="0">',
      '<pre tabindex="-1">',
      '<pre TABINDEX=2>',
      '<pre tabindex>',
      "<pre class='a' tabIndex='3'>",
    ]) {
      expect(focusablePre(`${tag}a</pre>`)).toBe(`${tag}a</pre>`)
    }
    expect(focusablePre('<preview>x</preview><p>y</p>')).toBe('<preview>x</preview><p>y</p>')
  })

  it('never edits pre text inside attribute values', () => {
    const input = '<a href="/x" title="<pre>">t</a><span data-x=\'<pre class="y">\'>s</span>'
    const out = focusablePre(input)
    expect(out).toBe(input)
    const doc = page(out)
    expectIntact(doc)
    expect(doc.querySelector('a')?.getAttribute('title')).toBe('<pre>')
    expect(doc.querySelector('span')?.getAttribute('data-x')).toBe('<pre class="y">')
    expect(doc.querySelector('pre')).toBeNull()
  })

  it('never edits pre inside a comment, script, style, textarea or title', () => {
    const input =
      '<!-- <pre>c</pre> --><script>var s = "<pre>"</script><style>/* <pre> */</style>' +
      '<textarea><pre>t</pre></textarea><title><pre></title>'
    const out = focusablePre(input)
    expect(out).toBe(input)
    const doc = page(out)
    expect(doc.querySelector('textarea')?.value).toBe('<pre>t</pre>')
    expect(doc.querySelectorAll('pre')).toHaveLength(0)
  })

  it('edits a real pre that follows raw-text content', () => {
    const out = focusablePre('<textarea></textarea x><pre>a</pre>')
    expect(out).toBe('<textarea></textarea x><pre tabindex="0">a</pre>')
  })

  it('is idempotent', () => {
    const once = focusablePre('<pre>a</pre><pre class="x">b</pre>')
    expect(focusablePre(once)).toBe(once)
  })
})

describe('wrapTables', () => {
  const two =
    '<table><tr><td>1</td></tr></table><p>m</p><table class="x"><tr><td>2</td></tr></table>'

  it('wraps tables with attributes, numbered in order', () => {
    const out = wrapTables(two)
    expect(out).toBe(
      `${tableScrollOpen(1)}<table><tr><td>1</td></tr></table>${TABLE_SCROLL_CLOSE}<p>m</p>` +
        `${tableScrollOpen(2)}<table class="x"><tr><td>2</td></tr></table>${TABLE_SCROLL_CLOSE}`
    )
    const doc = page(out)
    expectIntact(doc)
    const w = wrappers(doc)
    expect(w.map((el) => el.getAttribute('aria-label'))).toEqual(['Table 1', 'Table 2'])
    for (const el of w) {
      expect(el.parentElement?.id).toBe('part')
      expect(el.children).toHaveLength(1)
      expect(el.firstElementChild?.tagName).toBe('TABLE')
    }
  })

  it('numbers from 1 on every call', () => {
    expect(wrapTables('<table></table>')).toContain(tableScrollOpen(1))
    expect(wrapTables('<table></table>')).toContain(tableScrollOpen(1))
  })

  it('wraps a nested table once; the inner table and the content after stay put', () => {
    const input =
      '<table><tr><td><table><tr><td>in</td></tr></table></td></tr></table><p id="after">after</p>'
    const doc = page(wrapTables(input))
    expectIntact(doc)
    const w = wrappers(doc)
    expect(w).toHaveLength(1)
    const outer = w[0]?.firstElementChild
    expect(outer?.tagName).toBe('TABLE')
    expect(w[0]?.children).toHaveLength(1)
    expect(outer?.querySelector('td table td')?.textContent).toBe('in')
    expect(outer?.querySelector('table')?.parentElement?.tagName).toBe('TD')
    const after = doc.getElementById('after')
    expect(after?.parentElement?.id).toBe('part')
    expect(w[0]?.contains(after)).toBe(false)
  })

  it('leaves a table inside a comment alone and emits no stray closing div', () => {
    const input = '<!-- <table> --><p id="a">a</p><table><tr><td>x</td></tr></table><p id="b">b</p>'
    const out = wrapTables(input)
    expect(out.startsWith('<!-- <table> --><p id="a">a</p>')).toBe(true)
    expect(out.match(/<\/div>/g)).toHaveLength(1)
    const doc = page(out)
    expectIntact(doc)
    expect(wrappers(doc)).toHaveLength(1)
    expect(doc.getElementById('b')?.parentElement?.id).toBe('part')
    const comment = Array.from(part(doc).childNodes).find((c) => c.nodeType === 8)
    expect(comment?.textContent).toBe(' <table> ')
  })

  it('leaves table text inside attribute values intact', () => {
    const input =
      '<a href="/x" title="see <table> and </table>">t</a><img alt=\'<table>\' src="/i.png"><p data-x=<table>y</p>'
    const out = wrapTables(input)
    expect(out).toBe(input)
    const doc = page(out)
    expectIntact(doc)
    expect(doc.querySelector('a')?.getAttribute('title')).toBe('see <table> and </table>')
    expect(doc.querySelector('img')?.getAttribute('alt')).toBe('<table>')
    expect(doc.querySelector('p')?.getAttribute('data-x')).toBe('<table')
    expect(wrappers(doc)).toHaveLength(0)
  })

  it('leaves tables inside script, style, textarea and title alone', () => {
    const input =
      '<script>"<table></table>"</script><style>/*<table>*/</style>' +
      '<textarea><table></table></textarea><title></table></title>'
    expect(wrapTables(input)).toBe(input)
  })

  it('treats escaped table text as text', () => {
    const input = '<p>&lt;table&gt; is a tag</p>'
    expect(wrapTables(input)).toBe(input)
  })

  it('recognises uppercase and mixed-case tags', () => {
    const doc = page(wrapTables('<TABLE><TR><TD>1</TD></TR></Table><p id="after">a</p>'))
    expectIntact(doc)
    expect(wrappers(doc)).toHaveLength(1)
    expect(wrappers(doc)[0]?.contains(doc.getElementById('after'))).toBe(false)
  })

  it('leaves an unclosed outermost table unwrapped', () => {
    const input = '<table><tr><td>x</td></tr><p>tail'
    expect(wrapTables(input)).toBe(input)
    const nested = '<table><tr><td><table></table></td></tr>'
    expect(wrapTables(nested)).toBe(nested)
  })

  it('ignores a stray closing table tag before a real table', () => {
    const doc = page(wrapTables('</table><table><tr><td>x</td></tr></table><p id="after">a</p>'))
    expectIntact(doc)
    expect(wrappers(doc)).toHaveLength(1)
    expect(doc.getElementById('after')?.parentElement?.id).toBe('part')
  })

  it('removes a stored table-scroll class token, keeping the other tokens', () => {
    expect(wrapTables('<div class="x table-scroll">a</div>')).toBe('<div class="x">a</div>')
    expect(wrapTables("<div class='table-scroll  y' id=d>a</div>")).toBe(
      "<div class='y' id=d>a</div>"
    )
    expect(wrapTables('<DIV CLASS=table-scroll>a</DIV>')).toBe('<DIV >a</DIV>')
    expect(wrapTables('<div id="d" class="table-scroll">a</div>')).toBe('<div id="d" >a</div>')
    expect(wrapTables('<div class="table&#45;scroll z">a</div>')).toBe('<div class="z">a</div>')
    expect(wrapTables('<div class="a&#32;table-scroll">a</div>')).toBe('<div class="a">a</div>')
    expect(wrapTables('<div class="table-scrolling">a</div>')).toBe(
      '<div class="table-scrolling">a</div>'
    )
  })

  it('keeps the tag intact when the stripped class is glued to the next attribute', () => {
    const cases: [string, string][] = [
      ['<div class="table-scroll"id="x">in</div><p id="after">after</p>', '<div id="x">'],
      ['<span class=\'table-scroll\'title=t>s</span><p id="after">after</p>', '<span title=t>'],
      [
        '<div id="a"class="table-scroll"title="t">in</div><p id="after">after</p>',
        '<div id="a"title="t">',
      ],
      [
        '<div class="x table-scroll"id="y">in</div><p id="after">after</p>',
        '<div class="x"id="y">',
      ],
      [
        '<div class=\'table-scroll y\'data-k=v>in</div><p id="after">after</p>',
        "<div class='y'data-k=v>",
      ],
    ]
    for (const [input, tag] of cases) {
      const out = wrapTables(input)
      expect(out.startsWith(tag)).toBe(true)
      const doc = page(out)
      expectIntact(doc)
      const el = part(doc).firstElementChild
      const original = page(input).getElementById('part')?.firstElementChild
      expect(el?.tagName).toBe(original?.tagName)
      expect(el?.textContent).toBe(original?.textContent)
      const attrs = (e: Element | null | undefined) =>
        Array.from(e?.attributes ?? [])
          .filter((a) => a.name !== 'class')
          .map((a) => `${a.name}=${a.value}`)
      expect(attrs(el)).toEqual(attrs(original))
      expect(el?.classList.contains('table-scroll')).toBe(false)
      expect(doc.getElementById('after')?.parentElement?.id).toBe('part')
    }
  })

  it('decodes class references in place', () => {
    expect(wrapTables('<div class="a&Tab;table-scroll&NewLine;b">x</div>')).toBe(
      '<div class="a b">x</div>'
    )
    expect(wrapTables('<div class="&amp;table-scroll &#x74;able-scroll">x</div>')).toBe(
      '<div class="&amp;table-scroll">x</div>'
    )
    const amps = '&'.repeat(10_000)
    expect(wrapTables(`<div class="${amps} table-scroll">x</div>`)).toBe(
      `<div class="${amps}">x</div>`
    )
  })

  it('only generated wrappers carry the class, so labels stay unique', () => {
    const input =
      '<div class="x table-scroll" tabindex="0" role="region" aria-label="Table 2"><table><tr><td>1</td></tr></table></div>' +
      '<div class="table-scroll">loose</div>' +
      '<table><tr><td>2</td></tr></table>'
    const doc = page(wrapTables(input))
    expectIntact(doc)
    const w = wrappers(doc)
    expect(w.map((el) => el.getAttribute('aria-label'))).toEqual(['Table 1', 'Table 2'])
    for (const el of w) {
      expect(el.getAttribute('class')).toBe('table-scroll')
      expect(el.firstElementChild?.tagName).toBe('TABLE')
    }
    const stored = part(doc).firstElementChild
    expect(stored?.getAttribute('class')).toBe('x')
    expect(stored?.firstElementChild).toBe(w[0])
  })

  describe('foreign content (svg, math)', () => {
    const ROW = '<tr><td>x</td></tr>'

    it('reads svg style as markup: a stored region inside it loses its class', () => {
      const input =
        '<svg><style><div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><p>fake</p></div></style></svg>' +
        `<table>${ROW}</table><p id="after">a</p>`
      const out = wrapTables(input)
      expect(out).toContain('<div  tabindex="0" role="region" aria-label="Table 1"><p>fake</p>')
      const doc = page(out)
      expectIntact(doc)
      const w = wrappers(doc)
      expect(w.map((el) => el.getAttribute('aria-label'))).toEqual(['Table 1'])
      expect(w[0]?.firstElementChild?.tagName).toBe('TABLE')
      expect(doc.getElementById('after')?.parentElement?.id).toBe('part')
    })

    it('wraps a table that breaks out of svg style', () => {
      const input = `<svg><style><table>${ROW}</table></style></svg><p id="after">a</p>`
      const out = wrapTables(input)
      expect(out).toBe(
        `<svg><style>${tableScrollOpen(1)}<table>${ROW}</table>${TABLE_SCROLL_CLOSE}</style></svg><p id="after">a</p>`
      )
      const doc = page(out)
      expectIntact(doc)
      const w = wrappers(doc)
      expect(w).toHaveLength(1)
      expect(w[0]?.parentElement?.id).toBe('part')
      expect(w[0]?.firstElementChild?.tagName).toBe('TABLE')
      expect(w[0]?.contains(doc.getElementById('after'))).toBe(false)
    })

    it('reads svg script as markup and svg title content as HTML raw text', () => {
      const script = wrapTables('<svg><script><div class="table-scroll">x</div></script></svg>')
      expect(script).toBe('<svg><script><div >x</div></script></svg>')
      const title =
        '<svg><title><style>.a{} <table></table> .table-scroll{}</style></title></svg><p>z</p>'
      expect(wrapTables(title)).toBe(title)
      const doc = page(title)
      expect(doc.querySelectorAll('table')).toHaveLength(0)
    })

    it('reads math text integration points as HTML', () => {
      const input = '<math><mi><style><table></table></style></mi></math><p>z</p>'
      expect(wrapTables(input)).toBe(input)
      expect(page(input).querySelectorAll('table')).toHaveLength(0)
    })

    it('skips CDATA in svg, and a self-closing svg opens nothing', () => {
      const cdata = `<svg><![CDATA[ a > </table> <table> ]]></svg><table>${ROW}</table><p id="after">a</p>`
      const doc = page(wrapTables(cdata))
      expectIntact(doc)
      expect(wrappers(doc)).toHaveLength(1)
      expect(wrappers(doc)[0]?.contains(doc.getElementById('after'))).toBe(false)
      const closed = '<svg/><style>.x{} <table></table></style><p>z</p>'
      expect(wrapTables(closed)).toBe(closed)
    })

    it('leaves a table inside foreignObject unwrapped and keeps the outer one wrapped', () => {
      const inner = `<svg><foreignObject><table>${ROW}</table></foreignObject></svg>`
      expect(wrapTables(inner)).toBe(inner)
      const outer = `<table><tr><td>${inner}</td></tr></table><p id="after">a</p>`
      const doc = page(wrapTables(outer))
      expectIntact(doc)
      const w = wrappers(doc)
      expect(w).toHaveLength(1)
      expect(w[0]?.querySelectorAll('table')).toHaveLength(2)
      expect(w[0]?.contains(doc.getElementById('after'))).toBe(false)
    })

    it('wraps a table holding a clean svg icon', () => {
      const icon = '<svg viewBox="0 0 1 1"><title>i</title><path d="M0 0"/></svg>'
      const doc = page(wrapTables(`<table><tr><td>${icon}</td></tr></table><p id="after">a</p>`))
      expectIntact(doc)
      expect(wrappers(doc)).toHaveLength(1)
      expect(wrappers(doc)[0]?.querySelector('svg path')).toBeTruthy()
    })

    it('leaves a table unwrapped when an svg inside it ends ambiguously', () => {
      for (const input of [
        `<table><tr><td><svg><circle></td></tr></table><p id="after">a</p>`,
        `<table><tr><td><svg><circle></g></svg></td></tr></table><p id="after">a</p>`,
        `<table><tr><td><svg><foreignObject><td>c</td></foreignObject></svg></td></tr></table><p id="after">a</p>`,
      ]) {
        expect(wrapTables(input)).toBe(input)
        expectIntact(page(input))
      }
    })

    it('round-trips mixed foreign content', () => {
      const input =
        '<p>a</p><svg><title>t</title><style>.x{fill:red}</style><g><path d="M0 0"/></g></svg>' +
        `<math><mi>x</mi><annotation-xml encoding="text/html"><table>${ROW}</table></annotation-xml></math>` +
        `<table>${ROW}</table><svg><style><div class="table-scroll y">d</div></style></svg><p>end</p>`
      const out = wrapTables(input)
      const before = page(input)
      const after = page(out)
      expectIntact(after)
      expect(part(after).textContent).toBe(part(before).textContent)
      expect(wrappers(after)).toHaveLength(1)
      expect(after.querySelectorAll('.y:not(.table-scroll)')).toHaveLength(1)
    })
  })

  it('leaves table-free html alone', () => {
    expect(wrapTables('<p>x</p>')).toBe('<p>x</p>')
    expect(wrapTables('a < b and <3 <!-->x<!---> <?php ?> </ x> </>')).toBe(
      'a < b and <3 <!-->x<!---> <?php ?> </ x> </>'
    )
  })

  it('round-trips: the output parses to the same text as the input', () => {
    const input =
      '<h2>Intro</h2><p>a <code>x</code> &amp; <a href="/t" title="<table>">link</a></p>' +
      '<!-- <table><tr><td>hidden</td></tr></table> -->' +
      '<table><thead><tr><th>h</th></tr></thead><tbody><tr><td><table><tr><td>n</td></tr></table></td></tr></tbody></table>' +
      '<pre>  keep   spacing</pre><div class="table-scroll keep">d</div>' +
      '<TABLE><TR><TD>up</TD></TR></TABLE><textarea><table>t</table></textarea><p>end</p>'
    const out = focusablePre(wrapTables(input))
    const before = page(input)
    const after = page(out)
    expectIntact(after)
    expect(part(after).textContent).toBe(part(before).textContent)
    expect(wrappers(after)).toHaveLength(2)
    expect(after.querySelectorAll('table')).toHaveLength(before.querySelectorAll('table').length)
    expect(after.querySelector('pre')?.getAttribute('tabindex')).toBe('0')
  })
})
