// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lex, rel, walk } from '../../lib/__tests__/source-scan'
import { declarations, parse, stripCssComments } from './css-rules'

/**
 * MECH-02: custom CSS runs on Tailwind's breakpoints and exact rem units.
 * U1 no length in any @media prelude, U2 px only where px is the right unit,
 * U3 an exact calc(Nrem / 14) only in a custom property (Lightning CSS keeps those
 * verbatim but rounds the same calc in an ordinary declaration), U4 the swap kept every
 * value, U5 no --breakpoint override and Tailwind's sm/md/lg are 40/48/64rem,
 * U6 JS matchMedia uses only those breakpoints.
 */

const LENGTH = /\d(?:\.\d+)?(?:px|r?em|vw|vh|pt|in|cm|mm)\b/
const PX = /(?<![\w.])-?\d+(?:\.\d+)?px\b/
const ABSOLUTE = /(?<![\w.])-?\d+(?:\.\d+)?(?:pt|pc|in|cm|mm|Q)\b/
const PX_PROPERTIES =
  /^(?:border(?:-(?:top|right|bottom|left))?|border(?:-(?:top|right|bottom|left))?-width|outline|outline-width|outline-offset|text-decoration-thickness|box-shadow|--shadow-[\w-]+|--radius-full|--removed-body-scroll-bar-size)$/
const EXACT_CALC = /calc\(\s*-?\d+(?:\.\d+)?rem\s*\/\s*14\s*\)/

function cssFiles(root: string): string[] {
  const out: string[] = []
  const visit = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) visit(full)
      else if (name.endsWith('.css')) out.push(full)
    }
  }
  visit(join(process.cwd(), root))
  return out
}

/** U1: every @media prelude that carries a length. */
function mediaLengthOffenders(source: string): string[] {
  const css = stripCssComments(source)
  const out: string[] = []
  for (const m of css.matchAll(/@media([^{;]*)\{/g)) {
    const prelude = (m[1] as string).trim()
    if (LENGTH.test(prelude)) out.push(`@media ${prelude}`)
  }
  return out
}

/** U2: px (or another absolute unit) outside the allow-list. */
function unitOffenders(source: string): string[] {
  const out: string[] = []
  for (const d of declarations(stripCssComments(source))) {
    if (PX.test(d.value) && !PX_PROPERTIES.test(d.property)) out.push(`${d.property}: ${d.value}`)
    if (ABSOLUTE.test(d.value)) {
      const pageMargin = d.property === 'margin' && d.context.some((c) => c.startsWith('@page'))
      if (!pageMargin) out.push(`${d.property}: ${d.value}`)
    }
  }
  return out
}

/** U3: an exact calc(Nrem / 14) outside a custom property. */
function roundedCalcOffenders(source: string): string[] {
  return declarations(stripCssComments(source))
    .filter((d) => EXACT_CALC.test(d.value) && !d.property.startsWith('--'))
    .map((d) => `${d.property}: ${d.value}`)
}

/** Tailwind's installed breakpoints, as written in its theme. */
function tailwindBreakpoints(): Map<string, string> {
  const theme = readFileSync(join(process.cwd(), 'node_modules/tailwindcss/theme.css'), 'utf8')
  const map = new Map<string, string>()
  for (const m of theme.matchAll(/--breakpoint-(\w+):\s*([\d.]+rem)/g))
    map.set(m[1] as string, m[2] as string)
  return map
}

/** U6: matchMedia calls whose argument is not a Tailwind breakpoint query. */
function matchMediaOffenders(code: string, allowed: Set<string>): string[] {
  const out: string[] = []
  for (const m of code.matchAll(/matchMedia\(\s*((['"`])(?:(?!\2).)*\2|[^)]*?)\s*\)/g)) {
    const arg = m[1] as string
    const literal = /^(['"`])((?:(?!\1).)*)\1$/.exec(arg)
    if (!literal) {
      out.push(`matchMedia(${arg})`)
      continue
    }
    const query = literal[2] as string
    if (!/width/.test(query)) continue
    const width = /^\((?:min-width:\s*|width\s*>=\s*)([\d.]+rem)\)$/.exec(query)
    if (!width || !allowed.has(width[1] as string)) out.push(`matchMedia(${arg})`)
  }
  return out
}

const GLOBALS = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
const GLOBALS_CSS = stripCssComments(GLOBALS)

describe('MECH-02 U1: no length in a media prelude', () => {
  it('flags a px or rem width query', () => {
    expect(mediaLengthOffenders('@media (min-width: 640px) {}')).toHaveLength(1)
    expect(mediaLengthOffenders('@media (width >= 48rem) {}')).toHaveLength(1)
  })

  it('passes feature queries', () => {
    expect(mediaLengthOffenders('@media (prefers-reduced-motion: reduce) {}')).toEqual([])
    expect(mediaLengthOffenders('@media print {}')).toEqual([])
    expect(mediaLengthOffenders('@media (hover: hover) {}')).toEqual([])
  })

  it('finds none in src CSS', () => {
    const offenders = cssFiles('src').flatMap((file) =>
      mediaLengthOffenders(readFileSync(file, 'utf8')).map(
        (o) => `${relative(process.cwd(), file)}: ${o}`
      )
    )
    expect(offenders).toEqual([])
  })
})

describe('MECH-02 U2: px only on the allow-list', () => {
  it('flags px outside the allow-list', () => {
    expect(unitOffenders('.x { padding: 4px }')).toHaveLength(1)
    expect(unitOffenders('.x { transform: translateY(-2px) }')).toHaveLength(1)
    expect(unitOffenders('@theme { --chart-height-sm: 250px }')).toHaveLength(1)
    expect(unitOffenders('@theme { --size-foo: 44px }')).toHaveLength(1)
    expect(unitOffenders('.x { margin: 0.5in }')).toHaveLength(1)
  })

  it('passes borders, outlines, shadows and the page box', () => {
    expect(unitOffenders('.x { border: 1px solid red }')).toEqual([])
    expect(unitOffenders('.x { outline-offset: 2px }')).toEqual([])
    expect(unitOffenders('@theme { --shadow-sm: 0 1px 2px red }')).toEqual([])
    expect(unitOffenders('@media print { @page { margin: 0.5in } }')).toEqual([])
  })

  it('finds none outside the allow-list in src CSS', () => {
    const offenders = cssFiles('src').flatMap((file) =>
      unitOffenders(readFileSync(file, 'utf8')).map((o) => `${relative(process.cwd(), file)}: ${o}`)
    )
    expect(offenders).toEqual([])
  })
})

describe('MECH-02 U3: exact calc only in a custom property', () => {
  it('flags the calc in an ordinary declaration', () => {
    expect(roundedCalcOffenders('.x { min-height: calc(250rem / 14) }')).toHaveLength(1)
    expect(roundedCalcOffenders('.x { transform: translateY(calc(-2rem / 14)) }')).toHaveLength(1)
  })

  it('passes a custom property', () => {
    expect(roundedCalcOffenders('@theme { --x: calc(250rem / 14) }')).toEqual([])
  })

  it('finds none in src CSS', () => {
    const offenders = cssFiles('src').flatMap((file) =>
      roundedCalcOffenders(readFileSync(file, 'utf8')).map(
        (o) => `${relative(process.cwd(), file)}: ${o}`
      )
    )
    expect(offenders).toEqual([])
  })
})

describe('MECH-02 U4: the swap kept every value', () => {
  const rules = parse(GLOBALS_CSS)
  const decls = declarations(GLOBALS_CSS)
  const inRule = (selector: string, parent: string | null, property: string): string | undefined =>
    decls.find(
      (d) =>
        d.property === property &&
        d.context.at(-1) === selector &&
        (parent === null
          ? d.context.length === 1
          : d.context.length === 2 && d.context[0] === parent)
    )?.value

  it('keeps the container padding on sm and lg', () => {
    expect(inRule('.portfolio-container', '@variant sm', 'padding-inline')).toBe('1.5rem')
    expect(inRule('.portfolio-container', '@variant lg', 'padding-inline')).toBe('2rem')
  })

  it('keeps the text sizes on md', () => {
    const expected: [string, string][] = [
      ['.heading-page', 'var(--font-size-7xl)'],
      ['.text-body', 'var(--font-size-lg)'],
      ['.text-body-lg', 'var(--font-size-xl)'],
      ['.text-body-sm', 'var(--font-size-base)'],
    ]
    for (const [selector, value] of expected) {
      const rule = rules.find(
        (r) => r.selector === selector && r.parents.length === 1 && r.parents[0] === '@variant md'
      )
      expect(rule, `${selector} inside @variant md`).toBeDefined()
      expect(inRule(selector, '@variant md', 'font-size')).toBe(value)
    }
  })

  it('declares exact chart heights in @theme', () => {
    const theme = decls.filter((d) => d.context.length === 1 && d.context[0] === '@theme')
    const heights = new Map(theme.map((d) => [d.property, d.value]))
    expect(heights.get('--chart-height-sm')).toBe('calc(250rem / 14)')
    expect(heights.get('--chart-height-md')).toBe('calc(350rem / 14)')
    expect(heights.get('--chart-height-lg')).toBe('calc(400rem / 14)')
    expect(heights.get('--chart-height-xl')).toBe('calc(450rem / 14)')
  })

  it('declares the two offsets in the unlayered :root and consumes them', () => {
    expect(inRule(':root', null, '--hover-lift-offset')).toBe('calc(-2rem / 14)')
    expect(inRule(':root', null, '--fade-in-up-offset')).toBe('calc(20rem / 14)')
    expect(inRule('.hover-lift:hover', null, 'transform')).toBe(
      'translateY(var(--hover-lift-offset))'
    )
    const from = decls.find(
      (d) =>
        d.property === 'transform' &&
        d.context.at(-1) === 'from' &&
        d.context.includes('@keyframes fade-in-up')
    )
    expect(from?.value).toBe('translateY(var(--fade-in-up-offset))')
  })
})

describe('MECH-02 U5: breakpoints are Tailwind defaults', () => {
  it('declares no --breakpoint-* in src CSS', () => {
    const offenders = cssFiles('src').filter((file) =>
      declarations(stripCssComments(readFileSync(file, 'utf8'))).some((d) =>
        d.property.startsWith('--breakpoint-')
      )
    )
    expect(offenders.map((f) => relative(process.cwd(), f))).toEqual([])
  })

  it('has sm, md and lg at 40, 48 and 64rem in the installed theme', () => {
    const bp = tailwindBreakpoints()
    expect(bp.get('sm')).toBe('40rem')
    expect(bp.get('md')).toBe('48rem')
    expect(bp.get('lg')).toBe('64rem')
  })
})

describe('MECH-02 U6: JS media queries use Tailwind breakpoints', () => {
  const allowed = new Set(tailwindBreakpoints().values())

  it('flags px, non-literal and max-width queries', () => {
    expect(matchMediaOffenders("window.matchMedia('(min-width: 768px)')", allowed)).toHaveLength(1)
    expect(matchMediaOffenders('window.matchMedia(query)', allowed)).toHaveLength(1)
    expect(matchMediaOffenders("window.matchMedia('(max-width: 48rem)')", allowed)).toHaveLength(1)
  })

  it('passes a Tailwind breakpoint and a feature query', () => {
    expect(matchMediaOffenders("window.matchMedia('(min-width: 48rem)')", allowed)).toEqual([])
    expect(
      matchMediaOffenders("window.matchMedia('(prefers-reduced-motion: reduce)')", allowed)
    ).toEqual([])
  })

  it('finds only Tailwind breakpoints in src', () => {
    const offenders = walk('src').flatMap((file) =>
      matchMediaOffenders(lex(readFileSync(file, 'utf8')).code, allowed).map(
        (o) => `${rel(file)}: ${o}`
      )
    )
    expect(offenders).toEqual([])
  })
})
