// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { collectLiteralCopy } from './body-copy'

/**
 * collectLiteralCopy feeds the project copy-sourcing guards. Their real inputs never hit
 * an interpolation whose replacement matters, so the literal reader is pinned here.
 */
const keep = (lit: string) => lit
const marked = (code: string) => `<${code}>`

describe('collectLiteralCopy', () => {
  it('replaces each template interpolation with what interpolate returns for its code', () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: fixture is template-literal source text
    expect(collectLiteralCopy('x = `Up ${pct}% in ${months} months`', marked, keep)).toEqual([
      'Up <pct>% in <months> months',
    ])
  })

  it('passes the whole interpolation code, nested braces included', () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: fixture is template-literal source text
    expect(collectLiteralCopy('`a ${f({ b: 1 })} c`', marked, keep)).toEqual(['a <f({ b: 1 })> c'])
  })

  it('keeps an escaped quote as text and does not end the literal on it', () => {
    expect(collectLiteralCopy(`'it\\'s 30%' + "say \\"hi\\""`, marked, keep)).toEqual([
      "it's 30%",
      'say "hi"',
    ])
  })

  it('hands literalPiece the opening quote index and drops a null piece', () => {
    const seen: number[] = []
    const pieces = collectLiteralCopy(`a('one', 'skip', 'two')`, marked, (lit, at) => {
      seen.push(at)
      return lit === 'skip' ? null : lit
    })
    expect(pieces).toEqual(['one', 'two'])
    expect(seen).toEqual([2, 9, 17])
  })

  it('reads a quote only where isString says a literal opens', () => {
    const src = `don't 'x'`
    expect(collectLiteralCopy(src, marked, keep, (_src, i) => i !== 3)).toEqual(['x'])
  })

  it('prints the figure of a literal-argument formatter call', () => {
    expect(collectLiteralCopy("formatCurrency(1500) + 'tail'", marked, keep)).toEqual([
      '$1,500',
      'tail',
    ])
  })
})
