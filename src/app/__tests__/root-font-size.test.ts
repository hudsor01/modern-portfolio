// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { declarations, parse, stripCssComments } from './css-rules'

/**
 * MECH-03: the 14px root. R1 the html rule sets font-size exactly once, to
 * var(--font-size-base, 0.875rem); R2 --font-size-base is 0.875rem and declared once;
 * R3 nothing else sets font-size on html or :root; R4 the html rule explains itself;
 * R5 the 14px assumption in the sub-12px guard and every calc(Nrem / 14) agree.
 */

const EXPECTED_VALUE = 'var(--font-size-base, 0.875rem)'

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

/** R1: the font-size declarations of the html rule(s) directly inside @layer base. */
function baseHtmlFontSizes(source: string): string[] {
  return declarations(stripCssComments(source))
    .filter(
      (d) =>
        d.property === 'font-size' &&
        d.context.length === 2 &&
        d.context[0] === '@layer base' &&
        d.context[1] === 'html'
    )
    .map((d) => d.value)
}

/** R2: every declaration of --font-size-base, with its context. */
function fontSizeBaseDeclarations(source: string): { value: string; context: string[] }[] {
  return declarations(stripCssComments(source))
    .filter((d) => d.property === '--font-size-base')
    .map((d) => ({ value: d.value, context: d.context }))
}

/** R3: font-size declarations on html/:root other than the one base rule. */
function strayRootFontSizes(source: string): string[] {
  const out: string[] = []
  for (const d of declarations(stripCssComments(source))) {
    if (d.property !== 'font-size') continue
    const head = d.context.at(-1) as string
    const selectors = head.split(',').map((s) => s.trim())
    if (!selectors.some((s) => s === 'html' || s === ':root')) continue
    const isBase =
      d.context.length === 2 &&
      d.context[0] === '@layer base' &&
      d.context[1] === 'html' &&
      d.value === EXPECTED_VALUE
    if (!isBase) out.push(`${d.context.join(' > ')}: font-size: ${d.value}`)
  }
  return out
}

/** R4: the raw (comment-kept) text of the html rule in @layer base. */
function baseHtmlRuleRaw(source: string): string | undefined {
  const rule = parse(source).find(
    (r) => r.selector === 'html' && r.parents.join() === '@layer base'
  )
  return rule?.body
}

/** R5: divisors of every calc(<n>rem / <d>). */
function calcDivisors(source: string): string[] {
  return [
    ...stripCssComments(source).matchAll(/calc\(\s*-?\d+(?:\.\d+)?rem\s*\/\s*([\d.]+)\s*\)/g),
  ].map((m) => m[1] as string)
}

const GLOBALS = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')

describe('MECH-03 R1: one html font-size, from the token', () => {
  it('flags a changed value', () => {
    const scratch = '@layer base { html { font-size: 1rem } }'
    expect(baseHtmlFontSizes(scratch)).toEqual(['1rem'])
    expect(baseHtmlFontSizes(scratch)).not.toEqual([EXPECTED_VALUE])
  })

  it('flags a duplicate declaration', () => {
    const scratch = `@layer base { html { font-size: ${EXPECTED_VALUE}; font-size: 16px } }`
    expect(baseHtmlFontSizes(scratch)).toHaveLength(2)
  })

  it('holds in globals.css', () => {
    expect(baseHtmlFontSizes(GLOBALS)).toEqual([EXPECTED_VALUE])
  })
})

describe('MECH-03 R2: --font-size-base is 0.875rem, declared once', () => {
  it('sees a second declaration', () => {
    const scratch = '@theme { --font-size-base: 0.875rem } :root { --font-size-base: 1rem }'
    expect(fontSizeBaseDeclarations(scratch)).toHaveLength(2)
  })

  it('holds across src CSS', () => {
    const all = cssFiles('src').flatMap((file) =>
      fontSizeBaseDeclarations(readFileSync(file, 'utf8'))
    )
    expect(all).toEqual([{ value: '0.875rem', context: ['@theme'] }])
  })
})

describe('MECH-03 R3: nothing else sets font-size on html or :root', () => {
  it('flags a media-query override and a :root rule', () => {
    expect(
      strayRootFontSizes('@media (min-width: 40rem) { html { font-size: 16px } }')
    ).toHaveLength(1)
    expect(strayRootFontSizes(':root { font-size: 15px }')).toHaveLength(1)
  })

  it('passes unrelated html declarations and the base rule', () => {
    expect(strayRootFontSizes('@media print { html { print-color-adjust: exact } }')).toEqual([])
    expect(strayRootFontSizes(`@layer base { html { font-size: ${EXPECTED_VALUE} } }`)).toEqual([])
  })

  it('finds none in src CSS', () => {
    const offenders = cssFiles('src').flatMap((file) =>
      strayRootFontSizes(readFileSync(file, 'utf8')).map(
        (o) => `${relative(process.cwd(), file)}: ${o}`
      )
    )
    expect(offenders).toEqual([])
  })
})

describe('MECH-03 R4: the html rule explains the 14px root', () => {
  it('reads the raw rule body, comments kept', () => {
    expect(baseHtmlRuleRaw('@layer base { html { font-size: 1rem } }')).not.toContain('14px')
  })

  it('mentions 14px and the guard', () => {
    const raw = baseHtmlRuleRaw(GLOBALS) as string
    expect(raw).toContain('14px')
    expect(raw).toContain('root-font-size.test.ts')
  })
})

describe('MECH-03 R5: the 14px assumption is shared', () => {
  it('is 14px at 0.875rem of 16px', () => {
    expect(0.875 * 16).toBe(14)
  })

  it('matches ROOT_PX in the sub-12px guard', () => {
    const guard = readFileSync(
      join(process.cwd(), 'src/lib/__tests__/no-sub-12px-text.test.ts'),
      'utf8'
    )
    expect(guard).toContain('const ROOT_PX = 14')
  })

  it('flags a calc with another divisor', () => {
    expect(calcDivisors('.x { --a: calc(12rem / 16) }')).toEqual(['16'])
  })

  it('divides by 14 everywhere in globals.css', () => {
    const divisors = calcDivisors(GLOBALS)
    expect(divisors.length).toBeGreaterThan(0)
    expect(divisors.filter((d) => d !== '14')).toEqual([])
  })
})
