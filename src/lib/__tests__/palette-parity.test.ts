// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { palette, PALETTE_TOKENS } from '../palette'
import { contrast, hexToRgb, oklchToSrgb, readGlobalsCss, toHex, tokenSpec } from './color-math'

/**
 * CHART-04: every resolved hex in src/lib/palette.ts equals the naive-clip
 * sRGB conversion of its globals.css token within 1 per channel.
 */
const css = readGlobalsCss()

function channelDrift(hex: string, spec: string): number {
  const a = hexToRgb(hex)
  const b = oklchToSrgb(spec)
  return Math.max(...a.map((v, i) => Math.abs(Math.round(v * 255) - Math.round(b[i]! * 255))))
}

const keys = Object.keys(palette) as Array<keyof typeof palette>

describe('palette parity with globals.css', () => {
  for (const key of keys) {
    it(`${key} matches ${PALETTE_TOKENS[key]}`, () => {
      const spec = tokenSpec(css, PALETTE_TOKENS[key])
      const drift = channelDrift(palette[key], spec)
      expect(
        drift,
        `${key}: ${palette[key]} vs ${toHex(oklchToSrgb(spec))} (${PALETTE_TOKENS[key]})`
      ).toBeLessThanOrEqual(1)
    })
  }

  it('palette and PALETTE_TOKENS have identical key sets', () => {
    expect(Object.keys(PALETTE_TOKENS).sort()).toEqual([...keys].sort())
  })

  it('anchors chart-1 to the hex og/route.tsx already ships', () => {
    expect(toHex(oklchToSrgb(tokenSpec(css, '--color-chart-1')))).toBe('#003b75')
  })

  it('catches drift (seeded legacy chart hex)', () => {
    expect(channelDrift('#1e4a7d', tokenSpec(css, '--color-primary'))).toBeGreaterThan(1)
  })

  describe('palette text roles reach 4.5:1', () => {
    const text = ['foreground', 'mutedForeground', 'accentText', 'primary'] as const
    const surfaces = ['background', 'card'] as const
    for (const fg of text) {
      for (const bg of surfaces) {
        it(`${fg} on ${bg}`, () => {
          const ratio = contrast(hexToRgb(palette[fg]), hexToRgb(palette[bg]))
          expect(ratio, `${fg} on ${bg} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
        })
      }
    }
  })
})
