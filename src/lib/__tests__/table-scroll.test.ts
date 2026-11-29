// @vitest-environment node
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
  it('adds tabindex to every pre opening tag, keeping attributes', () => {
    const out = focusablePre('<pre>a</pre><PRE class="x">b</PRE>')
    expect(out).toBe('<pre tabindex="0">a</pre><pre tabindex="0" class="x">b</PRE>')
  })

  it('leaves existing tabindex, preview and p untouched', () => {
    expect(focusablePre('<pre tabindex="0">a</pre>')).toBe('<pre tabindex="0">a</pre>')
    expect(focusablePre('<preview>x</preview><p>y</p>')).toBe('<preview>x</preview><p>y</p>')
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
    expect(out).toContain(`${tableScrollOpen(1)}<table>`)
    expect(out).toContain(`${tableScrollOpen(2)}<table class="x">`)
    expect(out.match(/<\/table><\/div>/g)).toHaveLength(2)
  })

  it('is idempotent', () => {
    expect(wrapTables(wrapTables(two))).toBe(wrapTables(two))
  })

  it('leaves table-free html alone', () => {
    expect(wrapTables('<p>x</p>')).toBe('<p>x</p>')
  })
})
