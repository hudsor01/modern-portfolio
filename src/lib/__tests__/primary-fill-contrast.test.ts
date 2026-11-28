// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, oklchToSrgb, over, readGlobalsCss, type RGB, tokenSpec } from './color-math'
import {
  classRegions,
  classTokenList,
  rel,
  splitVariants,
  stripComments,
  walk,
} from './source-scan'

/**
 * Guard for the primary fill's foreground: a solid `bg-primary` element must carry a text
 * colour that reads on the fill at rest and on CONTROL_HOVER.primary's `bg-primary-hover`.
 * Scroll-to-top shipped `text-foreground` on `bg-primary` (1.68:1, 1.40:1 on hover); axe
 * does not measure non-text contrast, so nothing else caught it.
 *
 * Measured from globals.css, so a token edit re-checks every pair. The minimum is 4.5:1
 * (WCAG 1.4.3, text), which also covers 1.4.11's 3:1 for icon-only controls.
 *
 * Unit: one className / cn() / cva() region. A region with an own-box `bg-primary` and at
 * least one own-box text colour passes when one of those colours reaches the minimum on
 * both fills (a ternary can hold the other branch's colour beside it, as the tag-count chip
 * does). Blind spots: a fill whose region names no text colour (decorative bars, dots) is not
 * checked, and classes assembled by interpolation are dropped by the token reader.
 */

const MIN = 4.5
const CSS = readGlobalsCss()
const WHITE: RGB = [1, 1, 1]
const BLACK: RGB = [0, 0, 0]

const color = (name: string): RGB => oklchToSrgb(tokenSpec(CSS, `--color-${name}`))
const FILLS: Array<[string, RGB]> = [
  ['bg-primary', color('primary')],
  ['bg-primary-hover', color('primary-hover')],
]

/** The rendered colour of an own-box `text-*` colour token, or null for sizes and unknowns. */
function textColor(utility: string): RGB | null {
  const m = utility.match(/^text-([a-z][\w-]*?)(?:\/(\d+))?$/)
  if (!m) return null
  const [, name, alpha] = m as unknown as [string, string, string | undefined]
  let rgb: RGB
  if (name === 'white') rgb = WHITE
  else if (name === 'black') rgb = BLACK
  else {
    try {
      rgb = color(name)
    } catch {
      return null
    }
  }
  return alpha === undefined ? rgb : over(rgb, FILLS[0]![1], Number(alpha) / 100)
}

const ownUtilities = (literals: string) =>
  classTokenList(literals)
    .map(splitVariants)
    .filter((t) => t.variants.length === 0)
    .map((t) => t.utility)

/**
 * Problems as `path:line text-a, text-b` for each failing primary-fill region, de-duplicated
 * (`className={cn(...)}` is read as two overlapping regions).
 */
function problems(path: string, source: string): string[] {
  const code = stripComments(source)
  const out = new Set<string>()
  for (const { index, literals } of classRegions(code)) {
    const own = ownUtilities(literals)
    if (!own.includes('bg-primary')) continue
    const texts = own.filter((u) => textColor(u) !== null)
    if (texts.length === 0) continue
    const passes = texts.some((u) =>
      FILLS.every(([, fill]) => contrast(textColor(u)!, fill) >= MIN)
    )
    if (!passes) out.add(`${path}:${code.slice(0, index).split('\n').length} ${texts.join(', ')}`)
  }
  return [...out]
}

const scanned = () =>
  walk('src')
    .map((f) => ({ path: rel(f), source: readFileSync(f, 'utf8') }))
    .filter((s) => !/(?:__tests__\/|\.test\.tsx?$)/.test(s.path))

const WHY = `a bg-primary fill needs text-primary-foreground (or another colour at >= ${MIN}:1 on bg-primary and bg-primary-hover)`

describe('primary fill foreground contrast', () => {
  it(`every bg-primary region carries a text colour at >= ${MIN}:1 at rest and on hover`, () => {
    expect(
      scanned().flatMap((s) => problems(s.path, s.source)),
      WHY
    ).toEqual([])
  })

  it('reaches scroll-to-top (the region is read and has a text colour)', () => {
    const path = 'src/components/layout/scroll-to-top.tsx'
    const code = stripComments(readFileSync(path, 'utf8'))
    const regions = classRegions(code)
      .map((r) => ownUtilities(r.literals))
      .filter((own) => own.includes('bg-primary'))
    expect(regions.length).toBeGreaterThan(0)
    expect(regions.every((own) => own.includes('text-primary-foreground'))).toBe(true)
  })

  it('measures the pairs it relies on', () => {
    const fg = color('foreground')
    const pf = color('primary-foreground')
    for (const [name, fill] of FILLS) {
      expect(contrast(fg, fill), `text-foreground on ${name}`).toBeLessThan(3)
      expect(contrast(pf, fill), `text-primary-foreground on ${name}`).toBeGreaterThanOrEqual(MIN)
    }
  })

  describe('seeded negatives (each is reported)', () => {
    const negatives: Array<[string, string]> = [
      ['text-foreground on bg-primary', `<button className="bg-primary text-foreground" />`],
      [
        'text-foreground on bg-primary inside cn()',
        `<button className={cn('p-3 bg-primary text-foreground', CONTROL_HOVER.primary)} />`,
      ],
      ['muted text on bg-primary', `<a className="bg-primary text-muted-foreground" />`],
      ['primary text on its own fill', `<a className="bg-primary text-primary" />`],
    ]
    for (const [name, source] of negatives) {
      it(name, () => {
        expect(problems('src/components/x.tsx', source)).toHaveLength(1)
      })
    }
  })

  describe('positive controls (left alone)', () => {
    const clean = (source: string) => expect(problems('src/components/x.tsx', source)).toEqual([])
    it('the primary foreground', () =>
      clean(`<a className="bg-primary text-primary-foreground" />`))
    it('white text', () => clean(`<a className="bg-primary text-white" />`))
    it('a ternary holding the other branch', () =>
      clean(
        "<span className={on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'} />"
      ))
    it('a decorative bar with no text colour', () => clean(`<div className="h-1 bg-primary" />`))
    it('a text size is not a colour', () =>
      clean(`<a className="bg-primary text-sm text-primary-foreground" />`))
    it('a tint is not the solid fill', () =>
      clean(`<a className="bg-primary/10 text-foreground" />`))
  })
})
