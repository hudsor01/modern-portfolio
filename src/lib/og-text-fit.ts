import 'server-only'
import { loadOgFonts } from '@/lib/og-fonts'

// Satori's `lineClamp` + `textOverflow: 'ellipsis'` cuts by character, so a long title
// ended mid-word ("…outcom…"). The cards fit their text here first, at a word boundary,
// from the advance widths of the very TTFs Satori draws with (plus GPOS pair kerning,
// which both brand faces carry). The Satori clamp stays on as a backstop.

type Lookup = (a: number, b: number) => number | undefined

interface FontMetrics {
  /** Width in px of `text` set at `fontSize`, with pair kerning and `letterSpacing` (px per character). */
  width: (text: string, fontSize: number, letterSpacing?: number) => number
}

/** Fraction of the box width left unused, for ligature/rounding differences against Satori. */
const SAFETY_MARGIN = 0.015
const ELLIPSIS = '…'

function tableOffset(view: DataView, tag: string): number | undefined {
  const count = view.getUint16(4)
  for (let i = 0; i < count; i++) {
    const at = 12 + 16 * i
    const name = String.fromCharCode(
      view.getUint8(at),
      view.getUint8(at + 1),
      view.getUint8(at + 2),
      view.getUint8(at + 3)
    )
    if (name === tag) return view.getUint32(at + 8)
  }
  return undefined
}

function requireTable(view: DataView, tag: string): number {
  const offset = tableOffset(view, tag)
  if (offset === undefined) throw new Error(`og-text-fit: font has no ${tag} table`)
  return offset
}

/** cmap: code point -> glyph id (formats 4 and 12; 0 when unmapped). */
function glyphLookup(view: DataView): (cp: number) => number {
  const cmap = requireTable(view, 'cmap')
  const count = view.getUint16(cmap + 2)
  let best: { offset: number; format: number } | undefined
  for (let i = 0; i < count; i++) {
    const platform = view.getUint16(cmap + 4 + 8 * i)
    const encoding = view.getUint16(cmap + 6 + 8 * i)
    const offset = cmap + view.getUint32(cmap + 8 + 8 * i)
    const format = view.getUint16(offset)
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))
    if (!unicode || (format !== 4 && format !== 12)) continue
    if (!best || format === 12) best = { offset, format }
  }
  if (!best) throw new Error('og-text-fit: font has no Unicode cmap (format 4 or 12)')
  const { offset, format } = best
  if (format === 12) {
    const groups = view.getUint32(offset + 12)
    return (cp) => {
      for (let g = 0; g < groups; g++) {
        const at = offset + 16 + 12 * g
        const start = view.getUint32(at)
        if (cp < start) return 0
        if (cp <= view.getUint32(at + 4)) return view.getUint32(at + 8) + (cp - start)
      }
      return 0
    }
  }
  const segs = view.getUint16(offset + 6) / 2
  const ends = offset + 14
  const starts = ends + 2 * segs + 2
  const deltas = starts + 2 * segs
  const ranges = deltas + 2 * segs
  return (cp) => {
    if (cp > 0xffff) return 0
    for (let s = 0; s < segs; s++) {
      if (cp > view.getUint16(ends + 2 * s)) continue
      const start = view.getUint16(starts + 2 * s)
      if (cp < start) return 0
      const delta = view.getInt16(deltas + 2 * s)
      const rangeAt = ranges + 2 * s
      const range = view.getUint16(rangeAt)
      if (range === 0) return (cp + delta) & 0xffff
      const glyph = view.getUint16(rangeAt + range + 2 * (cp - start))
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff
    }
    return 0
  }
}

function coverageIndex(view: DataView, at: number, glyph: number): number {
  const format = view.getUint16(at)
  const count = view.getUint16(at + 2)
  if (format === 1) {
    for (let i = 0; i < count; i++) if (view.getUint16(at + 4 + 2 * i) === glyph) return i
    return -1
  }
  for (let i = 0; i < count; i++) {
    const r = at + 4 + 6 * i
    const start = view.getUint16(r)
    if (glyph < start) return -1
    if (glyph <= view.getUint16(r + 2)) return view.getUint16(r + 4) + (glyph - start)
  }
  return -1
}

function classOf(view: DataView, at: number, glyph: number): number {
  const format = view.getUint16(at)
  if (format === 1) {
    const first = view.getUint16(at + 2)
    const count = view.getUint16(at + 4)
    return glyph >= first && glyph < first + count
      ? view.getUint16(at + 6 + 2 * (glyph - first))
      : 0
  }
  const count = view.getUint16(at + 2)
  for (let i = 0; i < count; i++) {
    const r = at + 4 + 6 * i
    if (glyph < view.getUint16(r)) return 0
    if (glyph <= view.getUint16(r + 2)) return view.getUint16(r + 4)
  }
  return 0
}

function popcount(n: number): number {
  let c = 0
  for (let v = n; v; v &= v - 1) c++
  return c
}

/** GPOS `kern` pair adjustments (lookup type 2, directly or through an extension): xAdvance units. */
function kernLookup(view: DataView): Lookup {
  const gpos = tableOffset(view, 'GPOS')
  if (gpos === undefined) return () => undefined
  const features = gpos + view.getUint16(gpos + 6)
  const lookups = gpos + view.getUint16(gpos + 8)
  const wanted = new Set<number>()
  for (let i = 0; i < view.getUint16(features); i++) {
    const record = features + 2 + 6 * i
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((k) => view.getUint8(record + k)))
    if (tag !== 'kern') continue
    const feature = features + view.getUint16(record + 4)
    for (let k = 0; k < view.getUint16(feature + 2); k++)
      wanted.add(view.getUint16(feature + 4 + 2 * k))
  }
  const subtables: number[] = []
  for (const index of [...wanted].sort((a, b) => a - b)) {
    const lookup = lookups + view.getUint16(lookups + 2 + 2 * index)
    const type = view.getUint16(lookup)
    for (let s = 0; s < view.getUint16(lookup + 4); s++) {
      const sub = lookup + view.getUint16(lookup + 6 + 2 * s)
      if (type === 2) subtables.push(sub)
      else if (type === 9 && view.getUint16(sub + 2) === 2)
        subtables.push(sub + view.getUint32(sub + 4))
    }
  }
  const xAdvance = (at: number, format: number) =>
    format & 4 ? view.getInt16(at + 2 * popcount(format & 3)) : 0
  return (left, right) => {
    for (const sub of subtables) {
      const index = coverageIndex(view, sub + view.getUint16(sub + 2), left)
      if (index < 0) continue
      const f1 = view.getUint16(sub + 4)
      const f2 = view.getUint16(sub + 6)
      const size1 = 2 * popcount(f1 & 0xff)
      const size2 = 2 * popcount(f2 & 0xff)
      if (view.getUint16(sub) === 1) {
        const set = sub + view.getUint16(sub + 10 + 2 * index)
        for (let p = 0; p < view.getUint16(set); p++) {
          const record = set + 2 + (2 + size1 + size2) * p
          if (view.getUint16(record) === right) return xAdvance(record + 2, f1)
        }
        continue
      }
      const c1 = classOf(view, sub + view.getUint16(sub + 8), left)
      const c2 = classOf(view, sub + view.getUint16(sub + 10), right)
      const classes2 = view.getUint16(sub + 14)
      if (c1 >= view.getUint16(sub + 12) || c2 >= classes2) continue
      return xAdvance(sub + 16 + (size1 + size2) * (c1 * classes2 + c2), f1)
    }
    return undefined
  }
}

/**
 * Advance-width metrics read from TTF bytes: `cmap` (formats 4/12), `hmtx`, `head`
 * unitsPerEm and GPOS `kern` pairs. A character the face does not map is measured in
 * `fallback` (Satori draws it in the next registered face), else as the `.notdef` glyph.
 */
export function parseFontMetrics(data: Uint8Array, fallback?: FontMetrics): FontMetrics {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const unitsPerEm = view.getUint16(requireTable(view, 'head') + 18)
  const hmtx = requireTable(view, 'hmtx')
  const longMetrics = view.getUint16(requireTable(view, 'hhea') + 34)
  const glyphOf = glyphLookup(view)
  const kern = kernLookup(view)
  const advanceOf = (glyph: number) => view.getUint16(hmtx + 4 * Math.min(glyph, longMetrics - 1))
  const scale = (units: number, fontSize: number) => (units * fontSize) / unitsPerEm

  return {
    width(text, fontSize, letterSpacing = 0) {
      let total = 0
      let previous = 0
      for (const char of text) {
        const glyph = glyphOf(char.codePointAt(0) ?? 0)
        if (glyph === 0 && fallback) {
          total += fallback.width(char, fontSize) + letterSpacing
          previous = 0
          continue
        }
        if (previous) total += scale(kern(previous, glyph) ?? 0, fontSize)
        total += scale(advanceOf(glyph), fontSize) + letterSpacing
        previous = glyph
      }
      return total
    },
  }
}

// A segment is one breakable chunk: an optional leading space plus a word, or a word
// piece ending in a hyphen (browsers and Satori break after hyphens as well as at spaces).
const SEGMENT = /\s*[^\s-]*-+|\s*[^\s-]+/g

function wrapLines(
  segments: string[],
  measure: (s: string) => number,
  width: number,
  maxLines: number
): number {
  let lines = 1
  let line = ''
  for (const raw of segments) {
    let segment = line ? raw : raw.trimStart()
    if (line && measure(line + segment) <= width) {
      line += segment
      continue
    }
    if (line) {
      lines++
      line = ''
      segment = segment.trimStart()
    }
    // A word wider than a whole line breaks by character, as it does in Satori.
    for (const char of segment) {
      if (line && measure(line + char) > width) {
        lines++
        line = ''
      }
      line += char
    }
    if (lines > maxLines) return lines
  }
  return lines
}

const TRAILING = /[\s,;:.!?\-–—/&(["“‘']+$/u

/**
 * `text` unchanged when it wraps within `maxLines` lines of `width` px, else its longest
 * word-boundary prefix that, with "…" appended, does. Trailing punctuation is dropped
 * before the ellipsis. Only a first word wider than a line is cut by character.
 */
export function fitLines(
  text: string,
  options: {
    metrics: FontMetrics
    fontSize: number
    width: number
    maxLines: number
    letterSpacing?: number
    /** The node sets `textTransform: uppercase`: measure the capitals, return the text as given. */
    uppercase?: boolean
  }
): string {
  const { metrics, fontSize, maxLines, letterSpacing = 0, uppercase = false } = options
  const width = options.width * (1 - SAFETY_MARGIN)
  const measure = (s: string) =>
    metrics.width(uppercase ? s.toUpperCase() : s, fontSize, letterSpacing)
  const fits = (candidate: string) =>
    wrapLines(candidate.match(SEGMENT) ?? [], measure, width, maxLines) <= maxLines

  const clean = text.trim().replace(/\s+/g, ' ')
  if (fits(clean)) return clean

  const segments = clean.match(SEGMENT) ?? []
  for (let keep = segments.length - 1; keep >= 1; keep--) {
    const stem = segments.slice(0, keep).join('').replace(TRAILING, '')
    if (stem && fits(stem + ELLIPSIS)) return stem + ELLIPSIS
  }

  // Not even the first word fits with an ellipsis: cut it by character.
  const chars = [...clean]
  for (let keep = chars.length - 1; keep >= 1; keep--) {
    const stem = chars.slice(0, keep).join('').replace(TRAILING, '')
    if (stem && fits(stem + ELLIPSIS)) return stem + ELLIPSIS
  }
  return ELLIPSIS
}

/**
 * The largest whole font size in `[minSize, maxSize]` at which every text sets on one line
 * of `width` px (same safety margin as `fitLines`). When even `minSize` does not fit it
 * returns `minSize`: the caller decides what else gives.
 */
export function fitFontSize(
  texts: readonly string[],
  options: { metrics: FontMetrics; maxSize: number; minSize: number; width: number }
): number {
  const { metrics, maxSize, minSize } = options
  const width = options.width * (1 - SAFETY_MARGIN)
  for (let size = maxSize; size > minSize; size--) {
    if (texts.every((text) => metrics.width(text, size) <= width)) return size
  }
  return minSize
}

interface OgMetrics {
  display: FontMetrics
  sans: FontMetrics
}

let metrics: Promise<OgMetrics> | undefined

/** Metrics for the brand faces `loadOgFonts()` registers, parsed once per instance. */
export function loadOgMetrics(): Promise<OgMetrics> {
  metrics ??= loadOgFonts()
    .then((fonts) => {
      const face = (name: string) => {
        const font = fonts.find((f) => f.name === name)
        if (!font) throw new Error(`og-text-fit: ${name} is not registered`)
        return font.data
      }
      const geist = parseFontMetrics(face('Geist'))
      return {
        display: parseFontMetrics(face('Playfair Display'), geist),
        sans: parseFontMetrics(face('Spline Sans'), geist),
      }
    })
    .catch((error: unknown) => {
      metrics = undefined
      throw error
    })
  return metrics
}
