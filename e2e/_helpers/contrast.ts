import type { Locator, Page } from '@playwright/test'

/**
 * Non-text contrast helpers (WCAG 1.4.11). Computed styles come back in whatever
 * colour space the stylesheet used (oklch, lab, ...), so the page's own canvas
 * normalises every colour to sRGB before the ratio is taken.
 */

type RGBA = [number, number, number, number]
type Req =
  | { op: 'border' }
  | { op: 'alpha' }
  | { op: 'foreground'; ownOnly: boolean }
  | { op: 'swatches' }
  | { op: 'colors'; values: string[] }
  | { op: 'vars'; names: string[] }
/** What each op returns; every kit branch `satisfies` its entry and each helper casts to it. */
interface KitResults {
  border: { ratio: number; border: string; fill: string }
  alpha: number
  foreground: ForegroundContrast[]
  swatches: PaintSwatch[]
  colors: Record<string, RGBA>
  vars: Record<string, RGBA | null>
}

/**
 * The in-page colour kit behind every helper below. Playwright serialises this function
 * by its source text and runs it in the page, so it must stay self-contained: it may use
 * page globals only, never anything declared in this module (types aside).
 */
function inPageKit(target: Element | Element[], req: Req): KitResults[Req['op']] {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('2d canvas unavailable')
  const SENTINEL = '#010203'
  // The background-alpha and colour-resolving ops keep their original, stricter check:
  // only the bare sentinel hex counts as a deliberate sentinel paint.
  const sentinelForms = new Set(
    req.op === 'alpha' || req.op === 'colors' || req.op === 'vars'
      ? [SENTINEL]
      : [SENTINEL, 'rgb(1, 2, 3)', 'rgb(1 2 3)'],
  )
  // A paint the canvas rejects keeps the previous fillStyle. Starting from a sentinel
  // (not black, which passes on light surfaces) turns a parse miss into a failure.
  const rgba = (css: string, miss: string): RGBA => {
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = SENTINEL
    ctx.fillStyle = css
    if (ctx.fillStyle === SENTINEL && !sentinelForms.has(css.trim().toLowerCase())) {
      throw new Error(miss)
    }
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255]
  }
  const paint = (css: string): RGBA => rgba(css, `unparseable paint "${css}"`)
  const over = (top: RGBA, bottom: RGBA): RGBA => {
    const a = top[3] + bottom[3] * (1 - top[3])
    if (a === 0) return [0, 0, 0, 0]
    const ch = (i: 0 | 1 | 2) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a
    return [ch(0), ch(1), ch(2), a]
  }
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const lum = (c: number[]) =>
    0.2126 * lin(c[0] ?? 0) + 0.7152 * lin(c[1] ?? 0) + 0.0722 * lin(c[2] ?? 0)
  const contrast = (a: RGBA, b: RGBA) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
    return (hi + 0.05) / (lo + 0.05)
  }
  const fmt = (c: RGBA) => c.map((v) => Math.round(v)).join(',')
  // `url(#id)` paints resolve through the gradient's first stop, with its stop-opacity.
  // A reference that resolves to nothing throws instead of reading as black.
  const firstStop = (p: string): RGBA | null => {
    const ref = /url\(["']?[^"'#)]*#([^"')]+)["']?\)/.exec(p)
    if (!ref) return null
    const stop = document.getElementById(ref[1] ?? '')?.querySelector('stop')
    if (!stop) throw new Error(`paint ${p} references no gradient stop`)
    const scs = getComputedStyle(stop)
    const c = paint(scs.stopColor)
    const opacity = Number.parseFloat(scs.stopOpacity)
    return [c[0], c[1], c[2], c[3] * (Number.isFinite(opacity) ? opacity : 1)]
  }
  // Backdrop: every ancestor's background composited over white, outermost first.
  const backdrop = (node: Element): RGBA => {
    let stack: RGBA = [255, 255, 255, 1]
    const chain: Element[] = []
    for (let n: Element | null = node; n; n = n.parentElement) chain.push(n)
    for (const n of chain.reverse()) {
      const bg = paint(getComputedStyle(n).backgroundColor)
      if (bg[3] > 0) stack = over(bg, stack)
    }
    return stack
  }

  if (req.op === 'alpha') {
    const css = getComputedStyle(target as Element).backgroundColor
    return rgba(css, `unparseable background "${css}"`)[3] satisfies KitResults['alpha']
  }
  if (req.op === 'border') {
    const node = target as Element
    const stack = backdrop(node)
    const border = over(paint(getComputedStyle(node).borderTopColor), stack)
    return {
      ratio: contrast(border, stack),
      border: fmt(border),
      fill: fmt(stack),
    } satisfies KitResults['border']
  }
  if (req.op === 'foreground') {
    const all = target as Element[]
    // ownTextOnly: measure only elements that hold a non-blank text node themselves, so a
    // container's inherited colour is not measured in place of its children's.
    const nodes = req.ownOnly
      ? all.filter((n) =>
          [...n.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && (c.textContent ?? '').trim() !== ''),
        )
      : all
    return nodes.map((node): ForegroundContrast => {
      const isSvg = node instanceof SVGElement
      const cs = getComputedStyle(node)
      const p = isSvg ? cs.fill : cs.color
      const stack = backdrop(node)
      const fg = over(firstStop(p) ?? paint(p), stack)
      return {
        text: (node.textContent ?? '').trim(),
        ratio: contrast(fg, stack),
        color: fmt(fg),
        backdrop: fmt(stack),
      }
    })
  }
  if (req.op === 'swatches') {
    const absent: RGBA = [0, 0, 0, 0]
    const resolve = (p: string): RGBA => {
      if (!p || p === 'none') return absent
      return firstStop(p) ?? paint(p)
    }
    // fill-opacity / stroke-opacity scale the paint's own alpha.
    const withOpacity = (c: RGBA, raw: string): RGBA => {
      const o = Number.parseFloat(raw)
      return [c[0], c[1], c[2], c[3] * (Number.isFinite(o) ? Math.min(1, Math.max(0, o)) : 1)]
    }
    return (target as Element[]).map((node): PaintSwatch => {
      const cs = getComputedStyle(node)
      const fill = withOpacity(resolve(cs.fill), cs.fillOpacity)
      const stroke =
        Number.parseFloat(cs.strokeWidth) > 0
          ? withOpacity(resolve(cs.stroke), cs.strokeOpacity)
          : absent
      const stack = backdrop(node)
      const ratioOf = (c: RGBA) => (c[3] === 0 ? 0 : contrast(over(c, stack), stack))
      // Ottosson's sRGB -> OKLab, on the colour the paint shows over its backdrop.
      const labOf = (c: RGBA): [number, number, number] | null => {
        if (c[3] === 0) return null
        const [r, g, b] = over(c, stack).map((v) => {
          const s = v / 255
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
        }) as [number, number, number]
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
        const q = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
        return [
          0.2104542553 * l + 0.793617785 * m - 0.0040720468 * q,
          1.9779984951 * l - 2.428592205 * m + 0.4505937099 * q,
          0.0259040371 * l + 0.7827717662 * m - 0.808675766 * q,
        ]
      }
      return {
        fill,
        stroke,
        fillLab: labOf(fill),
        strokeLab: labOf(stroke),
        ratio: Math.max(ratioOf(fill), ratioOf(stroke)),
      }
    })
  }
  // colors / vars: each value as the page computes it on a probe element. A throw leaves
  // the probe attached, as the original helpers did.
  const colors = req.op === 'colors'
  const out: Record<string, RGBA | null> = {}
  const probe = document.createElement('span')
  document.documentElement.appendChild(probe)
  for (const key of colors ? req.values : req.names) {
    if (colors) {
      probe.style.color = ''
      probe.style.color = key
      if (probe.style.color === '') throw new Error(`"${key}" is not a CSS colour`)
    } else {
      if (!getComputedStyle(document.documentElement).getPropertyValue(key).trim()) {
        out[key] = null
        continue
      }
      probe.style.color = `var(${key})`
    }
    const css = getComputedStyle(probe).color
    out[key] = rgba(
      css,
      colors
        ? `"${key}" resolves to unparseable "${css}"`
        : `${key} resolves to unparseable "${css}"`,
    )
  }
  probe.remove()
  return out satisfies KitResults['vars']
}

/** Contrast of an element's top border colour against the background stack behind and including the element. */
export async function borderContrast(
  el: Locator,
): Promise<{ ratio: number; border: string; fill: string }> {
  const req: Req = { op: 'border' }
  return (await el.evaluate(inPageKit, req)) as KitResults['border']
}

/** Alpha (0..1) of an element's computed background colour, whatever colour space it is written in. */
export async function backgroundAlpha(el: Locator): Promise<number> {
  const req: Req = { op: 'alpha' }
  return (await el.evaluate(inPageKit, req)) as KitResults['alpha']
}

export interface ForegroundContrast {
  text: string
  ratio: number
  color: string
  backdrop: string
}

/**
 * Contrast of each matched element's text paint (SVG `fill`, HTML `color`) against the
 * background stack behind it. `url(#id)` paints resolve through the gradient's first stop
 * (stop-opacity applied). A paint the canvas cannot parse, or a `url(#id)` with no gradient
 * stop behind it, throws rather than measuring as black.
 */
export async function foregroundContrasts(
  locator: Locator,
  { ownTextOnly = false }: { ownTextOnly?: boolean } = {},
): Promise<ForegroundContrast[]> {
  const req: Req = { op: 'foreground', ownOnly: ownTextOnly }
  return (await locator.evaluateAll(inPageKit, req)) as KitResults['foreground']
}

export interface PaintSwatch {
  fill: [number, number, number, number]
  stroke: [number, number, number, number]
  /** OKLab [L, a, b] of the fill / stroke composited over the backdrop (null when unpainted). */
  fillLab: [number, number, number] | null
  strokeLab: [number, number, number] | null
  ratio: number
}

/**
 * Normalised fill/stroke, their OKLab colour as shown over the backdrop, and best
 * contrast against the backdrop for legend icon shapes.
 */
export async function paintSwatches(locator: Locator): Promise<PaintSwatch[]> {
  const req: Req = { op: 'swatches' }
  return (await locator.evaluateAll(inPageKit, req)) as KitResults['swatches']
}

/**
 * Each CSS colour value (`var(--…)`, `color-mix(…)`) as the page computes it, normalised
 * to rgba. A value the page does not accept as a colour throws.
 */
export async function resolveColors(
  page: Page,
  values: string[],
): Promise<Record<string, [number, number, number, number]>> {
  const req: Req = { op: 'colors', values }
  // The colors op never stores null (only an unset var does).
  return (await page.locator(':root').evaluate(inPageKit, req)) as KitResults['colors']
}

/** Each custom property's computed value on the root element, normalised to rgba (null when unset). */
export async function resolveVars(
  page: Page,
  names: string[],
): Promise<Record<string, [number, number, number, number] | null>> {
  const req: Req = { op: 'vars', names }
  return (await page.locator(':root').evaluate(inPageKit, req)) as KitResults['vars']
}
