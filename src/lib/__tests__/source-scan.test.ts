// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  classRegions,
  classTokenList,
  COLOR_FUNCTION,
  HEX_LITERAL,
  jsxAttributes,
  lex,
  matchesIn,
  openingTags,
  rel,
  stringEnd,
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

  it('reads JSX-text apostrophes as text, not string delimiters', () => {
    // Shaped like the NarrativeSections files that desynchronised the old stripper.
    const src = [
      'export function NarrativeSections() {',
      '  return (',
      '    <section>',
      "      <p>We're seeing customers who didn't renew, so we'd act.</p>",
      '      {/* a real block comment #abcdef */}',
      '      <p title="it\'s fine">See https://example.com // not a comment</p>',
      "      <p>{'https://example.com/#a'}</p>",
      '    </section>',
      '  )',
      '}',
      '// a real line comment #123456',
      "const url = 'https://example.com/path' // trailing #fedcba",
    ].join('\n')
    const { code, desyncs, balanced } = lex(src)
    expect(desyncs).toEqual([])
    expect(balanced).toBe(true)
    expect(code).toContain("We're seeing customers who didn't renew, so we'd act.")
    expect(code).toContain('See https://example.com // not a comment')
    expect(code).toContain(`'https://example.com/#a'`)
    expect(code).toContain(`const url = 'https://example.com/path'`)
    for (const hex of ['#abcdef', '#123456', '#fedcba']) expect(code).not.toContain(hex)
  })

  it.each([
    ['a regex holding quotes', 'const re = /[\'"]/g\n// #abcdef\nconst x = 1'],
    [
      'a template with a quote in an interpolation',
      `const t = \`a \${b ? "'" : ''} c\` // #abcdef\nconst x = 1`,
    ],
    ['a less-than comparison', 'if (a < b) { x = "it\'s" } // #abcdef\nconst x = 1'],
    ['a generic call', "const [s] = useState<string>('') // #abcdef\nconst x = 1"],
    [
      'a JSX attribute expression',
      "const el = <Tip label={a ? \"it's\" : 'b'} /> // #abcdef\nconst x = 1",
    ],
    ['a fragment', "const el = (\n  <>\n    <p>don't</p>\n  </>\n) // #abcdef\nconst x = 1"],
  ])('stays in sync after %s', (_name, src) => {
    const { code, desyncs, balanced } = lex(src)
    expect(desyncs).toEqual([])
    expect(balanced).toBe(true)
    expect(code).not.toContain('#abcdef')
    expect(code).toContain('const x = 1')
  })

  it('collects every string literal, and no JSX text', () => {
    const src = [
      "const a = 'one' // 'commented'",
      `const t = \`x \${"two"} y\``,
      "const el = <p title=\"three\" data-x='four'>We're 'not' a string</p>",
    ].join('\n')
    expect(lex(src).strings).toEqual(["'one'", '"two"', `\`x \${"two"} y\``, '"three"', "'four'"])
  })

  it('reports a code string that runs into a line break', () => {
    expect(lex("const a = 'unterminated\nconst b = 1").desyncs).toEqual([1])
  })

  it('lexes every source file in sync', () => {
    const files = walk('src')
    expect(files.length).toBeGreaterThan(300)
    const off = files.flatMap((file) => {
      const { desyncs, balanced } = lex(readFileSync(file, 'utf8'))
      return desyncs.length > 0 || !balanced
        ? [`${rel(file)} ${desyncs.join(',')} ${balanced}`]
        : []
    })
    expect(off).toEqual([])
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

  // These looped forever: indexOf returned -1 and sent the scan back to index 0.
  it.each([
    ['an unterminated double quote', '<A b="x'],
    ['an unterminated single quote', "<A b='x />"],
    ['an unquoted value', '<A b=c d>'],
    ['a value cut off after =', '<A b='],
  ])('throws on %s instead of hanging', (_, tag) => {
    expect(() => jsxAttributes(tag)).toThrow(
      /^jsxAttributes: unquoted or unterminated value for b in /
    )
  })

  it('returns or throws for every seeded garbage tag (never hangs)', () => {
    let seed = 1
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return seed / 2 ** 31
    }
    const alphabet = [...'<A b="\'{}/>x.-\\`\n', ' ', '=']
    for (let n = 0; n < 20_000; n++) {
      let tag = '<A'
      const len = 1 + Math.floor(next() * 24)
      for (let k = 0; k < len; k++) tag += alphabet[Math.floor(next() * alphabet.length)]
      try {
        jsxAttributes(tag)
      } catch (error) {
        expect((error as Error).message).toMatch(/^jsxAttributes: /)
      }
    }
  })
})

describe('stringEnd', () => {
  it('skips a backslash-escaped quote and stops at the real closing quote', () => {
    expect(stringEnd(`'it\\'s' + x`, 0)).toBe(6)
    expect(stringEnd(`"a\\"b" c`, 0)).toBe(5)
    expect(stringEnd('`a\\`b` c', 0)).toBe(5)
  })

  it('treats an escaped backslash as one character, so the next quote closes', () => {
    expect(stringEnd(`'a\\\\' b'`, 0)).toBe(4)
  })

  it('returns the source length for an unclosed string', () => {
    expect(stringEnd(`'abc`, 0)).toBe(4)
    expect(stringEnd(`'a\\'`, 0)).toBe(4)
  })
})

describe('classRegions', () => {
  const has = (literals: string | undefined, ...tokens: string[]) =>
    tokens.every((t) => (literals ?? '').split(/[\s'"`]+/).includes(t))

  it('joins classes split across literals of one cn() call', () => {
    const r = classRegions(`const a = cn('bg-accent/10', cond && 'text-accent')`)
    expect(r).toHaveLength(1)
    expect(has(r[0]?.literals, 'bg-accent/10', 'text-accent')).toBe(true)
  })

  it('joins both branches of a ternary inside className', () => {
    const r = classRegions(`<a className={on ? 'bg-warning/10 p-2' : 'text-warning'}>x</a>`)
    expect(r).toHaveLength(1)
    expect(has(r[0]?.literals, 'bg-warning/10', 'p-2', 'text-warning')).toBe(true)
  })

  it('keeps two separate className values as two regions', () => {
    const r = classRegions(
      `<a className="bg-accent/10 text-accent-text">x</a><b className="text-accent">y</b>`
    )
    expect(r).toHaveLength(2)
    expect(has(r[0]?.literals, 'text-accent')).toBe(false)
    expect(has(r[1]?.literals, 'text-accent')).toBe(true)
  })

  it('treats a cva() call with nested variants as one region', () => {
    const r = classRegions(
      `const v = cva('base', { variants: { a: { x: 'bg-card rounded-xl' } } })`
    )
    expect(r).toHaveLength(1)
    expect(has(r[0]?.literals, 'base', 'bg-card', 'rounded-xl')).toBe(true)
  })

  it('reports the index of the region start', () => {
    const src = `x\n<a className="p-2">`
    expect(classRegions(src)[0]?.index).toBe(src.indexOf('className'))
  })
})

describe('classTokenList', () => {
  const tokens = (src: string) => classRegions(src).flatMap((r) => classTokenList(r.literals))

  // REVIEW-4 WR-01: a quote is a delimiter outside an arbitrary value, so the last class
  // of a string inside `${…}` is not glued to `'}` (or dropped beside a second `${`).
  it('splits a ternary inside a template literal into both branches', () => {
    expect(tokens(`<button className={\`px-4 \${big ? 'h-12' : 'rounded-xl'}\`}>`)).toEqual([
      'px-4',
      'h-12',
      'rounded-xl',
    ])
    expect(tokens(`<div className={\`p-4 \${a ? 'bg-white/10' : 'bg-white/5'}\`}>`)).toEqual([
      'p-4',
      'bg-white/10',
      'bg-white/5',
    ])
  })

  it('reads two consecutive interpolations', () => {
    expect(
      tokens(`<div className={\`p-4 \${a ? 'x' : 'hover:-translate-y-1'}\${b ? ' y' : ''}\`}>`)
    ).toEqual(['p-4', 'x', 'hover:-translate-y-1', 'y'])
  })

  it('splits at an interpolation boundary and drops no complete token beside it', () => {
    expect(
      tokens(`<input className={\`\${inputClass} pr-8\${err ? ' border-destructive!' : ''}\`} />`)
    ).toEqual(['pr-8', 'border-destructive!'])
  })

  it('keeps a quote inside an arbitrary value as part of its token', () => {
    expect(
      tokens(
        `<div className="[&[data-x='a+b']]:h-12 content-['a_b'] after:content-[''] [&_svg:not([class*='size-'])]:size-4">`
      )
    ).toEqual([
      "[&[data-x='a+b']]:h-12",
      "content-['a_b']",
      "after:content-['']",
      "[&_svg:not([class*='size-'])]:size-4",
    ])
    expect(tokens(`cn("[&[data-x='a+b']]:h-12", 'content-["a_b"]')`)).toEqual([
      "[&[data-x='a+b']]:h-12",
      'content-["a_b"]',
    ])
  })

  it('drops a token built from an interpolation, and the interpolated code', () => {
    expect(
      tokens(
        `<div className={\`bg-\${c} w-[\${n}px] md:\${x} bg-primary/\${a} \${c}-500 \${v}/50 text-sm \${shadow}\`}>`
      )
    ).toEqual(['text-sm'])
  })
})
