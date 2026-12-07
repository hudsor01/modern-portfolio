import type { Page } from '@playwright/test'

/**
 * HDR-03 geometry helpers: find the standalone text links on a page and measure
 * their hit boxes. Everything runs in the page; `standaloneLinks` tags each link
 * it finds with `data-hit-probe="<index>"` so `otherTargets` and `extensionShift`
 * address the same elements without repeating the predicate.
 */

/** HDR-03 / D-08 target for a standalone text link. */
export const HIT_TARGET_PX = 44
/** WCAG 2.5.8 floor, applied to sized controls (BackButton, Button links). */
export const FLOOR_PX = 24

interface Rect {
  top: number
  left: number
  width: number
  height: number
}

export interface LinkBox {
  index: number
  label: string
  href: string
  selectorHint: string
  rect: Rect
  /** A sized control (Button, BackButton), measured against the floor only. */
  sized: boolean
  /** Description of the first ancestor that would clip the focus outline, else null. */
  clipped: string | null
}

/** Every standalone text link and sized-control link in `<main>`, in document order. */
export function standaloneLinks(page: Page): Promise<LinkBox[]> {
  return page.evaluate(() => {
    const OUTLINE = 4 // 2px outline + 2px offset
    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${
        typeof el.className === 'string' && el.className
          ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}`
          : ''
      }`
    for (const stale of document.querySelectorAll('[data-hit-probe]')) {
      stale.removeAttribute('data-hit-probe')
    }
    const out: LinkBox[] = []
    for (const a of document.querySelectorAll<HTMLAnchorElement>('main a[href]')) {
      const r = a.getBoundingClientRect()
      if (r.width <= 1 || r.height <= 1) continue
      if (getComputedStyle(a).visibility !== 'visible') continue
      if (a.closest('header, footer, nav, .blog-content')) continue
      // Card and tile links (block content inside), and icon-only decorations that
      // are hidden from assistive tech, are not standalone text links.
      if (a.querySelector('h1, h2, h3, h4, [data-slot="card"], div, p, ul, ol, li, section, img')) {
        continue
      }
      // Bordered or filled links are tiles, which carry their own padding.
      const style = getComputedStyle(a)
      if (
        Number.parseFloat(style.borderTopWidth) > 0 ||
        style.backgroundColor !== 'rgba(0, 0, 0, 0)'
      ) {
        continue
      }
      if (a.getAttribute('aria-hidden') === 'true' || (a.textContent ?? '').trim() === '') continue
      const inProse = [...(a.parentElement?.childNodes ?? [])].some(
        (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== ''
      )
      if (inProse) continue
      const sized =
        a.dataset.slot === 'button' ||
        [...a.classList].some((c) => c.startsWith('h-control-') || c.startsWith('min-h-control-'))
      let clipped: string | null = null
      for (let p = a.parentElement; p && p.tagName !== 'MAIN' && !clipped; p = p.parentElement) {
        const cs = getComputedStyle(p)
        const pr = p.getBoundingClientRect()
        const xClips = cs.overflowX === 'hidden' || cs.overflowX === 'clip'
        const yClips = cs.overflowY === 'hidden' || cs.overflowY === 'clip'
        if (
          (xClips && (r.left - OUTLINE < pr.left - 0.5 || r.right + OUTLINE > pr.right + 0.5)) ||
          (yClips && (r.top - OUTLINE < pr.top - 0.5 || r.bottom + OUTLINE > pr.bottom + 0.5))
        ) {
          clipped = describe(p)
        }
      }
      const index = out.length
      a.setAttribute('data-hit-probe', String(index))
      out.push({
        index,
        label: (a.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
        href: a.getAttribute('href') ?? '',
        selectorHint: describe(a),
        rect: {
          top: r.top + scrollY,
          left: r.left + scrollX,
          width: r.width,
          height: r.height,
        },
        sized,
        clipped,
      })
    }
    return out
  })
}

/**
 * For each tagged link, the other interactive targets whose box overlaps its box
 * by more than 0.5px on both axes (the link's own ancestors and descendants excluded).
 */
export function otherTargets(page: Page): Promise<Array<{ label: string; overlaps: string[] }>> {
  return page.evaluate(() => {
    const SELECTOR = 'a[href], button, input, select, textarea, [role="button"], summary'
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === 'visible'
    }
    const probes = [...document.querySelectorAll<HTMLElement>('[data-hit-probe]')]
    return probes.map((link) => {
      const r = link.getBoundingClientRect()
      const overlaps: string[] = []
      for (const other of document.querySelectorAll(SELECTOR)) {
        if (other === link || other.contains(link) || link.contains(other) || !visible(other)) {
          continue
        }
        const o = other.getBoundingClientRect()
        const dx = Math.min(r.right, o.right) - Math.max(r.left, o.left)
        const dy = Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top)
        if (dx > 0.5 && dy > 0.5) {
          overlaps.push(
            `${other.tagName.toLowerCase()} "${(other.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}" (${dx.toFixed(1)}x${dy.toFixed(1)}px)`
          )
        }
      }
      return { label: (link.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60), overlaps }
    })
  })
}

/**
 * Proves the hit-area extension moves nothing: measures one tagged link's text box
 * and the document height, zeroes the link's vertical padding and margin inline,
 * re-measures, restores the inline style and returns the deltas.
 */
export function extensionShift(
  page: Page,
  index: number
): Promise<{ top: number; left: number; scrollHeight: number }> {
  return page.evaluate((i) => {
    const link = document.querySelector<HTMLElement>(`[data-hit-probe="${i}"]`)
    if (!link) throw new Error(`no tagged link ${i}`)
    const measure = () => {
      const range = document.createRange()
      range.selectNodeContents(link)
      const rect = range.getClientRects()[0] ?? range.getBoundingClientRect()
      return {
        top: rect.top + scrollY,
        left: rect.left + scrollX,
        scrollHeight: document.documentElement.scrollHeight,
      }
    }
    const before = measure()
    const saved = link.getAttribute('style')
    link.style.paddingBlock = '0px'
    link.style.marginBlock = '0px'
    const after = measure()
    if (saved === null) link.removeAttribute('style')
    else link.setAttribute('style', saved)
    return {
      top: Math.abs(after.top - before.top),
      left: Math.abs(after.left - before.left),
      scrollHeight: Math.abs(after.scrollHeight - before.scrollHeight),
    }
  }, index)
}
