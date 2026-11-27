import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Test-only colour maths: Ottosson OKLab -> linear sRGB, naive per-channel clip
 * (no chroma-reduction gamut mapping), sRGB OETF, WCAG 2 relative luminance.
 * The palette parity contract depends on this exact algorithm.
 */

/** Channels 0..1, gamma-encoded sRGB. */
export type RGB = [number, number, number]

export function readGlobalsCss(): string {
  return readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
}

/** The `L C H` spec of a `--token: oklch(...)` declaration (alpha stripped). Follows one `var(--other)` alias. */
export function tokenSpec(css: string, name: string): string {
  const direct = css.match(new RegExp(`${name}:\\s*oklch\\(([^)]+)\\)`))
  if (direct) return direct[1]!.split('/')[0]!.trim()
  const alias = css.match(new RegExp(`${name}:\\s*var\\((--[\\w-]+)\\)`))
  if (alias) {
    const target = alias[1]!
    const via = css.match(new RegExp(`${target}:\\s*oklch\\(([^)]+)\\)`))
    if (via) return via[1]!.split('/')[0]!.trim()
  }
  throw new Error(`token ${name} not found`)
}

export function oklchToSrgb(spec: string): RGB {
  const [L, C, H] = spec.split(/\s+/).map(Number) as [number, number, number]
  const a = C * Math.cos((H * Math.PI) / 180)
  const b = C * Math.sin((H * Math.PI) / 180)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return lin.map((v) => {
    const c = Math.min(1, Math.max(0, v))
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
  }) as RGB
}

/**
 * `color-mix(in srgb, A p%, B)` as browsers compute it: both colours converted to sRGB
 * WITHOUT gamut clipping (an out-of-gamut oklch token keeps its negative channel, with
 * the sign-preserving transfer function), interpolated, then clipped for display. For
 * an out-of-gamut token this is not the same as drawing it at opacity p (which
 * composites the clipped colour): chart-1 at 60% mixes to #5989ac, at fill-opacity 0.6
 * it shows #6589ac.
 */
export function srgbMix(specA: string, specB: string, p: number): RGB {
  const extended = (spec: string): RGB => {
    const [L, C, H] = spec.split(/\s+/).map(Number) as [number, number, number]
    const a = C * Math.cos((H * Math.PI) / 180)
    const b = C * Math.sin((H * Math.PI) / 180)
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map((v) => {
      const abs = Math.abs(v)
      const enc = abs <= 0.0031308 ? 12.92 * abs : 1.055 * abs ** (1 / 2.4) - 0.055
      return Math.sign(v) * enc
    }) as RGB
  }
  const [x, y] = [extended(specA), extended(specB)]
  return x.map((v, i) => Math.min(1, Math.max(0, v * p + y[i]! * (1 - p)))) as RGB
}

/** OKLab `[L, a, b]` of an oklch `L C H` spec (alpha stripped). */
function specToOklab(spec: string): [number, number, number] {
  const [L, C, H] = spec.split(/\s+/).map(Number) as [number, number, number]
  return [L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)]
}

/** Gamma-encoded sRGB of an OKLab colour, naively clipped (as `oklchToSrgb`). */
function oklabToSrgb([L, a, b]: [number, number, number]): RGB {
  const C = Math.hypot(a, b)
  const H = (Math.atan2(b, a) * 180) / Math.PI
  return oklchToSrgb(`${L} ${C} ${H}`)
}

/** `color-mix(in oklab, A p%, B)`: OKLab components interpolated, then clipped for display. */
export function oklabMix(specA: string, specB: string, p: number): RGB {
  const [x, y] = [specToOklab(specA), specToOklab(specB)]
  return oklabToSrgb(x.map((v, i) => v * p + y[i]! * (1 - p)) as [number, number, number])
}

/** CSS Color 4 hue interpolation methods for a polar color-mix(). */
export type HueMethod = 'shorter' | 'longer' | 'increasing' | 'decreasing'

/**
 * `color-mix(in oklch [<method> hue], A p%, B)`: L and C interpolated, the hue along the
 * arc the method names (CSS Color 4 §12.4, default shorter), then clipped for display.
 */
export function oklchMix(
  specA: string,
  specB: string,
  p: number,
  method: HueMethod = 'shorter'
): RGB {
  const [L1, C1, H1] = specA.split(/\s+/).map(Number) as [number, number, number]
  const [L2, C2, H2] = specB.split(/\s+/).map(Number) as [number, number, number]
  let [h1, h2] = [((H1 % 360) + 360) % 360, ((H2 % 360) + 360) % 360]
  const delta = h2 - h1
  if (method === 'shorter') {
    if (delta > 180) h1 += 360
    else if (delta < -180) h2 += 360
  } else if (method === 'longer') {
    if (delta > 0 && delta < 180) h1 += 360
    else if (delta > -180 && delta <= 0) h2 += 360
  } else if (method === 'increasing') {
    if (h2 < h1) h2 += 360
  } else if (h1 < h2) {
    h1 += 360
  }
  const mix = (u: number, v: number) => u * p + v * (1 - p)
  return oklchToSrgb(`${mix(L1, L2)} ${mix(C1, C2)} ${mix(h1, h2)}`)
}

/**
 * `color-mix(in srgb-linear | xyz | xyz-d50 | xyz-d65, A p%, B)`: every one of these is a
 * linear transform of linear-light sRGB, so interpolating in any of them gives the same
 * colour. Unclipped linear channels are interpolated, encoded, then clipped for display.
 */
export function linearMix(specA: string, specB: string, p: number): RGB {
  const linear = (spec: string): RGB => {
    const [L, a, b] = specToOklab(spec)
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
  }
  const [x, y] = [linear(specA), linear(specB)]
  return x.map((v, i) => {
    const c = Math.min(1, Math.max(0, v * p + y[i]! * (1 - p)))
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
  }) as RGB
}

export const over = (fg: RGB, bg: RGB, alpha: number): RGB =>
  fg.map((v, i) => v * alpha + bg[i]! * (1 - alpha)) as RGB

export function luminance(rgb: RGB): number {
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as RGB
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

export function toHex(rgb: RGB): string {
  const part = (v: number) =>
    Math.min(255, Math.max(0, Math.round(v * 255)))
      .toString(16)
      .padStart(2, '0')
  return `#${rgb.map(part).join('')}`
}

export function hexToRgb(hex: string): RGB {
  const m = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i)
  if (!m) throw new Error(`invalid hex ${hex}`)
  return [m[1]!, m[2]!, m[3]!].map((h) => Number.parseInt(h, 16) / 255) as RGB
}

/** OKLab `[L, a, b]` of a gamma-encoded sRGB colour (Ottosson's forward transform). */
export function srgbToOklab(rgb: RGB): [number, number, number] {
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as RGB
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

/** Euclidean OKLab distance between two sRGB colours. */
export function deltaEOk(a: RGB, b: RGB): number {
  const [x, y] = [srgbToOklab(a), srgbToOklab(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

/**
 * Smallest OKLab distance two paints drawn in one chart may have, measured after
 * compositing each over --color-card. chart-1 and chart-5 (both navy, 0.065 apart) fall
 * below it; the closest pair the charts use, chart-3 and its 0.8 tint, is 0.090.
 */
export const MIN_DELTA_E = 0.08

export function tokenContrast(css: string, fgName: string, bgName: string): number {
  return contrast(oklchToSrgb(tokenSpec(css, fgName)), oklchToSrgb(tokenSpec(css, bgName)))
}
