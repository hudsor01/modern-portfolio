'use client'

import { type RefObject, useLayoutEffect, useState } from 'react'

/** Chart-text metrics in px for one font: word widths and the line's font box. */
export interface TextMetrics {
  width: (text: string) => number
  ascent: number
  descent: number
}

/**
 * The CSS `font` shorthand for `fontPx` text in the family, weight and style `cs`
 * computes, and its letter-spacing in px (0 for `normal`). SVG text inherits all of these
 * from the chart's box, so they are what its tick labels render in.
 */
export function chartFont(
  cs: Pick<CSSStyleDeclaration, 'fontStyle' | 'fontWeight' | 'fontFamily' | 'letterSpacing'>,
  fontPx: number
): { font: string; letterSpacing: number } {
  const spacing = Number.parseFloat(cs.letterSpacing)
  return {
    font: `${cs.fontStyle} ${cs.fontWeight} ${fontPx}px ${cs.fontFamily}`,
    letterSpacing: Number.isFinite(spacing) ? spacing : 0,
  }
}

/**
 * Measures `font` with a document canvas, which resolves the document's web fonts in
 * every engine. Letter-spacing is added after each character, as SVG text applies it.
 * Returns null where there is no 2D canvas (jsdom). The font box is the canvas
 * `fontBoundingBox*`: the box SVG text renders in (12px Spline Sans: ascent 12,
 * descent 3, the 15px line of a rendered tick).
 */
export function measureTextMetrics(font: string, letterSpacing = 0): TextMetrics | null {
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return null
  ctx.font = font
  const size = Number.parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? '12')
  const probe = ctx.measureText('Hg')
  const widths = new Map<string, number>()
  return {
    width: (text) => {
      let w = widths.get(text)
      if (w === undefined) {
        w = ctx.measureText(text).width + letterSpacing * [...text].length
        widths.set(text, w)
      }
      return w
    },
    ascent: probe.fontBoundingBoxAscent ?? size,
    descent: probe.fontBoundingBoxDescent ?? size * 0.3,
  }
}

/**
 * Upper bounds on a character's advance, in em, by class: the widest glyph of each class
 * among printable ASCII, measured at 12px in Chromium, Firefox and WebKit in Spline Sans
 * and in its fallback stack, rounded up (measured: lowercase 0.585, 'm'/'w' 0.899,
 * uppercase 0.789, 'M'/'W' 0.957, digits 0.594, space 0.282, punctuation 1.029 for '@').
 */
export const ESTIMATE_ADVANCE_EM = {
  lower: 0.6,
  lowerWide: 0.92,
  upper: 0.8,
  upperWide: 0.98,
  digit: 0.6,
  space: 0.3,
  other: 1.05,
} as const

/** The estimate's advance for one character, in em. */
export function estimatedAdvanceEm(ch: string): number {
  if (/^[mw]$/.test(ch)) return ESTIMATE_ADVANCE_EM.lowerWide
  if (/^[a-z]$/.test(ch)) return ESTIMATE_ADVANCE_EM.lower
  if (/^[MW]$/.test(ch)) return ESTIMATE_ADVANCE_EM.upperWide
  if (/^[A-Z]$/.test(ch)) return ESTIMATE_ADVANCE_EM.upper
  if (/^\d$/.test(ch)) return ESTIMATE_ADVANCE_EM.digit
  if (ch === ' ') return ESTIMATE_ADVANCE_EM.space
  return ESTIMATE_ADVANCE_EM.other
}

/**
 * Stand-in where nothing can be measured (no 2D canvas): each character at its class's
 * upper bound (estimatedAdvanceEm) plus letter-spacing, and a 1.3em line box (the font
 * box is at most 1.25em). For ASCII text in Spline Sans or its fallbacks it never
 * under-measures, yet stays close enough (the radar's words run 10-20% over) that the
 * radar still has a plot area at every supported width (320px and up).
 */
export function estimatedTextMetrics(fontPx: number, letterSpacing = 0): TextMetrics {
  return {
    width: (text) =>
      [...text].reduce((sum, ch) => sum + estimatedAdvanceEm(ch) * fontPx + letterSpacing, 0),
    ascent: fontPx,
    descent: fontPx * 0.3,
  }
}

/** One consistent read of a chart box: its size and its text metrics, taken together. */
export interface ChartFrame {
  width: number
  height: number
  metrics: TextMetrics
}

/** How long to wait for the chart font before laying out in whatever font is present. */
export const FONT_WAIT_MS = 1000

/** The element's untransformed content size (a CSS transform on an ancestor is ignored). */
function contentSize(el: HTMLElement): { width: number; height: number } {
  const cs = getComputedStyle(el)
  return { width: Number.parseFloat(cs.width) || 0, height: Number.parseFloat(cs.height) || 0 }
}

/**
 * The size of `ref`'s element and the metrics of `fontPx` text in its font, read in one
 * layout effect before the first paint and again on resize (same metrics). Sizes are
 * layout sizes (computed width/height, then the ResizeObserver content rect), never
 * getBoundingClientRect, so an ancestor mid-transform cannot shrink the chart.
 *
 * The metrics are read once the chart's own font is loaded: at once if `document.fonts`
 * reports it loaded (the usual case: next/font preloads it), otherwise when
 * `document.fonts.load(font)` settles or after FONT_WAIT_MS, whichever comes first. If
 * the font arrives after that, the metrics are read again then. A font string the
 * FontFaceSet cannot parse (it throws) is measured at once. Other font loads on the page
 * never re-measure.
 */
export function useChartFrame(
  ref: RefObject<HTMLElement | null>,
  fontPx: number
): ChartFrame | null {
  const [frame, setFrame] = useState<ChartFrame | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let live = true
    let metrics: TextMetrics | null = null
    let size = contentSize(el)
    const take = () => {
      if (!live || !metrics) return
      const { width, height } = size
      const m = metrics
      setFrame((prev) =>
        prev && prev.width === width && prev.height === height && prev.metrics === m
          ? prev
          : { width, height, metrics: m }
      )
    }
    const { font, letterSpacing } = chartFont(getComputedStyle(el), fontPx)
    const measure = () => {
      if (!live) return
      metrics =
        measureTextMetrics(font, letterSpacing) ?? estimatedTextMetrics(fontPx, letterSpacing)
      take()
    }
    const fonts = document.fonts as FontFaceSet | undefined
    let loaded = true
    try {
      loaded = !fonts || fonts.check(font)
    } catch {
      loaded = true
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    if (loaded) measure()
    else {
      timer = setTimeout(measure, FONT_WAIT_MS)
      let arrival: Promise<unknown>
      try {
        arrival = (fonts as FontFaceSet).load(font)
      } catch {
        arrival = Promise.resolve()
      }
      // Settles once: measures now, or again if the wait already gave up.
      arrival.then(
        () => {
          clearTimeout(timer)
          measure()
        },
        () => {
          clearTimeout(timer)
          if (!metrics) measure()
        }
      )
    }
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(([entry]) => {
            if (!entry) return
            size = { width: entry.contentRect.width, height: entry.contentRect.height }
            take()
          })
    observer?.observe(el)
    return () => {
      live = false
      clearTimeout(timer)
      observer?.disconnect()
    }
  }, [ref, fontPx])
  return frame
}
