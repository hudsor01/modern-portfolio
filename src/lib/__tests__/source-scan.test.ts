// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  COLOR_FUNCTION,
  HEX_LITERAL,
  jsxAttributes,
  matchesIn,
  openingTags,
  rel,
  stripComments,
  walk,
} from './source-scan'

describe('HEX_LITERAL', () => {
  it.each([
    `'#abc123'`,
    `"#fff"`,
    '`#1e4a7d33`',
    `'1px solid #ccc'`,
    `'#abcdef url(x)'`,
    `'#abcdef 50%'`,
    `\`\${a} #fff\``,
  ])('hits %s', (src) => {
    expect(matchesIn(src, HEX_LITERAL).length).toBe(1)
  })

  it.each([
    'url(#churnGradient)',
    'url(#leadGradient)',
    'id="revenueGradient"',
    "url('#fade')",
    '&#123;',
    'this.#add',
    "'#abcde'",
  ])('spares %s', (src) => {
    expect(matchesIn(src, HEX_LITERAL)).toEqual([])
  })
})

describe('COLOR_FUNCTION', () => {
  it.each(["'rgba(0, 0, 0, 0.1)'", 'oklch(0.35 0.12 250)'])('hits %s', (src) => {
    expect(matchesIn(src, COLOR_FUNCTION).length).toBe(1)
  })

  it.each(['color-mix(in oklch, var(--color-chart-1) 20%, transparent)', 'label({ name })'])(
    'spares %s',
    (src) => {
      expect(matchesIn(src, COLOR_FUNCTION)).toEqual([])
    }
  )
})

describe('stripComments', () => {
  it('removes line and block comments', () => {
    expect(stripComments('a // avoids a duplicate, #117\nb')).not.toContain('#117')
    expect(stripComments('a /* #ffffff */ b')).not.toContain('#ffffff')
  })

  it('keeps string contents', () => {
    expect(stripComments(`x = 'https://example.com/#a'`)).toContain('https://example.com/#a')
    expect(stripComments(`x = "[stroke='#ccc']"`)).toContain(`[stroke='#ccc']`)
  })

  it('does not let a commented hex reach the scan', () => {
    expect(matchesIn('// #abcdef\nconst a = 1', HEX_LITERAL)).toEqual([])
  })
})

describe('walk', () => {
  it('returns a file root as itself', () => {
    expect(walk('src/lib/palette.ts').map(rel)).toEqual(['src/lib/palette.ts'])
  })

  it('skips __tests__', () => {
    const files = walk('src/lib').map(rel)
    expect(files.length).toBeGreaterThan(0)
    expect(files.some((f) => f.includes('__tests__'))).toBe(false)
  })
})

describe('openingTags', () => {
  it('returns one complete multi-line tag with > inside an expression', () => {
    const src = `<Area\n  dataKey="x"\n  fill={x > 1 ? a : b}\n  stroke="none"\n/>\n<div />`
    const tags = openingTags(src, 'Area')
    expect(tags).toHaveLength(1)
    expect(tags[0]).toContain('stroke="none"')
    expect(tags[0]!.endsWith('/>')).toBe(true)
  })

  it('does not match a longer tag name', () => {
    expect(openingTags('<TooltipContent a="b" />', 'Tooltip')).toEqual([])
    expect(openingTags('<Tooltip a="b" />', 'Tooltip')).toHaveLength(1)
  })

  it('is not ended by an arrow function inside braces', () => {
    const tags = openingTags('<Pie label={({ name }) => name} dataKey="v" />', 'Pie')
    expect(tags).toHaveLength(1)
    expect(tags[0]).toContain('dataKey="v"')
  })
})

describe('jsxAttributes', () => {
  it('reads expression, string and bare attributes at the top level only', () => {
    const [tag] = openingTags(
      `<Pie label data={d} name="x" formatter={(label) => label} {...rest} tick={{ fill: a }} />`,
      'Pie'
    )
    const attrs = jsxAttributes(tag!)
    expect([...attrs.keys()]).toEqual(['label', 'data', 'name', 'formatter', 'tick'])
    expect(attrs.get('label')).toBe('true')
    expect(attrs.get('name')).toBe('"x"')
    expect(attrs.get('formatter')).toBe('{(label) => label}')
    expect(attrs.get('tick')).toBe('{{ fill: a }}')
  })

  it('handles a bare attribute last, before > and />', () => {
    expect([...jsxAttributes('<Pie label>').keys()]).toEqual(['label'])
    expect([...jsxAttributes('<Pie data={d} label />').keys()]).toEqual(['data', 'label'])
  })

  it('skips braces inside strings', () => {
    const attrs = jsxAttributes(`<Bar label={{ value: '}', fill: c }} dataKey="y" />`)
    expect(attrs.get('label')).toBe(`{{ value: '}', fill: c }}`)
    expect(attrs.get('dataKey')).toBe('"y"')
  })
})
