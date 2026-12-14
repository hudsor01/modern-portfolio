// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { firstChildTag, jsxAttributes, openingTags, rel, stripComments, walk } from './source-scan'

/**
 * STATE-01 / Phase 47 (D-12): an outline follows its element's border-radius, so a Link that
 * wraps a Card needs `rounded-card` on itself. No Link may wrap a Card any more: the cards
 * (project, blog index, category, related reading) are stretched-link cards whose own Card
 * draws the outline (STRETCHED_CARD -> FOCUS_PROXY, with `rounded-card` from card.tsx).
 * The detector stays so a returning wrapper is reported, and SITES pins "none".
 * (A `Card asChild` link is the card itself and is not a site.)
 */

const RADIUS = /(?<![\w:/-])rounded-card(?![\w/-])/

/** `<Link …>` opening tags whose first child element is a `<Card …>`. */
function cardWrappingLinks(src: string): string[] {
  const code = stripComments(src)
  const out: string[] = []
  let from = 0
  for (const open of openingTags(code, 'Link')) {
    from = code.indexOf(open, from) + open.length
    if (open.endsWith('/>')) continue
    const child = firstChildTag(code, from)
    if (child && /^<Card(?=[\s/>])/.test(child)) out.push(open)
  }
  return out
}

/** Sites whose class does not round the outline to the card. */
function unroundedCardLinks(src: string): string[] {
  return cardWrappingLinks(src).filter(
    (open) => !RADIUS.test(jsxAttributes(open).get('className') ?? '')
  )
}

/** Every card-wrapping link in src today: none (Phase 47, D-12; was project, blog index, category). */
const SITES: Record<string, number> = {}

describe('card-wrapping links round their focus outline', () => {
  it('no Link wraps a Card (Phase 47: the Card draws its own outline)', () => {
    const offenders: string[] = []
    const found: Record<string, number> = {}
    for (const abs of walk('src')) {
      if (!abs.endsWith('.tsx') || abs.includes('__tests__')) continue
      const src = readFileSync(abs, 'utf8')
      const sites = cardWrappingLinks(src)
      if (sites.length) found[rel(abs)] = sites.length
      for (const open of unroundedCardLinks(src))
        offenders.push(`${rel(abs)}: ${open.replace(/\s+/g, ' ')}`)
    }
    expect(offenders, 'add rounded-card so the focus outline follows the card corners').toEqual([])
    expect(found).toEqual(SITES)
  })

  it.each([
    [
      'bare className',
      '<Link href="/x" className="group block h-full">\n  <Card lift>x</Card>\n</Link>',
    ],
    [
      'cn() without the radius',
      '<Link href="/x" className={cn("group block", a)}><Card>x</Card></Link>',
    ],
    ['another radius', '<Link href="/x" className="group block rounded-xl"><Card>x</Card></Link>'],
    [
      'variant-only radius',
      '<Link href="/x" className="group block md:rounded-card"><Card>x</Card></Link>',
    ],
    ['no className', '<Link href="/x">\n  <Card asChild={false}>x</Card>\n</Link>'],
  ])('seeded negative: %s', (_name, src) => {
    expect(cardWrappingLinks(src)).toHaveLength(1)
    expect(unroundedCardLinks(src)).toHaveLength(1)
  })

  it.each([
    [
      'rounded-card',
      '<Link href="/x" className="group block h-full rounded-card"><Card>x</Card></Link>',
    ],
    [
      'rounded-card in cn()',
      '<Link href="/x" className={cn("group block", "rounded-card")}><Card>x</Card></Link>',
    ],
  ])('positive control: %s passes', (_name, src) => {
    expect(cardWrappingLinks(src)).toHaveLength(1)
    expect(unroundedCardLinks(src)).toEqual([])
  })

  it.each([
    [
      'Card asChild link (the link is the card)',
      '<Card asChild lift><Link href="/x">x</Link></Card>',
    ],
    ['Link wrapping a non-Card element', '<Link href="/x" className="block"><div>x</div></Link>'],
    ['Link wrapping a CardTitle', '<Link href="/x"><CardTitle>x</CardTitle></Link>'],
    [
      'stretched Card asChild with a CardLink in its title',
      '<Card asChild lift className={STRETCHED_CARD}><article><h3><CardLink href="/x">x</CardLink></h3></article></Card>',
    ],
  ])('not a site: %s', (_name, src) => {
    expect(cardWrappingLinks(src)).toEqual([])
  })
})
