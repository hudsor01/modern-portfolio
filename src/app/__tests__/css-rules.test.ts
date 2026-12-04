// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { declarations, parse, stripCssComments } from './css-rules'

describe('css-rules parse', () => {
  it('records the enclosing at-rule preludes of a rule', () => {
    const rules = parse('@media (x) { a { color: red } } b { color: blue }')
    expect(rules.map((r) => [r.selector, r.parents])).toEqual([
      ['a', ['@media (x)']],
      ['b', []],
    ])
  })

  it('reads minified rules whole: every selector and every body character', () => {
    expect(parse('a{color:red}b{color:blue}@media (x){c{x:1}}d{y:2}')).toEqual([
      { selector: 'a', body: 'color:red', parents: [] },
      { selector: 'b', body: 'color:blue', parents: [] },
      { selector: 'c', body: 'x:1', parents: ['@media (x)'] },
      { selector: 'd', body: 'y:2', parents: [] },
    ])
  })

  it('ignores declarations that sit directly in an at-rule body', () => {
    expect(parse('@theme { --x: 1px; } a { color: red }').map((r) => r.selector)).toEqual(['a'])
  })
})

describe('css-rules stripCssComments', () => {
  it('removes block comments so commented declarations are not read', () => {
    const css = stripCssComments('a { /* transition: x 1s; */ color: red }')
    expect(declarations(css)).toEqual([{ property: 'color', value: 'red', context: ['a'] }])
  })
})

describe('css-rules declarations', () => {
  it('reads @theme custom properties with the @theme context', () => {
    expect(declarations('@theme { --a: 1rem; --b: 2px; }')).toEqual([
      { property: '--a', value: '1rem', context: ['@theme'] },
      { property: '--b', value: '2px', context: ['@theme'] },
    ])
  })

  it('reads a @page margin inside @media print', () => {
    expect(declarations('@media print { @page { margin: 12mm } }')).toEqual([
      { property: 'margin', value: '12mm', context: ['@media print', '@page'] },
    ])
  })

  it('separates an @utility own declarations from its nested blocks', () => {
    const found = declarations(
      '@utility text-link { color: red; &:hover { color: blue; } text-decoration-thickness: 1px; }'
    )
    expect(found).toEqual([
      { property: 'color', value: 'red', context: ['@utility text-link'] },
      { property: 'color', value: 'blue', context: ['@utility text-link', '&:hover'] },
      { property: 'text-decoration-thickness', value: '1px', context: ['@utility text-link'] },
    ])
  })

  it('keeps !important and does not split on a semicolon inside parentheses', () => {
    expect(
      declarations('a { transition-duration: 0.01ms !important; background: url(data:x;y) }')
    ).toEqual([
      { property: 'transition-duration', value: '0.01ms !important', context: ['a'] },
      { property: 'background', value: 'url(data:x;y)', context: ['a'] },
    ])
  })

  it('skips top-level statements such as @import', () => {
    expect(declarations("@import 'tailwindcss'; a { color: red }")).toEqual([
      { property: 'color', value: 'red', context: ['a'] },
    ])
  })
})
