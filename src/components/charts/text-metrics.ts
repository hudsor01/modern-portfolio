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

/** Per-character advance of the estimate, in em. */
export const ESTIMATE_ADVANCE_EM = 1.1

/**
 * Stand-in where nothing can be measured (no 2D canvas): ESTIMATE_ADVANCE_EM per
 * character, plus letter-spacing, and a 1.3em line box. Measured at 12px in Chromium,
 * Firefox and WebKit, the widest printable ASCII glyph is 0.945em in Spline Sans ('W')
 * and 1.029em in its fallback stack ('@'), and the font box is at most 1.25em, so for
 * ASCII text in either the estimate is an upper bound: labels get more room, never less.
 */
export function estimatedTextMetrics(fontPx: number, letterSpacing = 0): TextMetrics {
  return {
    width: (text) => [...text].length * (ESTIMATE_ADVANCE_EM * fontPx + letterSpacing),
    ascent: fontPx,
    descent: fontPx * 0.3,
  }
}

/**
 * Text metrics of `fontPx` text in the font `ref`'s element computes (the chart's own
 * family, weight and letter-spacing). Measured before the first paint, and again once
 * web fonts finish loading, so a late font swap re-derives everything sized from them.
 */
export function useTextMetrics(
  ref: RefObject<HTMLElement | null>,
  fontPx: number
): TextMetrics | null {
  const [metrics, setMetrics] = useState<TextMetrics | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let live = true
    const measure = () => {
      if (!live) return
      const { font, letterSpacing } = chartFont(getComputedStyle(el), fontPx)
      setMetrics(
        measureTextMetrics(font, letterSpacing) ?? estimatedTextMetrics(fontPx, letterSpacing)
      )
    }
    measure()
    const fonts = document.fonts as FontFaceSet | undefined
    fonts?.ready.then(measure)
    fonts?.addEventListener('loadingdone', measure)
    return () => {
      live = false
      fonts?.removeEventListener('loadingdone', measure)
    }
  }, [ref, fontPx])
  return metrics
}
