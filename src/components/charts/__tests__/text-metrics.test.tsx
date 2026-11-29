// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { estimatedTextMetrics, measureTextMetrics, useTextMetrics } from '../text-metrics'

/** A 2D context stand-in: every character is 6px wide, font box ascent 12 / descent 3. */
class FakeOffscreenCanvas {
  fonts: string[] = []
  getContext() {
    const fonts = this.fonts
    return {
      set font(value: string) {
        fonts.push(value)
      },
      measureText: (text: string) => ({
        width: text.length * 6,
        fontBoundingBoxAscent: 12,
        fontBoundingBoxDescent: 3,
      }),
    }
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('measureTextMetrics', () => {
  it('measures widths and the font box with a 2D OffscreenCanvas in the given font', () => {
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
    const m = measureTextMetrics('normal 400 12px "Spline Sans"')
    expect(m).not.toBeNull()
    expect(m?.width('Accuracy')).toBe(48)
    expect(m?.ascent).toBe(12)
    expect(m?.descent).toBe(3)
  })

  it('returns null where there is no OffscreenCanvas (jsdom, old browsers)', () => {
    vi.stubGlobal('OffscreenCanvas', undefined)
    expect(measureTextMetrics('12px sans-serif')).toBeNull()
  })
})

describe('estimatedTextMetrics', () => {
  it('gives every radar word more room than 12px Spline Sans needs', () => {
    // Widest per-character words of the radar, measured in Chromium.
    const measured: Record<string, number> = { Enablement: 65.8, Customer: 54.2, Lead: 26.27 }
    const est = estimatedTextMetrics(12)
    for (const [word, px] of Object.entries(measured)) expect(est.width(word)).toBeGreaterThan(px)
    expect(est.ascent + est.descent).toBeGreaterThanOrEqual(15)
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
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
    seen.length = 0
    render(<MetricsProbe probe="ab" />)
    expect(seen[0]).toBeUndefined()
    expect(seen.at(-1)).toBe(12)
  })

  it('falls back to the estimate when nothing can be measured', () => {
    vi.stubGlobal('OffscreenCanvas', undefined)
    seen.length = 0
    render(<MetricsProbe probe="abcd" />)
    expect(seen.at(-1)).toBe(estimatedTextMetrics(12).width('abcd'))
  })
})
