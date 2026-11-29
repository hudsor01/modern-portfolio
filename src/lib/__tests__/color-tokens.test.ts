// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { contrast, oklchToSrgb, over, type RGB, readGlobalsCss, tokenSpec } from './color-math'

/**
 * A11Y-02: pins the 12px floor tokens and WCAG contrast of the copper text
 * tokens. Tints are composited in gamma-encoded sRGB at the stated alpha.
 */
const css = readGlobalsCss()

const c = (name: string) => oklchToSrgb(tokenSpec(css, name))
const token = (name: string) => tokenSpec(css, name)
const WHITE: RGB = [1, 1, 1]
const card = c('--color-card')
const background = c('--color-background')
const muted = c('--color-muted')
const accent = c('--color-accent')
const warning = c('--color-warning')

describe('type floor tokens', () => {
  it('sets a 12px floor at the 14px root', () => {
    expect(css).toContain('--text-xs: calc(12rem / 14)')
    expect(css).toContain('--text-xs--line-height: calc(16 / 12)')
    expect(css).toContain('--font-size-xs: calc(12rem / 14)')
    expect(css).toContain('--font-size-sm: calc(12rem / 14)')
  })

  it('leaves accent-foreground unchanged', () => {
    expect(css).toContain('--color-accent-foreground: oklch(0.15 0.02 250)')
  })

  it('defines the copper text tokens', () => {
    expect(token('--color-accent-text')).toBe('0.48 0.12 55')
    expect(token('--color-warning-text')).toBe('0.48 0.12 55')
  })
})

describe('contrast pins (>= 4.5:1)', () => {
  const accentText = () => c('--color-accent-text')
  const warningText = () => c('--color-warning-text')
  const cases: Array<[string, () => RGB, () => RGB]> = [
    ['white on accent fill', () => WHITE, () => accent],
    ['accent-text on card', accentText, () => card],
    ['accent-text on background', accentText, () => background],
    ['accent-text on muted', accentText, () => muted],
    ['accent-text on card+accent@8%', accentText, () => over(accent, card, 0.08)],
    ['accent-text on background+accent@8%', accentText, () => over(accent, background, 0.08)],
    ['accent-text on card+accent@10%', accentText, () => over(accent, card, 0.1)],
    ['accent-text on card+accent@15%', accentText, () => over(accent, card, 0.15)],
    ['warning-text on background+warning@10%', warningText, () => over(warning, background, 0.1)],
    ['warning-text on background+warning@20%', warningText, () => over(warning, background, 0.2)],
    ['warning-text on card+warning@20%', warningText, () => over(warning, card, 0.2)],
    ['primary on background', () => c('--color-primary'), () => background],
    ['primary-hover on background', () => c('--color-primary-hover'), () => background],
    ['muted-foreground on muted', () => c('--color-muted-foreground'), () => muted],
  ]
  for (const [name, fg, bg] of cases) {
    const shown = contrast(fg(), bg()).toFixed(2)
    it(`${name} (${shown}:1)`, () => {
      const ratio = contrast(fg(), bg())
      expect(ratio, `${name} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
    })
  }
})
