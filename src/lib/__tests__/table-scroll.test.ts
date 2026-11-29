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

  it('returns a document with a nested table unchanged, so nothing can close in the wrong place', () => {
    const input =
      '<table><tr><td><table><tr><td>in</td></tr></table></td></tr></table><p id="after">after</p>' +
      '<div class="table-scroll">stored</div>'
    expect(wrapTables(input)).toBe(input)
    const reopen = '<table><tr><td>a</td></tr><table><tr><td>b</td></tr></table>'
    expect(wrapTables(reopen)).toBe(reopen)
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

  it('returns a document with an unclosed table or a stray </table> unchanged', () => {
    for (const input of [
      '<table><tr><td>x</td></tr><p>tail',
      '<table><tr><td>x</td></tr></table><table><tr><td>y</td></tr>',
      '</table><table><tr><td>x</td></tr></table><p id="after">a</p>',
      '<table></table></table><div class="table-scroll">x</div>',
    ]) {
      expect(wrapTables(input)).toBe(input)
    }
  })

  it('returns a document that ends inside a tag unchanged (the page markup after it would complete the tag)', () => {
    for (const input of [
      '<table><tr><td>x</td></tr></table><table id',
      '<table><tr><td>x</td></tr></table><p title="open',
      '<pre>a</pre></table',
    ]) {
      expect(wrapTables(input)).toBe(input)
      expect(focusablePre(input)).toBe(input)
    }
  })

  it('treats a table-like tag name as another element', () => {
    const input = '<table"x><tr><td>x</td></tr><tablex></tablex><p>z</p>'
    expect(wrapTables(input)).toBe(input)
  })

  it('honours only the first class attribute, removing duplicates once it is edited', () => {
    expect(wrapTables('<div class="table-scroll" class="b">x</div>')).toBe('<div  >x</div>')
    expect(wrapTables('<div class="a table-scroll" class="b">x</div>')).toBe(
      '<div class="a" >x</div>'
    )
    expect(wrapTables('<div class="a" class="table-scroll">x</div>')).toBe(
      '<div class="a" class="table-scroll">x</div>'
    )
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

  describe('bail-out documents stay byte-identical', () => {
    const ROW = '<tr><td>x</td></tr>'
    const STORED = '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1">'

    it('leaves every document with svg, math, template, noscript, plaintext, select or frameset alone', () => {
      for (const name of [
        'svg',
        'math',
        'template',
        'noscript',
        'plaintext',
        'select',
        'frameset',
      ]) {
        for (const tag of [`<${name}>`, `<${name.toUpperCase()} x="1">`, `<${name}/>`]) {
          const input = `<table>${ROW}</table>${tag}${STORED}<p>fake</p></div><pre>p</pre>`
          expect(wrapTables(input), tag).toBe(input)
          expect(focusablePre(input), tag).toBe(input)
        }
      }
    })

    it('leaves the round-2 svg repros alone', () => {
      for (const input of [
        `<svg><style>${STORED}<p>fake</p></div></style></svg><table>${ROW}</table>`,
        `<svg><style><table>${ROW}</table></style></svg><p id="after">a</p>`,
        `<table><tr><td><svg viewBox="0 0 1 1"><path d="M0 0"/></svg></td></tr></table>`,
      ]) {
        expect(wrapTables(input)).toBe(input)
      }
    })

    it('leaves a script that enters an escape state alone, and reads a plain one as raw text', () => {
      const escaped = '<script><!--<script></script><table></table>--></script><pre>p</pre>'
      expect(wrapTables(escaped)).toBe(escaped)
      expect(focusablePre(escaped)).toBe(escaped)
      expect(page(escaped).querySelectorAll('table')).toHaveLength(0)
      const plain = `<script>var t = "<table>"</script><table>${ROW}</table>`
      expect(wrapTables(plain)).toBe(
        `<script>var t = "<table>"</script>${tableScrollOpen(1)}<table>${ROW}</table>${TABLE_SCROLL_CLOSE}`
      )
    })

    it('a bail tag inside a comment, an attribute or raw text does not count', () => {
      const input = `<!-- <svg> --><p title="<math>">a</p><textarea><select></textarea><table>${ROW}</table>`
      expect(wrapTables(input)).toContain(tableScrollOpen(1))
    })
  })

  it('keeps foster-parented table content in the wrapper, before the table', () => {
    const doc = page(
      wrapTables(`<table><div id="f">f</div><tr><td>x</td></tr></table><p id="after">a</p>`)
    )
    expectIntact(doc)
    const w = wrappers(doc)
    expect(w).toHaveLength(1)
    expect(Array.from(w[0]?.children ?? [], (c) => c.tagName)).toEqual(['DIV', 'TABLE'])
    expect(doc.getElementById('after')?.parentElement?.id).toBe('part')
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
      '<table><thead><tr><th>h</th></tr></thead><tbody><tr><td>n</td></tr></tbody></table>' +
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
