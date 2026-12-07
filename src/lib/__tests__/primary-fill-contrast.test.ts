// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CONTROL_HOVER } from '../../components/ui/control'
import { contrast, oklchToSrgb, over, readGlobalsCss, type RGB, tokenSpec } from './color-math'
import {
  classRegions,
  classTokenList,
  literalsOf,
  scannedSources,
  splitVariants,
  stripComments,
} from './source-scan'

/**
 * Guard for solid fills' foreground: a `bg-primary` or `bg-destructive` element must carry a
 * text colour that reads on the fill at rest and on its hover fill (CONTROL_HOVER.primary's
 * `bg-primary-hover`, CONTROL_HOVER.destructive's `bg-destructive/90` over the page
 * background). Scroll-to-top shipped `text-foreground` on `bg-primary` (1.68:1, 1.40:1 on
 * hover) and Badge's destructive variant `text-foreground` on `bg-destructive`; axe does not
 * measure non-text contrast, so nothing else caught them.
 *
 * Measured from globals.css, so a token edit re-checks every pair. The minimum is 4.5:1
 * (WCAG 1.4.3, text), which also covers 1.4.11's 3:1 for icon-only controls.
 *
 * Unit: the string literal that names the fill, when that literal also names an own-box text
 * colour (a cva variant, a ternary branch); otherwise its whole className / cn() / cva()
 * region. The unit passes when one of its text colours reaches the minimum on both fills (a
 * ternary can hold the other branch's colour beside it, as the tag-count chip does), so a
 * sibling cva variant's colour can never vouch for this one. Blind spots: a fill whose region
 * names no text colour (decorative bars, dots) is not checked, and classes assembled by
 * interpolation are dropped by the token reader.
 */

const MIN = 4.5
const CSS = readGlobalsCss()
const WHITE: RGB = [1, 1, 1]
const BLACK: RGB = [0, 0, 0]

const color = (name: string): RGB => oklchToSrgb(tokenSpec(CSS, `--color-${name}`))

/** Each guarded solid fill with the colours it shows: at rest, then under its role's hover. */
const FILLS: Record<string, Array<[string, RGB]>> = {
  'bg-primary': [
    ['bg-primary', color('primary')],
    ['bg-primary-hover', color('primary-hover')],
  ],
  'bg-destructive': [
    ['bg-destructive', color('destructive')],
    ['bg-destructive/90', over(color('destructive'), color('background'), 0.9)],
  ],
}

/** The rendered colour of an own-box `text-*` colour token on `base`, or null for sizes and unknowns. */
function textColor(utility: string, base: RGB): RGB | null {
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
  return alpha === undefined ? rgb : over(rgb, base, Number(alpha) / 100)
}

const ownUtilities = (literals: string) =>
  classTokenList(literals)
    .map(splitVariants)
    .filter((t) => t.variants.length === 0)
    .map((t) => t.utility)

const textsOn = (own: string[], base: RGB) => own.filter((u) => textColor(u, base) !== null)

/**
 * Problems as `path:line bg-fill text-a, text-b` for each failing fill unit, de-duplicated
 * (`className={cn(...)}` is read as two overlapping regions).
 */
function problems(path: string, source: string): string[] {
  const code = stripComments(source)
  const out = new Set<string>()
  for (const { index, literals } of classRegions(code)) {
    const regionOwn = ownUtilities(literals)
    for (const [fill, shades] of Object.entries(FILLS)) {
      if (!regionOwn.includes(fill)) continue
      const base = shades[0]![1]
      const units = literalsOf(literals)
        .map(ownUtilities)
        .filter((own) => own.includes(fill))
        .map((own) => (textsOn(own, base).length > 0 ? own : regionOwn))
      for (const own of units) {
        const texts = textsOn(own, base)
        if (texts.length === 0) continue
        const passes = texts.some((u) =>
          shades.every(([, shade]) => contrast(textColor(u, shade)!, shade) >= MIN)
        )
        if (!passes)
          out.add(`${path}:${code.slice(0, index).split('\n').length} ${fill} ${texts.join(', ')}`)
      }
    }
  }
  return [...out]
}

const WHY = `a bg-primary fill needs text-primary-foreground and a bg-destructive fill text-white (or another colour at >= ${MIN}:1 on the fill at rest and on hover)`

describe('primary fill foreground contrast', () => {
  it(`every bg-primary / bg-destructive unit carries a text colour at >= ${MIN}:1 at rest and on hover`, () => {
    expect(
      scannedSources().flatMap((s) => problems(s.path, s.source)),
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
    for (const [name, fill] of FILLS['bg-primary']!) {
      expect(contrast(fg, fill), `text-foreground on ${name}`).toBeLessThan(3)
      expect(contrast(pf, fill), `text-primary-foreground on ${name}`).toBeGreaterThanOrEqual(MIN)
    }
    for (const [name, fill] of FILLS['bg-destructive']!) {
      expect(contrast(fg, fill), `text-foreground on ${name}`).toBeLessThan(MIN)
      expect(contrast(WHITE, fill), `text-white on ${name}`).toBeGreaterThanOrEqual(MIN)
    }
  })

  it('reaches Badge and Button destructive (the variant literal is the unit)', () => {
    for (const path of ['src/components/ui/badge.tsx', 'src/components/ui/button.tsx']) {
      const code = stripComments(readFileSync(path, 'utf8'))
      const units = classRegions(code)
        .flatMap((r) => literalsOf(r.literals))
        .map(ownUtilities)
        .filter((own) => own.includes('bg-destructive'))
      expect(units.length, path).toBeGreaterThan(0)
      expect(
        units.every((own) => own.includes('text-white')),
        path
      ).toBe(true)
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
      ['text-foreground on bg-destructive', `<span className="bg-destructive text-foreground" />`],
      [
        'a destructive cva variant with text-foreground beside a passing sibling variant',
        `const v = cva('px-2', { variants: { variant: { default: 'bg-primary text-primary-foreground', destructive: 'bg-destructive text-foreground [a&]:hover:bg-destructive/90' } } })`,
      ],
      [
        'a primary cva variant whose sibling carries the passing colour',
        `const v = cva('px-2', { variants: { variant: { default: 'bg-primary text-foreground', outline: 'text-primary-foreground' } } })`,
      ],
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
    it('white text on the destructive fill', () =>
      clean(`<button className={cn('bg-destructive text-white', CONTROL_HOVER.destructive)} />`))
    it('a destructive tint is not the solid fill', () =>
      clean(`<div className="bg-destructive/20 text-destructive" />`))
  })

  it('the expanded role keeps primary-foreground text on its open and open-hover fills (HDR-02)', () => {
    expect(CONTROL_HOVER.expanded.split(/\s+/).sort()).toEqual(
      [
        'aria-expanded:bg-primary',
        'aria-expanded:text-primary-foreground',
        'aria-expanded:border-primary',
        'aria-expanded:hover:bg-primary-hover',
        'aria-expanded:hover:border-primary-hover',
        'aria-expanded:hover:text-primary-foreground',
      ].sort()
    )
    const text = color('primary-foreground')
    expect(contrast(text, color('primary'))).toBeGreaterThanOrEqual(MIN)
    expect(contrast(text, color('primary-hover'))).toBeGreaterThanOrEqual(MIN)
  })
})
