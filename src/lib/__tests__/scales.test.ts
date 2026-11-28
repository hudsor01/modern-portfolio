// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONTROL_PX, controlVariants, RADIUS_PX } from '@/components/ui/control'
import { MERGE_THEME, cn } from '@/lib/utils'
import { declarations, stripCssComments } from '../../app/__tests__/css-rules'
import { rel, walk } from './source-scan'

/**
 * Guard for SCALE-02 (audit findings C-05, C-06, C-07): one control height and
 * radius scale. S1 pins the @theme tokens to the pixel table, S2 pins cn() to
 * the same names, S3 pins the cva map. Later plans in this phase add the
 * heading (H) and legacy-control (S4-S6) sections.
 */
const CSS = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
const SIZES = ['sm', 'md', 'lg'] as const
const RADIUS_SIZE_NAMES = new Set(['none', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', 'full'])

function themeTokens(css: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const d of declarations(stripCssComments(css))) {
    if (d.context.length === 1 && d.context[0] === '@theme') out.set(d.property, d.value)
  }
  return out
}

function pxOf(value: string | undefined): number | null {
  const m = /^calc\((\d+)rem \/ 14\)$/.exec(value ?? '')
  return m ? Number(m[1]) : null
}

/** Control tokens the @theme block declares, as merge-config names. */
function scaleTokenSuffixes(css: string): { spacing: string[]; radius: string[] } {
  const tokens = [...themeTokens(css).keys()]
  return {
    spacing: tokens
      .filter((t) => t.startsWith('--height-control-'))
      .map((t) => t.slice('--height-'.length)),
    radius: tokens
      .filter((t) => t.startsWith('--radius-'))
      .map((t) => t.slice('--radius-'.length))
      .filter((n) => !RADIUS_SIZE_NAMES.has(n)),
  }
}

const productionSource = walk('src')
  .filter((f) => rel(f) !== 'src/app/globals.css')
  .map((f) => readFileSync(f, 'utf8'))

function consumed(utility: string): boolean {
  const re = new RegExp(`(?<![\\w-])${utility}(?![\\w-])`)
  return productionSource.some((src) => re.test(src))
}

function tokenSet(classes: string): Set<string> {
  return new Set(classes.split(/\s+/).filter(Boolean))
}

describe('S1 tokens', () => {
  const tokens = themeTokens(CSS)

  it.each(SIZES)('--height-control-%s equals the pixel table', (size) => {
    expect(pxOf(tokens.get(`--height-control-${size}`))).toBe(CONTROL_PX[size])
  })

  it('--radius-control equals the pixel table', () => {
    expect(pxOf(tokens.get('--radius-control'))).toBe(RADIUS_PX.control)
  })

  it('rejects a value that is not an exact calc(Nrem / 14)', () => {
    expect(pxOf('2.857rem')).toBeNull()
    expect(pxOf('40px')).toBeNull()
    expect(pxOf('calc(40rem / 14)')).toBe(40)
  })

  it.each(SIZES)('size %s has a production consumer', (size) => {
    expect(consumed(`h-control-${size}`) || consumed(`min-h-control-${size}`)).toBe(true)
  })

  it('rounded-control has a production consumer', () => {
    expect(consumed('rounded-control')).toBe(true)
  })

  it('token suffixes equal MERGE_THEME', () => {
    const found = scaleTokenSuffixes(CSS)
    expect(found.spacing).toEqual(MERGE_THEME.spacing)
    expect(found.radius).toEqual(MERGE_THEME.radius)
  })

  it('seeded: an extra --height-control-xl token breaks the equality', () => {
    const planted = `${CSS}\n@theme { --height-control-xl: calc(56rem / 14); }`
    expect(scaleTokenSuffixes(planted).spacing).not.toEqual(MERGE_THEME.spacing)
  })

  it('seeded: an extra role radius token breaks the equality', () => {
    const planted = `${CSS}\n@theme { --radius-card: calc(14rem / 14); }`
    expect(scaleTokenSuffixes(planted).radius).not.toEqual(MERGE_THEME.radius)
  })
})

describe('S2 merge', () => {
  it('collapses control heights and radii onto the later class', () => {
    expect(cn('h-control-md', 'h-control-sm')).toBe('h-control-sm')
    expect(cn('rounded-control', 'rounded-xl')).toBe('rounded-xl')
    expect(cn('h-control-md', 'h-12')).toBe('h-12')
    expect(cn('min-h-control-lg', 'min-h-[44px]')).toBe('min-h-[44px]')
  })

  it('keeps height and min-height apart', () => {
    expect(tokenSet(cn('h-control-md', 'min-h-control-md'))).toEqual(
      new Set(['h-control-md', 'min-h-control-md'])
    )
  })
})

describe('S3 map', () => {
  it('defaults to a fixed md control', () => {
    expect(tokenSet(controlVariants())).toEqual(new Set(['h-control-md', 'rounded-control']))
  })

  it('min fit uses min-height', () => {
    expect(tokenSet(controlVariants({ size: 'lg', fit: 'min' }))).toEqual(
      new Set(['min-h-control-lg', 'rounded-control'])
    )
  })

  it('pill shape is fully rounded', () => {
    expect(tokenSet(controlVariants({ size: 'sm', shape: 'pill' }))).toEqual(
      new Set(['h-control-sm', 'rounded-full'])
    )
  })

  it.each(
    SIZES.flatMap((size) =>
      (['control', 'pill'] as const).flatMap((shape) =>
        (['fixed', 'min'] as const).map((fit) => ({ size, shape, fit }))
      )
    )
  )(
    'size=$size shape=$shape fit=$fit yields exactly a height and a radius',
    ({ size, shape, fit }) => {
      const set = tokenSet(controlVariants({ size, shape, fit }))
      const height = `${fit === 'min' ? 'min-h' : 'h'}-control-${size}`
      const radius = shape === 'pill' ? 'rounded-full' : 'rounded-control'
      expect(set).toEqual(new Set([height, radius]))
    }
  )
})

/** Legacy control classes that the shared map replaces on the primitives. */
function legacyPrimitiveClasses(src: string): string[] {
  const found = src.match(/(?<![\w-])(?:h-(?:8|9|10)|size-(?:8|9|10)|rounded-md)(?![\w-])/g) ?? []
  return [...found, ...(/['"]icon(?:-\w+)?['"]\s*:/.test(src) ? ['icon size key'] : [])]
}

function between(src: string, from: string, to: string): string {
  const start = src.indexOf(from)
  const end = src.indexOf(to, start)
  expect(start).toBeGreaterThanOrEqual(0)
  expect(end).toBeGreaterThan(start)
  return src.slice(start, end)
}

describe('S4 primitives use the map', () => {
  const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8')
  const button = read('src/components/ui/button.tsx')
  const input = read('src/components/ui/input.tsx')
  const select = read('src/components/ui/select.tsx')

  it.each([
    ['button.tsx', button],
    ['input.tsx', input],
    ['select.tsx', select],
  ])('%s imports and calls controlVariants', (_n, src) => {
    expect(src).toContain("from './control'")
    expect(src).toContain('controlVariants(')
  })

  it('the buttonVariants literal has no legacy control classes', () => {
    expect(
      legacyPrimitiveClasses(between(button, 'const buttonVariants', 'function Button'))
    ).toEqual([])
  })

  it('input.tsx has no legacy control classes', () => {
    expect(legacyPrimitiveClasses(input)).toEqual([])
  })

  it('SelectTrigger has no legacy control classes', () => {
    expect(
      legacyPrimitiveClasses(between(select, 'const SelectTrigger', 'SelectTrigger.displayName'))
    ).toEqual([])
  })

  it('seeded: the detector reports both offenders', () => {
    const planted = "cva('rounded-md', { variants: { size: { default: 'h-9 px-4' } } })"
    expect(legacyPrimitiveClasses(planted)).toEqual(['rounded-md', 'h-9'])
  })
})
