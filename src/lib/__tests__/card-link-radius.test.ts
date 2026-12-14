// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { firstChildTag, jsxAttributes, openingTags, rel, stripComments, walk } from './source-scan'

/**
 * STATE-01: the one focus indicator is the global `*:focus-visible` outline, and an
 * outline follows its element's border-radius. A link that wraps a Card (the project,
 * blog-index and blog-category cards) has no chrome of its own, so without the card's
 * radius its outline draws a square box around a 14px-cornered card. Such a link must
 * carry `rounded-card`. (A `Card asChild` link is the card itself and is not a site.)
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

/** Every card-wrapping link in src today (staleness pin: a new site must be added here). */
const SITES: Record<string, number> = {
  // project-card.tsx no longer wraps its Card in a Link (Phase 47, D-01); Plan 05 empties SITES.
  'src/app/blog/_components/blog-list.tsx': 1,
  'src/app/blog/category/[slug]/page.tsx': 1,
}

describe('card-wrapping links round their focus outline', () => {
  it('every Link that wraps a Card carries rounded-card', () => {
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
  ])('not a site: %s', (_name, src) => {
    expect(cardWrappingLinks(src)).toEqual([])
  })
})
