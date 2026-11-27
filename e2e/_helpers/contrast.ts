import type { Locator, Page } from '@playwright/test'

/**
 * Non-text contrast helpers (WCAG 1.4.11). Computed styles come back in whatever
 * colour space the stylesheet used (oklch, lab, ...), so the page's own canvas
 * normalises every colour to sRGB before the ratio is taken.
 */

/** Contrast of an element's top border colour against the background stack behind and including the element. */
export async function borderContrast(
  el: Locator,
): Promise<{ ratio: number; border: string; fill: string }> {
  return el.evaluate((node) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2d canvas unavailable')
    const SENTINEL = '#010203'
    const SENTINEL_FORMS = new Set(['#010203', 'rgb(1, 2, 3)', 'rgb(1 2 3)'])
    const rgba = (css: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = SENTINEL
      ctx.fillStyle = css
      if (ctx.fillStyle === SENTINEL && !SENTINEL_FORMS.has(css.trim().toLowerCase())) {
        throw new Error(`unparseable paint "${css}"`)
      }
      ctx.fillRect(0, 0, 1, 1)
      const d = ctx.getImageData(0, 0, 1, 1).data
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255]
    }
    const over = (
      top: [number, number, number, number],
      bottom: [number, number, number, number],
    ): [number, number, number, number] => {
      const a = top[3] + bottom[3] * (1 - top[3])
      if (a === 0) return [0, 0, 0, 0]
      const ch = (i: 0 | 1 | 2) =>
        (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a
      return [ch(0), ch(1), ch(2), a]
    }
    // Opaque backdrop: walk ancestors until a background alpha stack reaches 1.
    let stack: [number, number, number, number] = [255, 255, 255, 1]
    const chain: HTMLElement[] = []
    for (let n: HTMLElement | null = node as HTMLElement; n; n = n.parentElement) chain.push(n)
    for (const n of chain.reverse()) {
      const bg = rgba(getComputedStyle(n).backgroundColor)
      if (bg[3] > 0) stack = over(bg, stack)
    }
    const border = over(rgba(getComputedStyle(node).borderTopColor), stack)
    const lin = (v: number) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    const lum = (c: number[]) =>
      0.2126 * lin(c[0] ?? 0) + 0.7152 * lin(c[1] ?? 0) + 0.0722 * lin(c[2] ?? 0)
    const [hi, lo] = [lum(border), lum(stack)].sort((a, b) => b - a) as [number, number]
    return {
      ratio: (hi + 0.05) / (lo + 0.05),
      border: border.map((v) => Math.round(v)).join(','),
      fill: stack.map((v) => Math.round(v)).join(','),
    }
  })
}

/** Alpha (0..1) of an element's computed background colour, whatever colour space it is written in. */
export async function backgroundAlpha(el: Locator): Promise<number> {
  return el.evaluate((node) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2d canvas unavailable')
    const css = getComputedStyle(node).backgroundColor
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = '#010203'
    ctx.fillStyle = css
    if (ctx.fillStyle === '#010203' && css.trim().toLowerCase() !== '#010203') {
      throw new Error(`unparseable background "${css}"`)
    }
    ctx.fillRect(0, 0, 1, 1)
    return (ctx.getImageData(0, 0, 1, 1).data[3] ?? 0) / 255
  })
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
  return locator.evaluateAll((all, ownOnly) => {
    // ownTextOnly: measure only elements that hold a non-blank text node themselves, so a
    // container's inherited colour is not measured in place of its children's.
    const nodes = ownOnly
      ? all.filter((n) =>
          [...n.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && (c.textContent ?? '').trim() !== ''),
        )
      : all
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2d canvas unavailable')
    type RGBA = [number, number, number, number]
    const SENTINEL = '#010203'
    const SENTINEL_FORMS = new Set(['#010203', 'rgb(1, 2, 3)', 'rgb(1 2 3)'])
    // A paint the canvas rejects keeps the previous fillStyle. Starting from a sentinel
    // (not black, which passes on light surfaces) turns a parse miss into a failure.
    const rgba = (css: string): RGBA => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = SENTINEL
      ctx.fillStyle = css
      if (ctx.fillStyle === SENTINEL && !SENTINEL_FORMS.has(css.trim().toLowerCase())) {
        throw new Error(`unparseable paint "${css}"`)
      }
      ctx.fillRect(0, 0, 1, 1)
      const d = ctx.getImageData(0, 0, 1, 1).data
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255]
    }
    const over = (top: RGBA, bottom: RGBA): RGBA => {
      const a = top[3] + bottom[3] * (1 - top[3])
      if (a === 0) return [0, 0, 0, 0]
      const ch = (i: 0 | 1 | 2) =>
        (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a
      return [ch(0), ch(1), ch(2), a]
    }
    const lin = (v: number) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    const lum = (c: number[]) =>
      0.2126 * lin(c[0] ?? 0) + 0.7152 * lin(c[1] ?? 0) + 0.0722 * lin(c[2] ?? 0)
    // `url(#id)` paints resolve through the gradient's first stop, with its stop-opacity.
    // A reference that resolves to nothing throws instead of reading as black.
    const firstStop = (paint: string): RGBA | null => {
      const ref = /url\(["']?[^"'#)]*#([^"')]+)["']?\)/.exec(paint)
      if (!ref) return null
      const stop = document.getElementById(ref[1] ?? '')?.querySelector('stop')
      if (!stop) throw new Error(`paint ${paint} references no gradient stop`)
      const scs = getComputedStyle(stop)
      const c = rgba(scs.stopColor)
      const opacity = Number.parseFloat(scs.stopOpacity)
      return [c[0], c[1], c[2], c[3] * (Number.isFinite(opacity) ? opacity : 1)]
    }
    return nodes.map((node) => {
      const isSvg = node instanceof SVGElement
      const cs = getComputedStyle(node)
      const paint = isSvg ? cs.fill : cs.color
      let stack: RGBA = [255, 255, 255, 1]
      const chain: Element[] = []
      for (let n: Element | null = node; n; n = n.parentElement) chain.push(n)
      for (const n of chain.reverse()) {
        const bg = rgba(getComputedStyle(n).backgroundColor)
        if (bg[3] > 0) stack = over(bg, stack)
      }
      const fg = over(firstStop(paint) ?? rgba(paint), stack)
      const [hi, lo] = [lum(fg), lum(stack)].sort((a, b) => b - a) as [number, number]
      return {
        text: (node.textContent ?? '').trim(),
        ratio: (hi + 0.05) / (lo + 0.05),
        color: fg.map((v) => Math.round(v)).join(','),
        backdrop: stack.map((v) => Math.round(v)).join(','),
      }
    })
  }, ownTextOnly)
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
  return locator.evaluateAll((nodes) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2d canvas unavailable')
    type RGBA = [number, number, number, number]
    const SENTINEL = '#010203'
    const SENTINEL_FORMS = new Set(['#010203', 'rgb(1, 2, 3)', 'rgb(1 2 3)'])
    // A paint the canvas rejects keeps the previous fillStyle. Starting from a sentinel
    // (not black, which passes on light surfaces) turns a parse miss into a failure.
    const rgba = (css: string): RGBA => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = SENTINEL
      ctx.fillStyle = css
      if (ctx.fillStyle === SENTINEL && !SENTINEL_FORMS.has(css.trim().toLowerCase())) {
        throw new Error(`unparseable paint "${css}"`)
      }
      ctx.fillRect(0, 0, 1, 1)
      const d = ctx.getImageData(0, 0, 1, 1).data
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255]
    }
    const over = (top: RGBA, bottom: RGBA): RGBA => {
      const a = top[3] + bottom[3] * (1 - top[3])
      if (a === 0) return [0, 0, 0, 0]
      const ch = (i: 0 | 1 | 2) =>
        (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a
      return [ch(0), ch(1), ch(2), a]
    }
    const lin = (v: number) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    const lum = (c: number[]) =>
      0.2126 * lin(c[0] ?? 0) + 0.7152 * lin(c[1] ?? 0) + 0.0722 * lin(c[2] ?? 0)
    // `url(#id)` paints resolve through the gradient's first stop, with its stop-opacity.
    // A reference that resolves to nothing throws instead of reading as black.
    const firstStop = (paint: string): RGBA | null => {
      const ref = /url\(["']?[^"'#)]*#([^"')]+)["']?\)/.exec(paint)
      if (!ref) return null
      const stop = document.getElementById(ref[1] ?? '')?.querySelector('stop')
      if (!stop) throw new Error(`paint ${paint} references no gradient stop`)
      const scs = getComputedStyle(stop)
      const c = rgba(scs.stopColor)
      const opacity = Number.parseFloat(scs.stopOpacity)
      return [c[0], c[1], c[2], c[3] * (Number.isFinite(opacity) ? opacity : 1)]
    }
    const absent: RGBA = [0, 0, 0, 0]
    const resolve = (paint: string): RGBA => {
      if (!paint || paint === 'none') return absent
      return firstStop(paint) ?? rgba(paint)
    }
    // fill-opacity / stroke-opacity scale the paint's own alpha.
    const withOpacity = (c: RGBA, raw: string): RGBA => {
      const o = Number.parseFloat(raw)
      return [c[0], c[1], c[2], c[3] * (Number.isFinite(o) ? Math.min(1, Math.max(0, o)) : 1)]
    }
    return nodes.map((node) => {
      const cs = getComputedStyle(node)
      const fill = withOpacity(resolve(cs.fill), cs.fillOpacity)
      const stroke =
        Number.parseFloat(cs.strokeWidth) > 0
          ? withOpacity(resolve(cs.stroke), cs.strokeOpacity)
          : absent
      let stack: RGBA = [255, 255, 255, 1]
      const chain: Element[] = []
      for (let n: Element | null = node; n; n = n.parentElement) chain.push(n)
      for (const n of chain.reverse()) {
        const bg = rgba(getComputedStyle(n).backgroundColor)
        if (bg[3] > 0) stack = over(bg, stack)
      }
      const ratioOf = (c: RGBA) => {
        if (c[3] === 0) return 0
        const flat = over(c, stack)
        const [hi, lo] = [lum(flat), lum(stack)].sort((a, b) => b - a) as [number, number]
        return (hi + 0.05) / (lo + 0.05)
      }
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
  })
}

/**
 * Each CSS colour value (`var(--…)`, `color-mix(…)`) as the page computes it, normalised
 * to rgba. A value the page does not accept as a colour throws.
 */
export async function resolveColors(
  page: Page,
  values: string[],
): Promise<Record<string, [number, number, number, number]>> {
  return page.evaluate((list) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2d canvas unavailable')
    const out: Record<string, [number, number, number, number]> = {}
    const probe = document.createElement('span')
    document.documentElement.appendChild(probe)
    for (const value of list) {
      probe.style.color = ''
      probe.style.color = value
      if (probe.style.color === '') throw new Error(`"${value}" is not a CSS colour`)
      const css = getComputedStyle(probe).color
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#010203'
      ctx.fillStyle = css
      if (ctx.fillStyle === '#010203' && css.trim().toLowerCase() !== '#010203') {
        throw new Error(`"${value}" resolves to unparseable "${css}"`)
      }
      ctx.fillRect(0, 0, 1, 1)
      const d = ctx.getImageData(0, 0, 1, 1).data
      out[value] = [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255]
    }
    probe.remove()
    return out
  }, values)
}

/** Each custom property's computed value on the root element, normalised to rgba (null when unset). */
export async function resolveVars(
  page: Page,
  names: string[],
): Promise<Record<string, [number, number, number, number] | null>> {
  return page.evaluate((vars) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2d canvas unavailable')
    const out: Record<string, [number, number, number, number] | null> = {}
    const probe = document.createElement('span')
    document.documentElement.appendChild(probe)
    for (const name of vars) {
      const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
      if (!raw) {
        out[name] = null
        continue
      }
      probe.style.color = `var(${name})`
      const css = getComputedStyle(probe).color
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#010203'
      ctx.fillStyle = css
      if (ctx.fillStyle === '#010203' && css.trim().toLowerCase() !== '#010203') {
        throw new Error(`${name} resolves to unparseable "${css}"`)
      }
      ctx.fillRect(0, 0, 1, 1)
      const d = ctx.getImageData(0, 0, 1, 1).data
      out[name] = [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255]
    }
    probe.remove()
    return out
  }, names)
}
