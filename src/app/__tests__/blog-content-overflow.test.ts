// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TABLE_SCROLL_CLASS } from '@/lib/table-scroll'
import { parse, stripCssComments } from './css-rules'

interface CssRule {
  selector: string
  body: string
  parents: string[]
}

/** The selector list of a rule, each selector trimmed and whitespace-collapsed. */
function selectors(rule: CssRule): string[] {
  return rule.selector.split(',').map((s) => s.trim().replace(/\s+/g, ' '))
}

/** `property: value` pairs of a rule body, in source order. */
function decls(body: string): [string, string][] {
  return body
    .split(';')
    .map((d) => d.trim())
    .filter((d) => d.includes(':'))
    .map((d) => {
      const colon = d.indexOf(':')
      return [d.slice(0, colon).trim().toLowerCase(), d.slice(colon + 1).trim()]
    })
}

/**
 * Every rule whose selector list names `selector`, and their declarations folded in
 * source order: a later declaration wins unless an earlier one is `!important`.
 */
function fold(
  rules: CssRule[],
  selector: string
): { rules: CssRule[]; props: Map<string, string> } {
  const matched = rules.filter((r) => selectors(r).includes(selector))
  const props = new Map<string, string>()
  for (const r of matched) {
    for (const [property, value] of decls(r.body)) {
      const prev = props.get(property)
      if (prev?.includes('!important') && !value.includes('!important')) continue
      props.set(property, value)
    }
  }
  return { rules: matched, props }
}

/** Wide blog content scrolls inside its own box, never the page (25.1). */
function overflowProblems(css: string): string[] {
  const rules = parse(stripCssComments(css))
  const problems: string[] = []
  const value = (props: Map<string, string>, property: string) =>
    (props.get(property) ?? '').replace(/\s*!important$/, '').replace(/\s+/g, ' ')

  /** Every rule for `selector` sits in @layer utilities, and the folded value of each property matches. */
  const requireRule = (selector: string, expected: Record<string, RegExp>) => {
    const { rules: matched, props } = fold(rules, selector)
    if (matched.length === 0) {
      problems.push(`missing ${selector} rule`)
      return
    }
    for (const r of matched) {
      if (!r.parents.includes('@layer utilities'))
        problems.push(`${selector} is not in @layer utilities`)
    }
    for (const [property, pattern] of Object.entries(expected)) {
      if (!pattern.test(value(props, property)))
        problems.push(`${selector} lacks ${property}: ${pattern.source.replace(/^\^|\$$/g, '')}`)
    }
  }

  requireRule('.blog-content', { 'overflow-wrap': /^break-word$/ })
  requireRule('.blog-content pre', { 'overflow-x': /^auto$/, 'max-width': /^100%$/ })
  requireRule(`.blog-content .${TABLE_SCROLL_CLASS}`, {
    'overflow-x': /^auto$/,
    'max-width': /^100%$/,
    margin: /^1\.5rem 0$/,
  })

  const table = fold(rules, '.blog-content table')
  if (table.rules.length === 0) problems.push('missing .blog-content table rule')
  else if (value(table.props, 'margin') !== '0')
    problems.push('.blog-content table margin is not 0')

  for (const r of rules) {
    const tableSelector = selectors(r).some((s) => /(^|\s)table$/.test(s))
    if (tableSelector && /display:\s*block/.test(r.body))
      problems.push(`${r.selector} sets display: block on a table`)
    // Inline code must wrap like the text around it.
    const inlineCode = selectors(r).some(
      (s) => /^\.blog-content\b.*(^|[\s>])code$/.test(s) && !/\bpre\b/.test(s)
    )
    if (inlineCode && /white-space:\s*(nowrap|pre)\b/.test(r.body))
      problems.push(`${r.selector} stops inline code wrapping`)
    const blog = selectors(r).some((s) => s.startsWith('.blog-content') && !/\bpre\b/.test(s))
    if (blog && /(overflow-wrap|word-wrap):\s*normal/.test(r.body))
      problems.push(`${r.selector} resets overflow-wrap`)
  }
  return problems
}

const GOOD = `
@layer utilities {
  .blog-content { max-width: 42rem; overflow-wrap: break-word; }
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

  it('reports a blog column that does not break long tokens', () => {
    const css = GOOD.replace(' overflow-wrap: break-word;', '')
    expect(overflowProblems(css)).toContain('.blog-content lacks overflow-wrap: break-word')
  })

  it('reports a later blog-content rule that resets overflow-wrap', () => {
    const css = `${GOOD}\n@layer utilities { .blog-content p, .blog-content { overflow-wrap: normal; } }`
    const problems = overflowProblems(css)
    expect(problems).toContain('.blog-content lacks overflow-wrap: break-word')
    expect(problems).toContain('.blog-content p, .blog-content resets overflow-wrap')
  })

  it('reports inline code that cannot wrap, but not code inside pre', () => {
    const nowrap = `${GOOD}\n@layer utilities { .blog-content code { white-space: nowrap; } }`
    expect(overflowProblems(nowrap)).toContain('.blog-content code stops inline code wrapping')
    const pre = `${GOOD}\n@layer utilities { .blog-content pre code { white-space: pre; } }`
    expect(overflowProblems(pre)).toEqual([])
  })

  it('checks every matching rule, not only the first', () => {
    const later = `${GOOD}\n@layer utilities { .blog-content pre { overflow-x: visible; } }`
    expect(overflowProblems(later)).toContain('.blog-content pre lacks overflow-x: auto')
    const unlayered = `${GOOD}\n.blog-content .table-scroll { max-width: none; }`
    const problems = overflowProblems(unlayered)
    expect(problems).toContain('.blog-content .table-scroll is not in @layer utilities')
    expect(problems).toContain('.blog-content .table-scroll lacks max-width: 100%')
    const margin = `${GOOD}\n@layer utilities { .blog-content th, .blog-content table { margin: 1rem; } }`
    expect(overflowProblems(margin)).toContain('.blog-content table margin is not 0')
  })

  it('an earlier !important declaration survives a later plain one', () => {
    const css = GOOD.replace(
      '.blog-content pre { overflow-x: auto;',
      '.blog-content pre { overflow-x: auto !important;'
    )
    expect(
      overflowProblems(`${css}\n@layer utilities { .blog-content pre { overflow-x: visible; } }`)
    ).toEqual([])
  })

  it('reports a table margin that is not 0', () => {
    expect(overflowProblems(GOOD.replace('margin: 0;', 'margin: 1.5rem 0;'))).toContain(
      '.blog-content table margin is not 0'
    )
  })
})
