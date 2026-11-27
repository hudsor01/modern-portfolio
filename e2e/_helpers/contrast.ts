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
    const rgba = (css: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#000'
      ctx.fillStyle = css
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
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = getComputedStyle(node).backgroundColor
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
 * background stack behind it. `url(#id)` paints resolve through the gradient's first stop.
 */
export async function foregroundContrasts(locator: Locator): Promise<ForegroundContrast[]> {
  return locator.evaluateAll((nodes) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2d canvas unavailable')
    type RGBA = [number, number, number, number]
    const rgba = (css: string): RGBA => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#000'
      ctx.fillStyle = css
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
    return nodes.map((node) => {
      const isSvg = node instanceof SVGElement
      const cs = getComputedStyle(node)
      let paint = isSvg ? cs.fill : cs.color
      const ref = /url\(["']?#([^"')]+)["']?\)/.exec(paint)
      if (ref) {
        const stop = document.getElementById(ref[1] ?? '')?.querySelector('stop')
        paint = stop ? getComputedStyle(stop).stopColor : '#000'
      }
      let stack: RGBA = [255, 255, 255, 1]
      const chain: Element[] = []
      for (let n: Element | null = node; n; n = n.parentElement) chain.push(n)
      for (const n of chain.reverse()) {
        const bg = rgba(getComputedStyle(n).backgroundColor)
        if (bg[3] > 0) stack = over(bg, stack)
      }
      const fg = over(rgba(paint), stack)
      const [hi, lo] = [lum(fg), lum(stack)].sort((a, b) => b - a) as [number, number]
      return {
        text: (node.textContent ?? '').trim(),
        ratio: (hi + 0.05) / (lo + 0.05),
        color: fg.map((v) => Math.round(v)).join(','),
        backdrop: stack.map((v) => Math.round(v)).join(','),
      }
    })
  })
}

export interface PaintSwatch {
  fill: [number, number, number, number]
  stroke: [number, number, number, number]
  ratio: number
}

/** Normalised fill/stroke and best contrast against the backdrop for legend icon shapes. */
export async function paintSwatches(locator: Locator): Promise<PaintSwatch[]> {
  return locator.evaluateAll((nodes) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2d canvas unavailable')
    type RGBA = [number, number, number, number]
    const rgba = (css: string): RGBA => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#000'
      ctx.fillStyle = css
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
    const absent: RGBA = [0, 0, 0, 0]
    const resolve = (paint: string): RGBA => {
      if (!paint || paint === 'none') return absent
      const ref = /url\(["']?#([^"')]+)["']?\)/.exec(paint)
      if (ref) {
        const stop = document.getElementById(ref[1] ?? '')?.querySelector('stop')
        return stop ? rgba(getComputedStyle(stop).stopColor) : absent
      }
      return rgba(paint)
    }
    return nodes.map((node) => {
      const cs = getComputedStyle(node)
      const fill = resolve(cs.fill)
      const stroke = Number.parseFloat(cs.strokeWidth) > 0 ? resolve(cs.stroke) : absent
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
      return { fill, stroke, ratio: Math.max(ratioOf(fill), ratioOf(stroke)) }
    })
  })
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
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#000'
      ctx.fillStyle = getComputedStyle(probe).color
      ctx.fillRect(0, 0, 1, 1)
      const d = ctx.getImageData(0, 0, 1, 1).data
      out[name] = [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255]
    }
    probe.remove()
    return out
  }, names)
}
