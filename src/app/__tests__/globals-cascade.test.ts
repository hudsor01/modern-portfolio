// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { rel, walk } from '../../lib/__tests__/source-scan'
import { declarations, parse, stripCssComments } from './css-rules'

/**
 * Guard for UI-03 / A11Y-02: unlayered element rules beat every Tailwind utility,
 * so element typography must live in `@layer base`. Transitions and the focus
 * ring are deliberately unlayered; the transition rules are pinned by
 * `src/lib/__tests__/no-transition-all.test.ts`.
 */
const css = stripCssComments(readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8'))

const rules = parse(css)
const ELEMENTS = new Set([
  'html',
  'body',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'small',
  'strong',
  'b',
  'a',
  'button',
  'input',
  'textarea',
  'select',
  'label',
])
/** Type selector of a selector's subject (last compound): `a:hover` -> a, `h1 a` -> a. */
function subjectType(selector: string): string | undefined {
  const compound =
    selector
      .trim()
      .split(/[\s>+~]+/)
      .pop() ?? ''
  return /^([a-z][a-z0-9]*)(?![\w-])/.exec(compound)?.[1]
}
type Rules = ReturnType<typeof parse>

/** G2: `:focus` rules that draw a focus shadow or ring, declared or through `@apply`. */
function focusShadowOffenders(list: Rules): string[] {
  return list
    .filter((r) => r.selector.includes(':focus'))
    .filter(
      (r) =>
        /(^|[\s;{])(box-shadow|--tw-ring[\w-]*|--tw-shadow[\w-]*)\s*:/.test(r.body) ||
        /@apply[^;]*(?<![\w-])(?:[\w-]+:)*!?(?:ring|inset-ring|shadow|inset-shadow)(?:-|\s|;|!|$)/.test(
          r.body
        )
    )
    .map((r) => r.selector)
}

/** D-02: class names declared as an `@utility` and also written as a plain class rule selector. */
function utilityTwins(source: string): string[] {
  const text = stripCssComments(source)
  const utilities = new Set([...text.matchAll(/@utility\s+([\w-]+)/g)].map((m) => m[1] ?? ''))
  const plain = new Set(
    parse(text).flatMap((r) =>
      [...r.selector.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1] ?? '')
    )
  )
  return [...utilities].filter((name) => plain.has(name))
}

/**
 * The three carve-outs that may drop the outline under :focus-visible (D-F1, Phase 47 D-04:
 * the card link's outline is drawn by its Card through FOCUS_PROXY).
 */
const OUTLINE_CARVE_OUTS = [
  '[data-card-link]:focus-visible',
  '[data-focus-target]:focus-visible',
  'main[tabindex="-1"]:focus-visible',
]

/**
 * G3: `:focus` rules other than the one global `*:focus-visible` that change the outline,
 * declared (`outline`, `outline-width|style|color|offset`) or through `@apply outline-*`.
 */
function outlineOverrides(list: Rules): string[] {
  return list
    .filter((r) => r.selector.includes(':focus') && r.selector !== '*:focus-visible')
    .filter(
      (r) =>
        /(^|[\s;{])outline(-width|-style|-color|-offset)?\s*:/.test(r.body) ||
        /@apply[^;]*(?<![\w-])(?:[\w-]+:)*!?outline(?:-|\s|;|!|$)/.test(r.body)
    )
    .map((r) => r.selector)
    .sort()
}

const TYPOGRAPHIC =
  /(^|;|\s)(font-family|font-size|font-weight|line-height|letter-spacing|color|text-transform)\s*:/

describe('globals.css cascade', () => {
  it('has no unlayered element rule that sets a typographic property', () => {
    const offenders = rules.filter(
      (r) =>
        r.parents.length === 0 &&
        r.selector.split(',').some((s) => ELEMENTS.has(subjectType(s) ?? '')) &&
        TYPOGRAPHIC.test(r.body)
    )
    expect(offenders.map((r) => r.selector)).toEqual([])
  })

  it('has no unlayered universal rule that sets border-color (it would beat every border-* utility)', () => {
    const offenders = rules.filter(
      (r) =>
        r.parents.length === 0 &&
        r.selector.split(',').some((s) => s.trim() === '*') &&
        /(^|;|\s)border-color\s*:/.test(r.body)
    )
    expect(offenders.map((r) => r.selector)).toEqual([])
    const base = rules.find((r) => r.selector === '*' && r.parents.includes('@layer base'))
    expect(base?.body).toContain('border-color: var(--color-border)')
  })

  it('flags unlayered pseudo-class and descendant element rules too', () => {
    const probe = parse('a:hover { color: red } h1 a { font-size: 1px } .x a { color: red }')
    const flagged = probe.filter(
      (r) =>
        r.selector.split(',').some((s) => ELEMENTS.has(subjectType(s) ?? '')) &&
        TYPOGRAPHIC.test(r.body)
    )
    expect(flagged.map((r) => r.selector)).toEqual(['a:hover', 'h1 a', '.x a'])
  })

  it('keeps element typography inside @layer base', () => {
    const h1 = rules.find((r) => r.selector === 'h1' && r.parents.includes('@layer base'))
    expect(h1?.body).toContain('font-size: var(--h1-font-size)')
  })

  describe('H1 fluid clamp (25.1)', () => {
    const WHY =
      'the H1 size is one :root clamp: 30px at 320 to 42px at 640, 42px above (owner decision 25.1, floor lowered so the longest title word fits beside a classic scrollbar); do not reintroduce hero-title'
    const SHAPE =
      /^clamp\(calc\(([\d.]+)rem \/ 14\), calc\(([\d.]+)rem \/ 14 \+ ([\d.]+)vw\), var\(--font-size-6xl\)\)$/
    const REAL = 'clamp(calc(30rem / 14), calc(18rem / 14 + 3.75vw), var(--font-size-6xl))'
    const sixXl = Number(css.match(/@theme\s*\{[^}]*--font-size-6xl:\s*([\d.]+)rem/)?.[1]) * 14

    const sizeAt = (value: string, width: number): number => {
      const m = value.match(SHAPE)
      const [floor, base, slope] = [Number(m?.[1]), Number(m?.[2]), Number(m?.[3])]
      return Math.min(sixXl, Math.max(floor, base + (slope / 100) * width))
    }

    function h1ClampProblems(value: string): string[] {
      const m = value.match(SHAPE)
      if (!m) return ['shape mismatch']
      const problems: string[] = []
      const floor = Number(m[1])
      if (floor > 33 || floor < 12) problems.push(`floor ${floor}px outside 12..33`)
      if (sizeAt(value, 640) !== 42) problems.push('does not reach 42px at 640')
      if (sizeAt(value, 639) >= 42) problems.push('reaches 42px below 640')
      if (sizeAt(value, 320) !== floor) problems.push('size at 320 is not the floor')
      return problems
    }

    const decls = declarations(css).filter((d) => d.property === '--h1-font-size')

    it('C1: one --h1-font-size, in :root, with the exact clamp', () => {
      expect(decls.length, WHY).toBe(1)
      expect(decls[0]?.context, WHY).toEqual([':root'])
      expect(decls[0]?.value, WHY).toBe(REAL)
    })

    it('C2: the clamp measures 30 / 31.5 / 32.625 / 42 and never decreases', () => {
      expect(sixXl).toBe(42)
      expect(h1ClampProblems(REAL), WHY).toEqual([])
      expect(sizeAt(REAL, 320)).toBe(30)
      expect(sizeAt(REAL, 360)).toBeCloseTo(31.5, 4)
      expect(sizeAt(REAL, 390)).toBeCloseTo(32.625, 4)
      expect(sizeAt(REAL, 640)).toBe(42)
      expect(sizeAt(REAL, 1440)).toBe(42)
      for (let w = 320; w < 1440; w++) {
        expect(sizeAt(REAL, w + 1)).toBeGreaterThanOrEqual(sizeAt(REAL, w))
      }
    })

    // Measured in Chromium, Firefox and WebKit: "Implementation" (the longest real title
    // word) is 7.0em in Playfair 600 at -0.025em tracking, plus ~4px of ink overhang that
    // counts toward scrollWidth. The narrowest H1 box is the blog post header card, 234px
    // at a 320 viewport; a classic desktop scrollbar (up to 17px) takes that from layout.
    const LONGEST_WORD_EM = 7.0
    const OVERHANG_PX = 4
    const NARROWEST_BOX_AT_320 = 234
    const CLASSIC_SCROLLBAR_PX = 17
    const fitsAt320 = (value: string) =>
      sizeAt(value, 320) * LONGEST_WORD_EM + OVERHANG_PX <=
      NARROWEST_BOX_AT_320 - CLASSIC_SCROLLBAR_PX

    it('C4: the longest title word fits the narrowest H1 box at 320 beside a classic scrollbar', () => {
      expect(fitsAt320(REAL), WHY).toBe(true)
      // seeded negative: the first 25.1 clamp (32px at 320) overflowed under CI's scrollbar
      expect(
        fitsAt320('clamp(calc(32rem / 14), calc(22rem / 14 + 3.125vw), var(--font-size-6xl))')
      ).toBe(false)
    })

    it('C5: the h1 rule breaks a word that still cannot fit rather than overflow', () => {
      const h1 = rules.find((r) => r.selector === 'h1' && r.parents.includes('@layer base'))
      expect(h1?.body, WHY).toContain('overflow-wrap: break-word')
    })

    it('C2: seeded negatives are reported', () => {
      const v = (floor: string, slope: string) =>
        `clamp(calc(${floor}rem / 14), calc(18rem / 14 + ${slope}vw), var(--font-size-6xl))`
      expect(h1ClampProblems(v('36', '3.75')).join()).toContain('floor 36px')
      expect(h1ClampProblems(v('30', '4.5')).join()).toContain('reaches 42px below 640')
      expect(h1ClampProblems(v('30', '3')).join()).toContain('does not reach 42px at 640')
      expect(
        h1ClampProblems('clamp(30px, calc(18rem / 14 + 3.75vw), var(--font-size-6xl))')
      ).toEqual(['shape mismatch'])
    })

    it('C3: base h1 consumes it and hero-title is gone', () => {
      const h1 = rules.find((r) => r.selector === 'h1' && r.parents.includes('@layer base'))
      expect(h1?.body, WHY).toContain('font-size: var(--h1-font-size)')
      expect(css, WHY).not.toMatch(/@utility\s+hero-title\b/)
      const users = walk('src').filter((f) => readFileSync(f, 'utf8').includes('hero-title'))
      expect(users.map(rel), WHY).toEqual([])
    })
  })

  it('makes Tailwind font-sans resolve to Spline via the theme token (no shadowed custom utility)', () => {
    expect(css).toMatch(/@theme\s*\{[^}]*--font-sans:\s*var\(--font-spline\)/)
    expect(css).not.toMatch(/@utility\s+font-sans\b/)
  })

  it('G1: exactly one unlayered *:focus-visible rule draws the 2px solid ring outline at offset 2px', () => {
    const matches = rules.filter((r) => r.selector === '*:focus-visible')
    expect(matches).toHaveLength(1)
    expect(matches[0]?.parents).toEqual([])
    const body = (matches[0]?.body ?? '').replace(/\s+/g, ' ')
    expect(body).toContain('outline: 2px solid var(--color-ring)')
    expect(body).toContain('outline-offset: 2px')
  })

  it('G2: no :focus rule in globals.css declares a box-shadow or a ring', () => {
    expect(focusShadowOffenders(rules)).toEqual([])
  })

  it('G2 seeded negatives: a focus shadow, a ring variable and an @apply ring are reported', () => {
    expect(focusShadowOffenders(parse('.x:focus { box-shadow: 0 0 0 2px red }'))).toEqual([
      '.x:focus',
    ])
    expect(focusShadowOffenders(parse('.x:focus-visible { --tw-ring-color: red }'))).toEqual([
      '.x:focus-visible',
    ])
    expect(focusShadowOffenders(parse('.x:focus-visible { @apply ring-2 ring-ring; }'))).toEqual([
      '.x:focus-visible',
    ])
    expect(focusShadowOffenders(parse('.x:focus-within { @apply shadow-md; }'))).toEqual([
      '.x:focus-within',
    ])
    expect(
      focusShadowOffenders(parse('.x:focus { color: red } .x:hover { box-shadow: none }'))
    ).toEqual([])
  })

  it('G3: only the three carve-outs change the outline under :focus, and they only drop it', () => {
    expect(outlineOverrides(rules)).toEqual(OUTLINE_CARVE_OUTS)
    for (const selector of OUTLINE_CARVE_OUTS) {
      const body = (rules.find((r) => r.selector === selector)?.body ?? '').trim()
      expect(body.replace(/\s+/g, ' '), selector).toBe('outline: none;')
    }
  })

  it('G3 seeded negatives: outline overrides in other :focus rules are reported', () => {
    const cases: Array<[string, string]> = [
      ['.card:focus-visible { outline: none }', '.card:focus-visible'],
      ['a:focus-visible { outline-width: 0 }', 'a:focus-visible'],
      ['.x:focus { outline: 0 }', '.x:focus'],
      ['.x:focus-visible { outline-style: none }', '.x:focus-visible'],
      ['.x:focus-visible { outline-color: transparent }', '.x:focus-visible'],
      ['.x:focus-visible { @apply outline-none; }', '.x:focus-visible'],
      ['@utility y { &:focus-visible { outline: none } }', '&:focus-visible'],
      ['@layer base { button:focus { outline: none !important } }', 'button:focus'],
    ]
    for (const [source, selector] of cases) {
      expect(outlineOverrides(parse(source)), source).toEqual([selector])
    }
    expect(outlineOverrides(parse('*:focus-visible { outline: 2px solid red }'))).toEqual([])
    expect(outlineOverrides(parse('.x:focus-visible { border-radius: 2px }'))).toEqual([])
  })

  it('keeps the skip-link target focus rule unlayered', () => {
    const rule = rules.find((r) => r.selector === 'main[tabindex="-1"]:focus-visible')
    expect(rule?.parents).toEqual([])
    expect(rule?.body).toContain('outline: none')
  })

  it('keeps the card-link focus rule unlayered, so it beats *:focus-visible', () => {
    const rule = rules.find((r) => r.selector === '[data-card-link]:focus-visible')
    expect(rule?.parents).toEqual([])
    expect((rule?.body ?? '').trim().replace(/\s+/g, ' ')).toBe('outline: none;')
  })

  it('keeps the on-load focus-target rule unlayered, so it beats *:focus-visible', () => {
    const rule = rules.find((r) => r.selector === '[data-focus-target]:focus-visible')
    expect(rule?.parents).toEqual([])
    expect(rule?.body).toContain('outline: none')
  })
  describe('shared text-link style (A11Y-03)', () => {
    const decls = (body: string) =>
      body
        .split(';')
        .map((d) => d.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .sort()
    const find = (selector: string, parent?: string) =>
      rules.find(
        (r) => r.selector === selector && (parent === undefined || r.parents.includes(parent))
      )
    // the utility's own declarations are the body minus its nested rules
    const own = (body: string) => body.replace(/&[^{]*\{[^}]*\}/g, '')

    it('declares the text-link utility', () => {
      const raw = css.slice(css.indexOf('@utility text-link'))
      const block = raw.slice(0, raw.indexOf('\n}') + 2)
      const d = decls(own(block.slice(block.indexOf('{') + 1, -2)))
      expect(d).toEqual(
        decls(`color: var(--color-primary);
          text-decoration-line: underline;
          text-decoration-thickness: 1px;
          text-underline-offset: 0.25rem;
          text-decoration-color: currentColor`)
      )
      expect(find('&:hover', '@utility text-link')?.body).toMatch(
        /color:\s*var\(--color-primary-hover\)[\s\S]*text-decoration-thickness:\s*2px/
      )
      expect(find('&:focus-visible', '@utility text-link')?.body).toContain(
        'border-radius: var(--radius-sm)'
      )
    })

    it('styles .blog-content a identically in @layer utilities', () => {
      const a = find('.blog-content a', '@layer utilities')
      expect(decls(a?.body ?? '')).toEqual(
        decls(`color: var(--color-primary);
          text-decoration-line: underline;
          text-decoration-thickness: 1px;
          text-underline-offset: 0.25rem;
          text-decoration-color: currentColor`)
      )
      expect(find('.blog-content a:hover', '@layer utilities')?.body).toMatch(
        /color:\s*var\(--color-primary-hover\)[\s\S]*text-decoration-thickness:\s*2px/
      )
      expect(find('.blog-content a:focus-visible', '@layer utilities')?.body).toContain(
        'border-radius: var(--radius-sm)'
      )
    })

    it('has no global a rule that sets text-decoration', () => {
      const offenders = rules.filter((r) => r.selector === 'a' && /text-decoration/.test(r.body))
      expect(offenders).toEqual([])
    })
  })

  it('reserves a stable scrollbar gutter on html inside @layer base (F-20)', () => {
    const html = rules.filter(
      (r) => r.selector === 'html' && r.parents.some((p) => p.startsWith('@layer base'))
    )
    expect(html.some((r) => /scrollbar-gutter:\s*stable/.test(r.body))).toBe(true)
  })

  it('styles scrollbars with standard properties, never ::-webkit-scrollbar (WR-01)', () => {
    // A custom webkit scrollbar takes space on overlay-scrollbar platforms, where
    // Chromium and WebKit then drop the stable gutter under overflow: hidden.
    expect(css).not.toMatch(/::-webkit-scrollbar/)
    const html = rules.find(
      (r) =>
        r.selector === 'html' && r.parents.includes('@layer base') && /scrollbar-color/.test(r.body)
    )
    expect(html?.body).toMatch(/scrollbar-color:\s*var\(--color-border\)\s+var\(--color-muted\)/)
    expect(html?.body).toMatch(/scrollbar-width:\s*thin/)
  })

  it('cancels react-remove-scroll-bar margin compensation where the gutter is stable (WR-01)', () => {
    // Layered !important is what beats the library's injected unlayered !important.
    const lock = rules.find((r) => r.selector === 'body[data-scroll-locked]')
    expect(lock?.parents).toEqual(['@layer base', '@supports (scrollbar-gutter: stable)'])
    expect(lock?.body).toMatch(/margin-right:\s*0\s*!important/)
    expect(lock?.body).toMatch(/--removed-body-scroll-bar-size:\s*0px\s*!important/)
  })

  describe('heading looks share the h2-h4 rules (D-01c)', () => {
    const selectorList = (r: Rules[number]) => r.selector.split(',').map((x) => x.trim())
    for (const n of [2, 3, 4]) {
      it(`h${n} and .look-h${n} are one rule in @layer base, and no other rule selects .look-h${n}`, () => {
        const withElement = rules.filter(
          (r) => r.parents.includes('@layer base') && selectorList(r).includes(`h${n}`)
        )
        expect(withElement).toHaveLength(1)
        expect(withElement.map(selectorList)).toEqual([[`h${n}`, `.look-h${n}`]])
        const withLook = rules.filter((r) => new RegExp(`\\.look-h${n}(?![\\w-])`).test(r.selector))
        expect(withLook).toEqual(withElement)
      })
    }
  })

  it('D-02: no class is defined both as a plain class rule and as an @utility', () => {
    expect(utilityTwins(readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8'))).toEqual(
      []
    )
  })

  it('D-02 seeded negatives: a plain/@utility twin is reported, distinct names are not', () => {
    expect(utilityTwins('.x { color: red } @utility x { color: red }')).toEqual(['x'])
    expect(utilityTwins('.x{color:red} @utility y{color:red}')).toEqual([])
  })
})
