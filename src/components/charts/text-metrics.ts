'use client'

import { type RefObject, useLayoutEffect, useState } from 'react'

/** Chart-text metrics in px for one font: word widths and the line's font box. */
export interface TextMetrics {
  width: (text: string) => number
  ascent: number
  descent: number
}

/**
 * Measures `font` (a CSS `font` shorthand) with a 2D OffscreenCanvas, which uses the
 * document's loaded web fonts. Returns null where no 2D canvas exists (jsdom, very old
 * browsers). The font box is the canvas `fontBoundingBox*`: the box SVG text renders in
 * (12px Spline Sans: ascent 12, descent 3, the 15px line of a rendered tick).
 */
export function measureTextMetrics(font: string): TextMetrics | null {
  if (typeof OffscreenCanvas === 'undefined') return null
  const ctx = new OffscreenCanvas(1, 1).getContext('2d')
  if (!ctx) return null
  ctx.font = font
  const size = Number.parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? '12')
  const probe = ctx.measureText('Hg')
  const widths = new Map<string, number>()
  return {
    width: (text) => {
      let w = widths.get(text)
      if (w === undefined) {
        w = ctx.measureText(text).width
        widths.set(text, w)
      }
      return w
    },
    ascent: probe.fontBoundingBoxAscent ?? size,
    descent: probe.fontBoundingBoxDescent ?? size * 0.3,
  }
}

/**
 * Stand-in where nothing can be measured: 0.65em per character and a 1.3em line box,
 * both above the real chart font (12px Spline Sans runs 0.45-0.55em per character in
 * the radar's labels, with a 1.25em box), so labels get more room, never less.
 */
export function estimatedTextMetrics(fontPx: number): TextMetrics {
  return { width: (text) => text.length * 0.65 * fontPx, ascent: fontPx, descent: fontPx * 0.3 }
}

/**
 * Text metrics of `fontPx` text in the font `ref`'s element computes (the chart's own
 * family and weight). Measured before the first paint, and again once web fonts finish
 * loading, so a late font swap re-derives everything sized from them.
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
      const cs = getComputedStyle(el)
      const font = `${cs.fontStyle} ${cs.fontWeight} ${fontPx}px ${cs.fontFamily}`
      setMetrics(measureTextMetrics(font) ?? estimatedTextMetrics(fontPx))
    }
    measure()
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined
    fonts?.ready.then(measure)
    fonts?.addEventListener('loadingdone', measure)
    return () => {
      live = false
      fonts?.removeEventListener('loadingdone', measure)
    }
  }, [ref, fontPx])
  return metrics
}
