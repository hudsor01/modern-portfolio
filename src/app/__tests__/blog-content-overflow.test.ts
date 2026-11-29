// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TABLE_SCROLL_CLASS } from '@/lib/table-scroll'
import { parse, stripCssComments } from './css-rules'

/** Wide blog content scrolls inside its own box, never the page (25.1). */
function overflowProblems(css: string): string[] {
  const rules = parse(stripCssComments(css))
  const problems: string[] = []
  const utilities = (r: { parents: string[] }) => r.parents.includes('@layer utilities')
  const has = (body: string, decl: RegExp) => decl.test(body)

  const find = (selector: string) => rules.find((r) => r.selector === selector)

  const pre = find('.blog-content pre')
  if (!pre) problems.push('missing .blog-content pre rule')
  else {
    if (!utilities(pre)) problems.push('.blog-content pre is not in @layer utilities')
    if (!has(pre.body, /overflow-x:\s*auto/))
      problems.push('.blog-content pre lacks overflow-x: auto')
    if (!has(pre.body, /max-width:\s*100%/))
      problems.push('.blog-content pre lacks max-width: 100%')
  }

  const wrapSel = `.blog-content .${TABLE_SCROLL_CLASS}`
  const wrap = find(wrapSel)
  if (!wrap) problems.push(`missing ${wrapSel} rule`)
  else {
    if (!utilities(wrap)) problems.push(`${wrapSel} is not in @layer utilities`)
    if (!has(wrap.body, /overflow-x:\s*auto/)) problems.push(`${wrapSel} lacks overflow-x: auto`)
    if (!has(wrap.body, /max-width:\s*100%/)) problems.push(`${wrapSel} lacks max-width: 100%`)
    if (!has(wrap.body, /margin:\s*1\.5rem 0/)) problems.push(`${wrapSel} lacks margin: 1.5rem 0`)
  }

  const table = find('.blog-content table')
  if (!table) problems.push('missing .blog-content table rule')
  else if (!has(table.body, /margin:\s*0\s*;/)) problems.push('.blog-content table margin is not 0')

  for (const r of rules) {
    const tableSelector = r.selector.split(',').some((s) => /(^|\s)table$/.test(s.trim()))
    if (tableSelector && /display:\s*block/.test(r.body))
      problems.push(`${r.selector} sets display: block on a table`)
  }
  return problems
}

const GOOD = `
@layer utilities {
  .blog-content pre { overflow-x: auto; max-width: 100%; }
  .blog-content .table-scroll { overflow-x: auto; max-width: 100%; margin: 1.5rem 0; }
  .blog-content table { width: 100%; margin: 0; }
}`

describe('blog content overflow containment', () => {
  it('globals.css has no overflow problems', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
    expect(overflowProblems(css)).toEqual([])
  })

  it('the reference fixture is clean', () => {
    expect(overflowProblems(GOOD)).toEqual([])
  })

  it('reports a missing pre rule', () => {
    expect(overflowProblems(GOOD.replace('.blog-content pre {', '.blog-content code {'))).toContain(
      'missing .blog-content pre rule'
    )
  })

  it('reports a table-scroll rule without overflow-x', () => {
    const css = GOOD.replace('.table-scroll { overflow-x: auto;', '.table-scroll {')
    expect(overflowProblems(css)).toContain('.blog-content .table-scroll lacks overflow-x: auto')
  })

  it('reports an unlayered table-scroll rule', () => {
    const css = `.blog-content .table-scroll { overflow-x: auto; max-width: 100%; margin: 1.5rem 0; }
@layer utilities { .blog-content pre { overflow-x: auto; max-width: 100%; } .blog-content table { margin: 0; } }`
    expect(overflowProblems(css)).toContain(
      '.blog-content .table-scroll is not in @layer utilities'
    )
  })

  it('reports a table with display: block', () => {
    const css = GOOD.replace(
      '.blog-content table { width: 100%;',
      '.blog-content table { display: block;'
    )
    expect(overflowProblems(css)).toContain('.blog-content table sets display: block on a table')
  })

  it('reports a table margin that is not 0', () => {
    expect(overflowProblems(GOOD.replace('margin: 0;', 'margin: 1.5rem 0;'))).toContain(
      '.blog-content table margin is not 0'
    )
  })
})
