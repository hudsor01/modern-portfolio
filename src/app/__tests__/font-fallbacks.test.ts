// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { closing, properties } from '../../lib/__tests__/source-scan'
import { declarations, stripCssComments } from './css-rules'

/**
 * MECH-04 (source side; the served build is checked in e2e/css-mechanics.spec.ts, since
 * vitest runs without a build). F1 layout.tsx loads the three families through
 * next/font/google with display swap, the expected variables and next/font's default
 * metric-adjusted fallback (adjustFontFallback absent or true); F2 every font-family
 * stack starts with a next/font variable; F3 the removed size and z-index tokens stay
 * removed and every @theme --size-* / --z-* token has a consumer in production source
 * (tests do not count: a fixture naming a token does not keep it alive).
 */

const FONTS: [call: string, variable: string][] = [
  ['Playfair_Display', '--font-playfair'],
  ['Spline_Sans', '--font-spline'],
  ['Roboto_Mono', '--font-roboto-mono'],
]

/** The object literal passed to `name({ … })`, as a property map. */
function callOptions(src: string, name: string): Map<string, string> | undefined {
  const at = src.search(new RegExp(`(?<![\\w$])${name}\\(\\s*\\{`))
  if (at === -1) return undefined
  const brace = src.indexOf('{', at)
  return properties(src.slice(brace, closing(src, brace) + 1))
}

/** F1: what is wrong with one font call's options. */
function fontCallOffenders(options: Map<string, string> | undefined, variable: string): string[] {
  if (!options) return ['call missing']
  const out: string[] = []
  if (options.get('display') !== "'swap'") out.push(`display is ${options.get('display')}`)
  if (options.get('variable') !== `'${variable}'`)
    out.push(`variable is ${options.get('variable')}`)
  const adjust = options.get('adjustFontFallback')
  if (adjust !== undefined && adjust !== 'true') out.push(`adjustFontFallback is ${adjust}`)
  return out
}

/** F2: font-family declarations whose first stack item is not a next/font variable. */
function stackOffenders(source: string): string[] {
  const first = FONTS.map(([, v]) => `var(${v})`)
  return declarations(stripCssComments(source))
    .filter((d) => d.property === 'font-family')
    .filter((d) => !first.includes((d.value.split(',')[0] as string).trim()))
    .map((d) => `${d.context.at(-1)}: font-family: ${d.value}`)
}

function srcFiles(): string[] {
  const out: string[] = []
  const visit = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) visit(full)
      else if (/\.(ts|tsx|css)$/.test(name)) out.push(full)
    }
  }
  visit(join(process.cwd(), 'src'))
  return out
}

/** Token families F3 covers. Neither mints a Tailwind utility (z-* reads --z-index-*),
 * so a reference is the only thing that keeps one alive. */
const TOKEN_FAMILIES = ['--size-', '--z-']

/** F3: @theme tokens of TOKEN_FAMILIES with no reference outside their own declaration. */
function deadThemeTokens(themeCss: string, consumers: string[]): string[] {
  const tokens = declarations(stripCssComments(themeCss))
    .filter(
      (d) =>
        d.context.length === 1 &&
        d.context[0] === '@theme' &&
        TOKEN_FAMILIES.some((family) => d.property.startsWith(family))
    )
    .map((d) => d.property)
  return tokens.filter((name) => {
    const reference = new RegExp(`${name}(?![\\w-])(?!\\s*:)`)
    return !consumers.some((text) => reference.test(text))
  })
}

const LAYOUT = readFileSync(join(process.cwd(), 'src/app/layout.tsx'), 'utf8')
const GLOBALS = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')

describe('MECH-04 F1: next/font options in layout.tsx', () => {
  it('flags adjustFontFallback: false and a non-swap display', () => {
    const fixture = (body: string) =>
      callOptions(`const f = Fixture_Font({ ${body} })`, 'Fixture_Font')
    expect(
      fontCallOffenders(
        fixture("display: 'swap', variable: '--font-x', adjustFontFallback: false"),
        '--font-x'
      )
    ).toHaveLength(1)
    expect(
      fontCallOffenders(fixture("display: 'block', variable: '--font-x'"), '--font-x')
    ).toHaveLength(1)
    expect(
      fontCallOffenders(fixture("display: 'swap', variable: '--font-y'"), '--font-x')
    ).toHaveLength(1)
    expect(fontCallOffenders(undefined, '--font-x')).toHaveLength(1)
  })

  it('passes the expected shape', () => {
    const options = callOptions(
      "const f = Fixture_Font({ subsets: ['latin'], display: 'swap', variable: '--font-x' })",
      'Fixture_Font'
    )
    expect(fontCallOffenders(options, '--font-x')).toEqual([])
    const explicit = callOptions(
      "const f = Fixture_Font({ display: 'swap', variable: '--font-x', adjustFontFallback: true })",
      'Fixture_Font'
    )
    expect(fontCallOffenders(explicit, '--font-x')).toEqual([])
  })

  it('imports exactly the three families from next/font/google', () => {
    const imports = [...LAYOUT.matchAll(/import\s*\{([^}]*)\}\s*from\s*'next\/font\/google'/g)]
    expect(imports).toHaveLength(1)
    const names = (imports[0]?.[1] ?? '')
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean)
    expect(names.sort()).toEqual(FONTS.map(([call]) => call).sort())
  })

  for (const [call, variable] of FONTS) {
    it(`${call} uses display swap, ${variable} and the default fallback`, () => {
      expect(fontCallOffenders(callOptions(LAYOUT, call), variable)).toEqual([])
    })
  }

  it('applies the three variables on one <html> className', () => {
    const html = /<html\b[^>]*>/.exec(LAYOUT)?.[0] ?? ''
    for (const ident of ['playfair', 'splineSans', 'robotoMono'])
      expect(html).toContain(`\${${ident}.variable}`)
  })
})

describe('MECH-04 F2: font stacks start with a next/font variable', () => {
  it('flags a stack that leads with a system font', () => {
    expect(stackOffenders('.x { font-family: Georgia, var(--font-playfair) }')).toHaveLength(1)
  })

  it('passes a variable-first stack and ignores custom properties', () => {
    expect(stackOffenders('.x { font-family: var(--font-spline), system-ui }')).toEqual([])
    expect(stackOffenders('@theme { --font-family-sans: system-ui, sans-serif }')).toEqual([])
  })

  it('holds in globals.css', () => {
    expect(stackOffenders(GLOBALS)).toEqual([])
    const used = declarations(stripCssComments(GLOBALS))
      .filter((d) => d.property === 'font-family')
      .map((d) => (d.value.split(',')[0] as string).trim())
    for (const [, variable] of FONTS) expect(used).toContain(`var(${variable})`)
  })

  it('starts the @theme --font-sans stack with Spline', () => {
    const sans = declarations(stripCssComments(GLOBALS)).find(
      (d) => d.property === '--font-sans' && d.context[0] === '@theme'
    )
    expect((sans?.value ?? '').split(',')[0]?.trim()).toBe('var(--font-spline)')
  })
})

describe('MECH-04 F3: no dead size or z-index tokens', () => {
  it('flags a --size-* token with no consumer and passes one with a consumer', () => {
    const theme = '@theme { --size-foo: 1rem }'
    expect(deadThemeTokens(theme, [theme])).toEqual(['--size-foo'])
    const consumer = `const c = '${'min-h-('}--size-foo)'`
    expect(deadThemeTokens(theme, [theme, consumer])).toEqual([])
  })

  it('flags a --z-* token with no consumer and passes one referenced through var()', () => {
    const theme = '@theme { --z-foo: 10; --z-bar: 20 }'
    expect(deadThemeTokens(theme, [theme])).toEqual(['--z-foo', '--z-bar'])
    expect(deadThemeTokens(theme, [theme, '.x { z-index: var(--z-foo) }'])).toEqual(['--z-bar'])
  })

  it('keeps the removed tokens out of src', () => {
    const removed = [
      ...['touch-target', 'input-height', 'button-height'].map((n) => `--size-${n}`),
      ...['below', 'base', 'raised', 'overlay', 'dropdown', 'sticky', 'modal', 'popover']
        .concat(['tooltip', 'notification', 'maximum'])
        .map((n) => `--z-${n}`),
    ]
    const hits = srcFiles().flatMap((file) => {
      const text = readFileSync(file, 'utf8')
      return removed
        .filter((name) => text.includes(name))
        .map((name) => `${relative(process.cwd(), file)}: ${name}`)
    })
    expect(hits).toEqual([])
  })

  it('gives every @theme --size-* and --z-* token a consumer in production source', () => {
    const files = srcFiles()
      .filter((file) => !file.includes(`${sep}__tests__${sep}`))
      .map((file) => readFileSync(file, 'utf8'))
    expect(deadThemeTokens(GLOBALS, files)).toEqual([])
  })
})
