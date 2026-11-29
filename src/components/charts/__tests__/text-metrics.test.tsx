// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  chartFont,
  ESTIMATE_ADVANCE_EM,
  estimatedTextMetrics,
  measureTextMetrics,
  useTextMetrics,
} from '../text-metrics'

/** A 2D context stand-in: every character 6px wide, font box ascent 12 / descent 3. */
function fakeContext(fonts: string[]) {
  return {
    set font(value: string) {
      fonts.push(value)
    },
    measureText: (text: string) => ({
      width: [...text].length * 6,
      fontBoundingBoxAscent: 12,
      fontBoundingBoxDescent: 3,
    }),
  }
}

/** Gives every document canvas the fake context (jsdom has no 2D canvas). */
function stubCanvas(): string[] {
  const fonts: string[] = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => fakeContext(fonts) as unknown as CanvasRenderingContext2D
  )
  return fonts
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('chartFont', () => {
  it('builds the font shorthand at the requested size and reads letter-spacing in px', () => {
    const cs = {
      fontStyle: 'normal',
      fontWeight: '400',
      fontFamily: '"Spline Sans", sans-serif',
      letterSpacing: '0.5px',
    }
    expect(chartFont(cs, 12)).toEqual({
      font: 'normal 400 12px "Spline Sans", sans-serif',
      letterSpacing: 0.5,
    })
    expect(chartFont({ ...cs, letterSpacing: 'normal' }, 12).letterSpacing).toBe(0)
  })
})

describe('measureTextMetrics', () => {
  it('measures widths and the font box with a document canvas in the given font', () => {
    const fonts = stubCanvas()
    const m = measureTextMetrics('normal 400 12px "Spline Sans"')
    expect(fonts).toEqual(['normal 400 12px "Spline Sans"'])
    expect(m?.width('Accuracy')).toBe(48)
    expect(m?.ascent).toBe(12)
    expect(m?.descent).toBe(3)
  })

  it('adds letter-spacing after every character, as SVG text applies it', () => {
    stubCanvas()
    expect(measureTextMetrics('12px x', 0.5)?.width('Accuracy')).toBe(48 + 8 * 0.5)
    // Seeded: without the spacing the word would be measured 4px narrow.
    expect(measureTextMetrics('12px x')?.width('Accuracy')).toBeLessThan(52)
  })

  it('returns null where there is no 2D canvas', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(measureTextMetrics('12px sans-serif')).toBeNull()
  })
})

describe('estimatedTextMetrics', () => {
  it('gives every character ESTIMATE_ADVANCE_EM, above the widest measured glyph, plus spacing', () => {
    const est = estimatedTextMetrics(12, 1)
    // Widest printable ASCII glyph at 12px: 'W' 0.945em (Spline Sans), '@' 1.029em (fallback).
    expect(ESTIMATE_ADVANCE_EM).toBeGreaterThan(1.029)
    expect(est.width('WWW')).toBeCloseTo(3 * (ESTIMATE_ADVANCE_EM * 12 + 1), 9)
    expect(est.ascent + est.descent).toBeGreaterThanOrEqual(15)
  })

  it('is wider than every radar word as 12px Spline Sans measures it', () => {
    const measured: Record<string, number> = { Enablement: 65.8, Customer: 54.2, Lead: 26.27 }
    const est = estimatedTextMetrics(12)
    for (const [word, px] of Object.entries(measured)) expect(est.width(word)).toBeGreaterThan(px)
  })
})

/** Renders `useTextMetrics` and records the width of `probe` it reports on each render. */
const seen: Array<number | undefined> = []
function MetricsProbe({ probe }: { probe: string }) {
  const ref = useRef<HTMLDivElement>(null)
  seen.push(useTextMetrics(ref, 12)?.width(probe))
  return <div ref={ref} style={{ fontFamily: 'Spline Sans', fontWeight: 400 }} />
}

describe('useTextMetrics', () => {
  it('measures the font its element computes, at the requested size, before paint', () => {
    const fonts = stubCanvas()
    seen.length = 0
    render(<MetricsProbe probe="ab" />)
    expect(seen[0]).toBeUndefined()
    expect(seen.at(-1)).toBe(12)
    expect(fonts.at(-1)).toMatch(/ 12px .*Spline Sans/)
  })

  it('falls back to the estimate when nothing can be measured', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    seen.length = 0
    render(<MetricsProbe probe="abcd" />)
    expect(seen.at(-1)).toBe(estimatedTextMetrics(12).width('abcd'))
  })
})
