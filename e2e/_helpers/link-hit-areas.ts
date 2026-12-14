import type { Page } from '@playwright/test'
import { LINK_HIT_AREA } from '../../src/components/ui/control'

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

interface LinkBox {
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

/** Every standalone text link and sized-control link in `<main>` (or the footer), in document order. */
export function standaloneLinks(
  page: Page,
  scope: 'main' | 'footer' = 'main'
): Promise<LinkBox[]> {
  return page.evaluate((root) => {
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
    for (const a of document.querySelectorAll<HTMLAnchorElement>(`${root} a[href]`)) {
      const r = a.getBoundingClientRect()
      if (r.width <= 1 || r.height <= 1) continue
      if (getComputedStyle(a).visibility !== 'visible') continue
      // Footer section links sit in a nav, so the exclusion applies to main only.
      if (root === 'main' && a.closest('header, footer, nav, .blog-content')) continue
      // A card's title link is not a standalone text link: its hit area is the whole card
      // through the overlay (Phase 47).
      if (a.matches('[data-card-link]')) continue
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
      for (let p = a.parentElement; p && p.tagName !== root.toUpperCase() && !clipped; p = p.parentElement) {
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
  }, scope)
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
 * The display each LINK_HIT_AREA link had before Phase 37 (f117bb5e), where it was not
 * the anchor's default `inline`. `extensionShift` restores it with the constant removed,
 * so a shift caused by the display change (baseline, wrapping, centring) counts too.
 */
const PRE_HIT_AREA_DISPLAY: Array<{
  selector: string
  display: 'inline-flex' | 'inline-block' | 'flex'
  width?: string
}> = [
  // home "View all projects" and the blog post's two back links: inline-flex items-center.
  { selector: 'a[data-track-location="home-featured"][href="/projects"]', display: 'inline-flex' },
  { selector: 'article a[href="/blog"]', display: 'inline-flex' },
  // NotFoundShell's link: inline-block.
  { selector: 'a[data-track-location="not-found"]', display: 'inline-block' },
  // The footer wordmark: the UI-SPEC checker resolution makes the phone wordmark a `flex w-fit`
  // box, so its check isolates the padding/negative-margin pair (the owner accepted a taller
  // phone footer, D-02). Other footer links restore the default `inline`.
  { selector: 'footer a[href="/"]', display: 'flex', width: 'fit-content' },
  // The other footer links: the phone footer is inline-flex (owner-accepted taller phone footer, D-02),
  // so the check isolates the padding/negative-margin pair. Against a plain inline link a wrapped
  // label's list item is 5px taller (strut line box), which is the display change, not the extension.
  { selector: 'footer a[href]', display: 'inline-flex' },
]

/**
 * Proves the hit-area extension moves nothing. Measures one tagged link's text line (a
 * Range over its first text node), the tops of the nearest boxes before and after it (in
 * a vertically centred layout a height change moves the boxes before it, not after), and
 * the document height; then takes the extension away (the LINK_HIT_AREA classes removed
 * and the pre-phase display restored from PRE_HIT_AREA_DISPLAY, else `inline`; a link
 * without the constant has its vertical padding and margin zeroed), re-measures,
 * restores the link and returns the deltas.
 */
export function extensionShift(
  page: Page,
  index: number,
  tokenSets: string[][] = [LINK_HIT_AREA.split(/\s+/)]
): Promise<{
  top: number
  left: number
  prev: number
  next: number
  scrollHeight: number
  constant: boolean
}> {
  return page.evaluate(
    ({ i, tokenSets: sets, baselines }) => {
      const link = document.querySelector<HTMLElement>(`[data-hit-probe="${i}"]`)
      if (!link) throw new Error(`no tagged link ${i}`)
      const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT)
      let text: Node | null = walker.nextNode()
      while (text && (text.textContent ?? '').trim() === '') text = walker.nextNode()
      if (!text) throw new Error(`tagged link ${i} has no text`)
      let prev: Element | null = null
      let next: Element | null = null
      for (let el: Element | null = link; el && el.tagName !== 'MAIN' && el.tagName !== 'FOOTER';
        el = el.parentElement
      ) {
        prev ??= el.previousElementSibling
        next ??= el.nextElementSibling
      }
      const topOf = (el: Element | null) => (el ? el.getBoundingClientRect().top + scrollY : 0)
      const measure = () => {
        const range = document.createRange()
        range.selectNodeContents(text as Node)
        const rect = range.getClientRects()[0] ?? range.getBoundingClientRect()
        return {
          top: rect.top + scrollY,
          left: rect.left + scrollX,
          prev: topOf(prev),
          next: topOf(next),
          scrollHeight: document.documentElement.scrollHeight,
        }
      }
      const before = measure()
      const savedStyle = link.getAttribute('style')
      const savedClass = link.getAttribute('class')
      const tokens = sets.find((set) => set.every((t) => link.classList.contains(t))) ?? []
      const constant = tokens.length > 0
      if (constant) {
        link.classList.remove(...tokens)
        const display = baselines.find((b) => link.matches(b.selector))?.display ?? 'inline'
        link.style.display = display
        if (display === 'inline-flex') link.style.alignItems = 'center'
        const width = baselines.find((b) => link.matches(b.selector))?.width
        if (width) link.style.width = width
      } else {
        link.style.paddingBlock = '0px'
        link.style.marginBlock = '0px'
      }
      const after = measure()
      if (savedClass === null) link.removeAttribute('class')
      else link.setAttribute('class', savedClass)
      if (savedStyle === null) link.removeAttribute('style')
      else link.setAttribute('style', savedStyle)
      return {
        top: Math.abs(after.top - before.top),
        left: Math.abs(after.left - before.left),
        prev: Math.abs(after.prev - before.prev),
        next: Math.abs(after.next - before.next),
        scrollHeight: Math.abs(after.scrollHeight - before.scrollHeight),
        constant,
      }
    },
    { i: index, tokenSets, baselines: PRE_HIT_AREA_DISPLAY }
  )
}

/**
 * Proves the extended box takes the click: scrolls the tagged link to the middle of the
 * viewport, then hit-tests (`elementFromPoint`) points inside its box but outside its text
 * line: 3px above and below the text line, and 2px inside the box's top and bottom edges,
 * at the text's horizontal centre. Returns a description of each point that does not
 * resolve to the link or a descendant (a sibling painted over the padding, say). A point
 * outside the box is reported too: the extension is then too small to test.
 */
export function hitProbeMisses(page: Page, index: number): Promise<string[]> {
  return page.evaluate((i) => {
    const link = document.querySelector<HTMLElement>(`[data-hit-probe="${i}"]`)
    if (!link) throw new Error(`no tagged link ${i}`)
    link.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT)
    let text: Node | null = walker.nextNode()
    while (text && (text.textContent ?? '').trim() === '') text = walker.nextNode()
    if (!text) throw new Error(`tagged link ${i} has no text`)
    const range = document.createRange()
    range.selectNodeContents(text)
    const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0)
    const box = link.getBoundingClientRect()
    const first = lines[0] ?? range.getBoundingClientRect()
    const last = lines.at(-1) ?? first
    const x = (first.left + first.right) / 2
    const points: Array<[string, number, number]> = [
      ['3px above the text line', (first.left + first.right) / 2, first.top - 3],
      ['3px below the text line', (last.left + last.right) / 2, last.bottom + 3],
      ['2px inside the top edge', x, box.top + 2],
      ['2px inside the bottom edge', (last.left + last.right) / 2, box.bottom - 2],
    ]
    const misses: string[] = []
    for (const [where, px, py] of points) {
      if (px < box.left || px > box.right || py < box.top || py > box.bottom) {
        misses.push(`${where} (${px.toFixed(1)}, ${py.toFixed(1)}) is outside the link box`)
        continue
      }
      const hit = document.elementFromPoint(px, py)
      if (!hit || !link.contains(hit)) {
        const what = hit
          ? `${hit.tagName.toLowerCase()}${typeof hit.className === 'string' && hit.className ? `.${hit.className.trim().split(/\s+/).slice(0, 3).join('.')}` : ''}`
          : 'nothing'
        misses.push(`${where} hits ${what}`)
      }
    }
    return misses
  }, index)
}
