import { describe, expect, it } from 'vitest'

import { stripMarkdownToPlain } from '@/lib/blog-excerpt'
import { parseInlineEmphasis, stripInlineEmphasis } from '@/lib/inline-emphasis'

// Titles that carry no emphasis: every marker is literal text (CR-01, phase 48 review).
const LITERAL_TITLES = [
  'Mapping Stage__c to Forecast__c in Salesforce',
  'Use Stage__c',
  'snake_case_field cleanup',
  'Why 2 * 3 * 4 matters',
  'a ** b',
  'Forecast_Category__c and lead_source',
  'A stray ** pair',
  'Ends with __',
  '*',
  '_',
  '** **',
]

// Seeded so a failure reproduces.
function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function randomTitles(count: number, seed: number): string[] {
  const alphabet = ['*', '*', '_', '_', ' ', 'a', 'b', 'C', '1', '.', '-']
  const rand = seeded(seed)
  return Array.from({ length: count }, () => {
    const length = 1 + Math.floor(rand() * 14)
    let out = ''
    for (let i = 0; i < length; i++) out += alphabet[Math.floor(rand() * alphabet.length)]
    return out
  })
}

describe('parseInlineEmphasis', () => {
  it.each(LITERAL_TITLES)('keeps %j verbatim as one plain run', (title) => {
    expect(parseInlineEmphasis(title)).toEqual([
      { text: title, strong: false, em: false, code: false },
    ])
  })

  it('reads **bold** and __bold__ as strong', () => {
    expect(parseInlineEmphasis('**Bold** move')).toEqual([
      { text: 'Bold', strong: true, em: false, code: false },
      { text: ' move', strong: false, em: false, code: false },
    ])
    expect(parseInlineEmphasis('A __bold__ move')).toEqual([
      { text: 'A ', strong: false, em: false, code: false },
      { text: 'bold', strong: true, em: false, code: false },
      { text: ' move', strong: false, em: false, code: false },
    ])
  })

  it.each(['*Soft* sell', '_Soft_ sell'])('reads %j as em', (title) => {
    expect(parseInlineEmphasis(title)).toEqual([
      { text: 'Soft', strong: false, em: true, code: false },
      { text: ' sell', strong: false, em: false, code: false },
    ])
  })

  it('keeps an intraword underscore inside emphasis', () => {
    expect(parseInlineEmphasis('Fix **Stage__c** now')).toEqual([
      { text: 'Fix ', strong: false, em: false, code: false },
      { text: 'Stage__c', strong: true, em: false, code: false },
      { text: ' now', strong: false, em: false, code: false },
    ])
  })

  it('nests em inside strong', () => {
    expect(parseInlineEmphasis('**a *b* c**')).toEqual([
      { text: 'a ', strong: true, em: false, code: false },
      { text: 'b', strong: true, em: true, code: false },
      { text: ' c', strong: true, em: false, code: false },
    ])
  })

  it('never emits an empty run', () => {
    for (const title of randomTitles(3000, 48)) {
      for (const run of parseInlineEmphasis(title)) expect(run.text).not.toBe('')
    }
  })

  // WR-03 (phase 48 re-review): escapes and code spans are literal, as in the excerpt stripper.
  it('keeps code span contents verbatim and unemphasised', () => {
    expect(parseInlineEmphasis('Fix `IF(A*B > C*D)` in formulas')).toEqual([
      { text: 'Fix ', strong: false, em: false, code: false },
      { text: 'IF(A*B > C*D)', strong: false, em: false, code: true },
      { text: ' in formulas', strong: false, em: false, code: false },
    ])
  })

  it('reads a backslash escape as its literal character', () => {
    expect(parseInlineEmphasis('Use \\*literal\\* stars')).toEqual([
      { text: 'Use *literal* stars', strong: false, em: false, code: false },
    ])
  })

  it('styles a code span inside emphasis', () => {
    expect(parseInlineEmphasis('**Map `Stage__c`** first')).toEqual([
      { text: 'Map ', strong: true, em: false, code: false },
      { text: 'Stage__c', strong: true, em: false, code: true },
      { text: ' first', strong: false, em: false, code: false },
    ])
  })

  it('drops stray placeholder characters from the input', () => {
    expect(stripInlineEmphasis('a\uE000b\uE001c\uE002d\uE003e')).toBe('abcde')
  })
})

describe('stripInlineEmphasis', () => {
  it.each(LITERAL_TITLES)('leaves %j unchanged', (title) => {
    expect(stripInlineEmphasis(title)).toBe(title)
  })

  // IN-03 (phase 48 re-review): the text is exactly what removing each rule's markers in
  // turn gives, the excerpt stripper's behaviour before the parser was shared. Oracle: the
  // same four rules applied with String#replace, copied here on purpose.
  it('equals sequential marker removal on marker-heavy text', () => {
    const oracle = (text: string) =>
      text
        .replace(/\*\*(?=\S)((?:(?!\*\*)[\s\S])+?)(?<=\S)\*\*/g, '$1')
        .replace(
          /(^|[^\p{L}\p{N}_])__(?=\S)((?:(?!__)[\s\S]|(?<=[\p{L}\p{N}])__(?=[\p{L}\p{N}]))+?)(?<=\S)__(?![\p{L}\p{N}_])/gu,
          '$1$2'
        )
        .replace(/(?<!\*)\*(?=[^\s*])([^*]*?[^\s*])\*(?!\*)/g, '$1')
        .replace(
          /(^|[^\p{L}\p{N}_])_(?=[^\s_])((?:[^_]|(?<=[\p{L}\p{N}])_(?=[\p{L}\p{N}]))*?[^\s_])_(?![\p{L}\p{N}_])/gu,
          '$1$2'
        )
    for (const title of [
      ...LITERAL_TITLES,
      'x* ****a****',
      '**Revenue**_ops_ guide',
      ...randomTitles(20000, 11),
    ]) {
      expect(stripInlineEmphasis(title)).toBe(oracle(title))
    }
  })

  it('matches stripMarkdownToPlain on emphasis-only text', () => {
    for (const title of [...LITERAL_TITLES, ...randomTitles(5000, 13)]) {
      expect(stripInlineEmphasis(title).replace(/\s+/g, ' ').trim()).toBe(
        stripMarkdownToPlain(title)
      )
    }
  })

  it.each([
    ['Fix `IF(A*B > C*D)` in formulas', 'Fix IF(A*B > C*D) in formulas'],
    ['Use \\*literal\\* stars', 'Use *literal* stars'],
  ])('strips %j to %j, as stripMarkdownToPlain does', (title, plain) => {
    expect(stripInlineEmphasis(title)).toBe(plain)
    expect(stripMarkdownToPlain(title)).toBe(plain)
  })

  it('stays linear on long marker runs', () => {
    const inputs = ['*a'.repeat(50_000), '_a '.repeat(50_000), '**a '.repeat(30_000)]
    const start = performance.now()
    for (const input of inputs) stripInlineEmphasis(input)
    expect(performance.now() - start).toBeLessThan(1000)
  })
})
