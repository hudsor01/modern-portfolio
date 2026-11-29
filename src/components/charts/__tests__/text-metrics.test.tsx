// @vitest-environment jsdom
import { act, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  chartFont,
  ESTIMATE_ADVANCE_EM,
  estimatedAdvanceEm,
  estimatedTextMetrics,
  measureTextMetrics,
  useChartFrame,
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
  /** Widest glyph per class among printable ASCII, 12px, Spline Sans or its fallbacks (em). */
  const MEASURED = {
    lower: 0.585,
    lowerWide: 0.899,
    upper: 0.789,
    upperWide: 0.957,
    digit: 0.594,
    space: 0.282,
    other: 1.029,
  }

  it('bounds each character class by its widest measured glyph', () => {
    for (const [cls, em] of Object.entries(MEASURED)) {
      expect(ESTIMATE_ADVANCE_EM[cls as keyof typeof MEASURED], cls).toBeGreaterThanOrEqual(em)
    }
    expect(estimatedAdvanceEm('a')).toBe(ESTIMATE_ADVANCE_EM.lower)
    expect(estimatedAdvanceEm('m')).toBe(ESTIMATE_ADVANCE_EM.lowerWide)
    expect(estimatedAdvanceEm('A')).toBe(ESTIMATE_ADVANCE_EM.upper)
    expect(estimatedAdvanceEm('W')).toBe(ESTIMATE_ADVANCE_EM.upperWide)
    expect(estimatedAdvanceEm('7')).toBe(ESTIMATE_ADVANCE_EM.digit)
    expect(estimatedAdvanceEm(' ')).toBe(ESTIMATE_ADVANCE_EM.space)
    expect(estimatedAdvanceEm('@')).toBe(ESTIMATE_ADVANCE_EM.other)
    expect(estimatedAdvanceEm('é')).toBe(ESTIMATE_ADVANCE_EM.other)
  })

  it('sums the per-character bounds plus letter-spacing; a 1.3em line box', () => {
    const est = estimatedTextMetrics(12, 1)
    expect(est.width('Mw')).toBeCloseTo(
      (ESTIMATE_ADVANCE_EM.upperWide + ESTIMATE_ADVANCE_EM.lowerWide) * 12 + 2,
      9
    )
    expect(est.ascent + est.descent).toBeGreaterThanOrEqual(15)
  })

  it('is wider than every radar word as 12px Spline Sans measures it', () => {
    const measured: Record<string, number> = {
      Enablement: 65.8,
      Customer: 54.2,
      Lead: 26.27,
      Accuracy: 50.9,
    }
    const est = estimatedTextMetrics(12)
    for (const [word, px] of Object.entries(measured))
      expect(est.width(word), word).toBeGreaterThan(px)
  })
})

/** Renders `useChartFrame` and records every frame it reports. */
const frames: Array<ReturnType<typeof useChartFrame>> = []
function FrameProbe() {
  const ref = useRef<HTMLDivElement>(null)
  frames.push(useChartFrame(ref, 12))
  return <div ref={ref} style={{ fontFamily: 'Spline Sans', fontWeight: 400 }} />
}

/** A FontFaceSet stand-in whose chart font is loaded or not, with a controllable load. */
function stubFonts(loaded: boolean) {
  let finish: () => void = () => undefined
  const fonts = {
    check: vi.fn(() => loaded),
    load: vi.fn(
      () =>
        new Promise<FontFace[]>((resolve) => {
          finish = () => resolve([])
        })
    ),
  }
  Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
  return { fonts, finish: () => finish() }
}

const rect = (width: number, height: number) =>
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width,
    height,
  } as DOMRect)

describe('useChartFrame', () => {
  afterEach(() => {
    Reflect.deleteProperty(document, 'fonts')
  })

  it('reads the box size and the metrics of its font together, before paint', () => {
    const fontsSet = stubCanvas()
    rect(220, 287)
    frames.length = 0
    render(<FrameProbe />)
    expect(frames[0]).toBeNull()
    const frame = frames.at(-1)
    expect(frame).toMatchObject({ width: 220, height: 287 })
    expect(frame?.metrics.width('ab')).toBe(12)
    expect(fontsSet.at(-1)).toMatch(/ 12px .*Spline Sans/)
  })

  it('reads nothing until the chart font has loaded, then reads it once', async () => {
    stubCanvas()
    rect(220, 287)
    const { fonts, finish } = stubFonts(false)
    frames.length = 0
    render(<FrameProbe />)
    expect(frames.at(-1)).toBeNull()
    expect(fonts.load).toHaveBeenCalledWith(expect.stringMatching(/ 12px .*Spline Sans/))
    await act(async () => finish())
    expect(frames.at(-1)).toMatchObject({ width: 220, height: 287 })
  })

  it('reads at once when the chart font is already loaded', () => {
    stubCanvas()
    rect(220, 287)
    const { fonts } = stubFonts(true)
    frames.length = 0
    render(<FrameProbe />)
    expect(fonts.load).not.toHaveBeenCalled()
    expect(frames.at(-1)).not.toBeNull()
  })

  it('falls back to the estimate when nothing can be measured', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    rect(220, 287)
    frames.length = 0
    render(<FrameProbe />)
    expect(frames.at(-1)?.metrics.width('abcd')).toBe(estimatedTextMetrics(12).width('abcd'))
  })
})
