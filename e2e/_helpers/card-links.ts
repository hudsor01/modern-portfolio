import { expect, type Locator, type Page } from '@playwright/test'
import { settleTransitions } from './settle'

/**
 * Detectors for the stretched-link card pattern (Phase 47, D-01/D-05/D-06/D-10): a Card
 * holds exactly one link, `a[data-card-link]` inside its heading, whose `::after` covers
 * the card. Each detector returns a list of problem strings (empty = clean), so a spec
 * asserts `toEqual([])` and a seeded negative asserts a non-empty list. `cards` is a
 * document-level CSS selector for the card roots (e.g. `main [data-slot="card"]:has(...)`).
 */

/** The five click points of a card: 16 px inside each corner (a 4 px inset lands in the rounded, clipped corner) and the centre. */
export const CARD_POINTS = ['top-left', 'top-right', 'centre', 'bottom-left', 'bottom-right'] as const
type CardPoint = (typeof CARD_POINTS)[number]

const INSET = 16

/**
 * Scrolls so a point on the card is mid-viewport and returns its viewport coordinates
 * (a card can be taller than a phone viewport, so one scroll cannot reach every point).
 */
export async function scrollToCardPoint(card: Locator, point: CardPoint): Promise<{ x: number; y: number }> {
  return card.evaluate(
    (el, args) => {
      const r = el.getBoundingClientRect()
      const at = {
        'top-left': { x: r.left + args.inset, y: r.top + args.inset },
        'top-right': { x: r.right - args.inset, y: r.top + args.inset },
        'bottom-left': { x: r.left + args.inset, y: r.bottom - args.inset },
        centre: { x: r.left + r.width / 2, y: r.top + r.height / 2 },
        'bottom-right': { x: r.right - args.inset, y: r.bottom - args.inset },
      }[args.point]
      window.scrollBy({ top: at.y - window.innerHeight / 2, behavior: 'instant' })
      const after = el.getBoundingClientRect()
      return {
        x: at.x - r.left + after.left,
        y: at.y - r.top + after.top,
      }
    },
    { point, inset: INSET },
  )
}

/** The normalised heading text of every card matched by `cards`, in document order. */
export async function cardHeadings(page: Page, cards: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
    return [...document.querySelectorAll(selector)].map((card) => norm(card.querySelector('h2, h3')?.textContent))
  }, cards)
}

export async function cardStructureProblems(page: Page, cards: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
    const problems: string[] = []
    const all = [...document.querySelectorAll(selector)]
    if (all.length === 0) problems.push(`no cards match ${selector}`)
    for (const card of all) {
      const links = [...card.querySelectorAll('a')]
      const mine = card.querySelector('a[data-card-link]')
      const id = mine?.getAttribute('href') ?? norm(card.textContent).slice(0, 30)
      const fail = (message: string) => problems.push(`${id}: ${message}`)
      if (links.length !== 1) fail(`${links.length} links in the card, expected 1`)
      if (card.querySelectorAll('a[data-card-link]').length !== 1) fail('not exactly one a[data-card-link]')
      if (card.querySelector('button, input, select, textarea, [tabindex="0"]')) fail('a second focusable element')
      if (card.closest('a')) fail('card sits inside a link')
      if (getComputedStyle(card).position !== 'relative') fail('card is not position: relative')
      if (!mine) continue
      const heading = mine.closest('h2, h3')
      if (!heading || !card.contains(heading)) fail('link is not inside a card heading')
      if (mine.hasAttribute('aria-label') || mine.hasAttribute('aria-labelledby'))
        fail('link carries aria-label/aria-labelledby')
      if (heading && norm(mine.textContent) !== norm(heading.textContent)) fail('link text differs from the heading')
      const after = getComputedStyle(mine, '::after')
      if (after.position !== 'absolute' || after.content === 'none') fail('link ::after is not an absolute overlay')
    }
    return problems
  }, cards)
}

/** The link must be the element at the card's corners, centre and (when present) featured badge, and nothing just outside the card. */
export async function cardHitProblems(page: Page, card: Locator): Promise<string[]> {
  // The pointer must not have moved onto the page: hovering an escaped overlay lifts its card
  // (hover-lift's transform makes the card its containing block) and hides the escape.
  await card.scrollIntoViewIfNeeded()
  await settleTransitions(page)
  const id = (await card.locator('a[data-card-link]').first().getAttribute('href')) ?? 'card'
  const problems: string[] = []
  // Each point is checked right after its own scroll: a later scroll would stale earlier coordinates.
  const check = async (name: string, at: { x: number; y: number }) => {
    const hit = await card.evaluate(
      (el, p) => {
        const link = el.querySelector('a[data-card-link]')
        const top = document.elementFromPoint(p.x, p.y)
        if (!link || !top) return 'no element at the point'
        return top === link || link.contains(top) ? '' : `${top.tagName.toLowerCase()} is on top of the link`
      },
      at,
    )
    if (hit) problems.push(`${id} ${name}: ${hit}`)
  }
  for (const name of CARD_POINTS) await check(name, await scrollToCardPoint(card, name))
  // Just outside the card the link must not be hit: an overlay that escaped the card (no positioned
  // ancestor) is the link's own ::after, so it passes every point inside and is only visible out here.
  await scrollToCardPoint(card, 'centre')
  const outside = await card.evaluate((el) => {
    const link = el.querySelector('a[data-card-link]')
    const r = el.getBoundingClientRect()
    const top = document.elementFromPoint(r.left + r.width / 2, r.top - 2)
    return !!link && !!top && (top === link || link.contains(top))
  })
  if (outside) problems.push(`${id} outside: the link overlay extends past the card`)
  const badge = card.locator('[data-slot="featured-badge"]')
  if ((await badge.count()) > 0) {
    await badge.first().scrollIntoViewIfNeeded()
    const box = await badge.first().boundingBox()
    if (box) await check('featured badge', { x: box.x + box.width / 2, y: box.y + box.height / 2 })
  }
  return problems
}

const TEXT_PROPERTIES = [
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'color',
  'letter-spacing',
  'text-decoration',
] as const

export async function cardStyleProblems(page: Page, cards: string): Promise<string[]> {
  return page.evaluate(
    ({ selector, properties }) => {
      const problems: string[] = []
      const rows = new Map<number, number[]>()
      for (const card of document.querySelectorAll(selector)) {
        const mine = card.querySelector('a[data-card-link]')
        const heading = mine?.closest('h2, h3')
        const id = mine?.getAttribute('href') ?? '?'
        if (!mine || !heading) {
          problems.push(`${id}: no link/heading pair`)
          continue
        }
        const a = getComputedStyle(mine)
        const h = getComputedStyle(heading)
        for (const p of properties)
          if (a.getPropertyValue(p) !== h.getPropertyValue(p))
            problems.push(`${id}: ${p} link "${a.getPropertyValue(p)}" != heading "${h.getPropertyValue(p)}"`)
        if (a.paddingTop !== '0px' || a.paddingLeft !== '0px') problems.push(`${id}: link has padding`)
        if (a.borderTopWidth !== '0px') problems.push(`${id}: link has a border`)
        if (a.backgroundColor !== 'rgba(0, 0, 0, 0)') problems.push(`${id}: link has a background`)
        const c = getComputedStyle(card)
        if (c.borderTopLeftRadius !== '14px') problems.push(`${id}: card radius ${c.borderTopLeftRadius}`)
        if (c.outlineStyle !== 'none') problems.push(`${id}: card outlined at rest (${c.outlineStyle})`)
        const rect = card.getBoundingClientRect()
        const key = Math.round((rect.top + window.scrollY) / 4)
        rows.set(key, [...(rows.get(key) ?? []), rect.height])
      }
      for (const heights of rows.values())
        if (Math.max(...heights) - Math.min(...heights) > 0.5)
          problems.push(`cards in one row differ in height: ${heights.map((x) => x.toFixed(1)).join(', ')}`)
      return problems
    },
    { selector: cards, properties: [...TEXT_PROPERTIES] },
  )
}

/**
 * Rest vs hover of one card: it lifts, takes a deeper shadow and the primary/40 border, and
 * a cover image (`cover`) scales. `primary40` is the resolved `color-mix(... primary 40% ...)`.
 */
export async function cardHoverProblems(
  page: Page,
  card: Locator,
  primary40: string,
  cover: boolean,
): Promise<string[]> {
  const read = () =>
    card.evaluate((el) => {
      const s = getComputedStyle(el)
      const img = el.querySelector('img')
      return {
        transform: s.transform,
        boxShadow: s.boxShadow,
        border: s.borderTopColor,
        // Tailwind 4's scale-105 sets the `scale` property, not `transform`.
        image: img ? (getComputedStyle(img).scale !== 'none' || getComputedStyle(img).transform !== 'none') : null,
      }
    })
  await card.scrollIntoViewIfNeeded()
  await expect(card).toBeVisible()
  await page.mouse.move(0, 0)
  await settleTransitions(page)
  const rest = await read()
  await card.hover()
  await settleTransitions(page)
  const hovered = await read()
  const problems: string[] = []
  if (rest.transform !== 'none') problems.push(`rest transform ${rest.transform}`)
  if (hovered.transform === 'none') problems.push('card does not lift on hover')
  if (hovered.boxShadow === rest.boxShadow) problems.push('shadow unchanged on hover')
  if (hovered.border !== primary40) problems.push(`hover border ${hovered.border}, expected ${primary40}`)
  if (cover && hovered.image !== true) problems.push('cover does not scale on hover')
  if (cover && rest.image === true) problems.push('cover is scaled at rest')
  return problems
}
