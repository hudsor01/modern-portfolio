// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CONTROL_HOVER, FIELD_STATE, FOCUS_PROXY } from '../../components/ui/control'
import {
  classRegions,
  classTokenList,
  constantClassRegions,
  jsxAttributes,
  openingTags,
  rel,
  splitVariants,
  stripComments,
  walk,
} from './source-scan'

/**
 * Guard for STATE-01 (focus half), D-F1..D-F3: the global unlayered
 * `*:focus-visible { outline: 2px solid var(--color-ring); outline-offset: 2px }`
 * in globals.css is the one focus indicator. Components never add a ring, an
 * outline override or a focus shadow; fields only change their border through
 * FIELD_STATE and the sr-only radio proxy uses FOCUS_PROXY, both in control.ts.
 *
 * Static check over class tokens: `classRegions` (className values, cn()/clsx()/cva()/
 * twMerge() calls) plus `constantClassRegions` (module-level SCREAMING_CASE string or
 * string-object constants such as CONTROL_HOVER, FIELD_STATE, FOCUS_PROXY and
 * CATEGORY_CHIP_CLASSES), all read through `classTokenList`. control.ts is checked like
 * every other file; only the exact FIELD_STATE and FOCUS_PROXY tokens are exempt there.
 * Blind spots: classes assembled by string interpolation are dropped by the token reader,
 * class strings in lower-case or function-local constants outside a class region are not
 * read, and focus styles written in CSS are pinned by globals-cascade.test.ts instead.
 */

const CONTROL = 'src/components/ui/control.ts'

const WHY =
  'the global *:focus-visible outline (globals.css, unlayered, 2px solid ring, offset 2px) is the one focus indicator (D-F1); fields may only change their border via FIELD_STATE; the sr-only radio proxy uses FOCUS_PROXY (src/components/ui/control.ts)'

/** Any variant that reacts to focus: focus, focus-visible, focus-within, has-/group-/peer-/in- forms, `/name` suffixes, arbitrary `:focus`. */
const FOCUS_VARIANT = /focus/
const INDICATOR_UTILITY = /^(?:ring|inset-ring|ring-offset|outline|shadow|inset-shadow)(?:-|$)/

interface Allowed {
  file: string
  token: string
  reason: string
}

const FOCUS_ALLOWLIST: Allowed[] = [
  ...[
    'focus:not-sr-only',
    'focus:fixed',
    'focus:top-4',
    'focus:left-4',
    'focus:z-60',
    'focus:px-4',
    'focus:py-2',
    'focus:bg-primary',
    'focus:text-primary-foreground',
    'focus:rounded-control',
  ].map((token) => ({
    file: 'src/app/layout.tsx',
    token,
    reason: 'skip link reveal layout; the global outline draws on top',
  })),
  {
    file: 'src/components/ui/select.tsx',
    token: 'focus:bg-accent',
    reason: 'menu item active fill, pinned by accent-fills.test.tsx',
  },
  {
    file: 'src/components/ui/select.tsx',
    token: 'focus:text-white',
    reason: 'menu item active fill, pinned by accent-fills.test.tsx',
  },
  {
    file: 'src/app/blog/_components/blog-post-article.tsx',
    token: 'focus-visible:opacity-100',
    reason: 'reveals the copy-code button',
  },
  {
    file: 'src/components/navigation/back-button.tsx',
    token: 'focus-visible:translate-x-[-2px]',
    reason: 'motion nudge mirrors hover',
  },
  {
    file: 'src/components/tools/tool-card.tsx',
    token: 'focus-within:border-primary/40',
    reason: 'card-level state of the stretched link; border tint, not an indicator',
  },
]

function tokensOf(source: string): string[] {
  const code = stripComments(source)
  return [...classRegions(code), ...constantClassRegions(code)].flatMap((r) =>
    classTokenList(r.literals)
  )
}

/**
 * F2: a token that hides or overrides the global outline, in any variant. `outline-none`,
 * `outline-hidden`, a zero width (`outline-0`, `outline-[0px]`), a transparent colour, an
 * arbitrary `[outline…:…]` property, and any `!important` outline utility (`outline-0!`,
 * `!outline-none`): the global ring is an unlayered normal declaration, so only a layered
 * `!important` utility can beat it, and that one removes the indicator wherever it lands.
 */
function outlineSuppressor(token: string, variants: string[], utility: string): boolean {
  const raw = variants.length ? token.slice(variants.join(':').length + 1) : token
  const important = raw.startsWith('!') || raw.endsWith('!')
  if (/^\[outline(?:-[a-z]+)?:/.test(utility)) return true
  if (!/^outline(?:-|$)/.test(utility)) return false
  if (important) return true
  return /^outline-(?:none|hidden|0|transparent|\[0(?:px|rem|em)?\]|\[none\]|\[transparent\])$/.test(
    utility
  )
}

/** The focus-variant tokens of a class string. */
const focusTokens = (classes: string) =>
  classes
    .split(/\s+/)
    .filter((t) => splitVariants(t).variants.some((v) => FOCUS_VARIANT.test(v)))
    .sort()

/** The only focus-variant tokens control.ts may hold: FIELD_STATE's border and FOCUS_PROXY's outline. */
const CONTROL_FOCUS_TOKENS = new Set([...focusTokens(FIELD_STATE), ...focusTokens(FOCUS_PROXY)])

/** Violations as `Fn path token`; in control.ts only the CONTROL_FOCUS_TOKENS are exempt from F1/F4/F5/F6. */
function violations(path: string, source: string): string[] {
  const out: string[] = []
  const isControl = path === CONTROL
  for (const token of new Set(tokensOf(source))) {
    const { variants, utility } = splitVariants(token)
    const focus = variants.some((v) => FOCUS_VARIANT.test(v))
    const invalid = variants.some((v) => v.startsWith('aria-invalid') || v === 'invalid')
    if (outlineSuppressor(token, variants, utility)) out.push(`F2 ${path} ${token}`)
    if (/^ring-offset(?:-|$)/.test(utility)) out.push(`F2 ${path} ${token}`)
    if (invalid && /^(?:ring|inset-ring|shadow|inset-shadow)(?:-|$)/.test(utility)) {
      out.push(`F3 ${path} ${token}`)
    }
    if (!focus || (isControl && CONTROL_FOCUS_TOKENS.has(token))) continue
    if (INDICATOR_UTILITY.test(utility)) {
      out.push(`F1 ${path} ${token}`)
      if (
        variants.some((v) => v.startsWith('has-focus-visible')) &&
        utility.startsWith('outline')
      ) {
        out.push(`F5 ${path} ${token}`)
      }
      continue
    }
    const allowed = FOCUS_ALLOWLIST.some((a) => a.file === path && a.token === token)
    if (allowed) continue
    out.push(/^border(?:-|$)/.test(utility) ? `F4 ${path} ${token}` : `F6 ${path} ${token}`)
  }
  return out.sort()
}

const sources = () => walk('src').map((f) => ({ path: rel(f), source: readFileSync(f, 'utf8') }))

/**
 * F7 (Phase 47 D-04): `[data-card-link]:focus-visible { outline: none }` removes the title
 * link's own outline, so the card-side outline must be statically guaranteed. Problems for one
 * source file: (a) the `data-card-link` attribute outside card-link.tsx; (b) STRETCHED_CARD
 * defined without FOCUS_PROXY; (c) more `<CardLink` elements than Cards carrying STRETCHED_CARD in a className;
 * (d) an aria-label / aria-labelledby on a `<CardLink` (its text is the name).
 */
const CARD_LINK_FILE = 'src/components/ui/card-link.tsx'

function cardLinkProblems(path: string, source: string): string[] {
  const out: string[] = []
  const code = stripComments(source)
  const isTest = /(^|\/)__tests__\//.test(path) || /\.test\.tsx?$/.test(path)
  if (!isTest && path !== CARD_LINK_FILE && code.includes('data-card-link')) {
    out.push(`F7a ${path} data-card-link outside card-link.tsx`)
  }
  const definition = /const STRETCHED_CARD\s*=\s*cn\(([^)]*)\)/.exec(code)
  if (/const STRETCHED_CARD\b/.test(code) && !definition?.[1]?.includes('FOCUS_PROXY')) {
    out.push(`F7b ${path} STRETCHED_CARD does not contain FOCUS_PROXY`)
  }
  const links = openingTags(code, 'CardLink')
  // Usages in a className / cn(...) argument, never the import or a const alias.
  const stretched = code.match(/className=\{[^}]*\bSTRETCHED_CARD\b/g)?.length ?? 0
  if (links.length > stretched) {
    out.push(`F7c ${path} ${links.length} CardLink but ${stretched} STRETCHED_CARD`)
  }
  for (const tag of links) {
    const attrs = jsxAttributes(tag)
    if (attrs.has('aria-label') || attrs.has('aria-labelledby')) {
      out.push(`F7d ${path} CardLink with an aria name`)
    }
  }
  return out
}

const asClass = (...tokens: string[]) => `export const x = <div className="${tokens.join(' ')}" />`

describe('single focus indicator (STATE-01, D-F1)', () => {
  it('F1-F6: no component adds a focus ring, outline override, focus border or stray focus utility', () => {
    const hits = sources().flatMap((s) => violations(s.path, s.source))
    expect(hits, WHY).toEqual([])
  })

  it('F5: FOCUS_PROXY is the four has-focus-visible outline tokens and the scorecard uses it', () => {
    expect(FOCUS_PROXY.split(' ').sort()).toEqual([
      'has-focus-visible:outline-2',
      'has-focus-visible:outline-offset-2',
      'has-focus-visible:outline-ring',
      'has-focus-visible:outline-solid',
    ])
    const scorecard = readFileSync(
      'src/app/tools/revops-maturity-scorecard/_components/revops-maturity-scorecard.tsx',
      'utf8'
    )
    expect(scorecard).toContain('FOCUS_PROXY')
  })

  it("control.ts's focus-variant tokens are exactly FIELD_STATE's and FOCUS_PROXY's", () => {
    const scanned = [...new Set(tokensOf(readFileSync(CONTROL, 'utf8')))]
    // The reader reaches the constants: CONTROL_HOVER's, FIELD_STATE's and FOCUS_PROXY's tokens.
    expect(scanned.length).toBeGreaterThan(0)
    for (const classes of [FIELD_STATE, FOCUS_PROXY, ...Object.values(CONTROL_HOVER)]) {
      for (const t of classes.split(' ')) expect(scanned, t).toContain(t)
    }
    const fromSource = scanned
      .filter((t) => splitVariants(t).variants.some((v) => FOCUS_VARIANT.test(v)))
      .sort()
    expect(fromSource.length).toBeGreaterThan(0)
    expect(fromSource).toEqual([...CONTROL_FOCUS_TOKENS].sort())
    expect([...CONTROL_FOCUS_TOKENS]).toContain('not-aria-invalid:focus-visible:border-ring')
    expect([...CONTROL_FOCUS_TOKENS]).toContain('has-focus-visible:outline-2')
    for (const t of focusTokens(FIELD_STATE)) {
      expect(splitVariants(t).utility).toBe('border-ring')
    }
  })

  it('reads class strings held in constants outside control.ts (CATEGORY_CHIP_CLASSES)', () => {
    const path = 'src/lib/blog-list.ts'
    const tokens = tokensOf(readFileSync(path, 'utf8'))
    expect(tokens).toContain('bg-primary/8')
    expect(tokens).toContain('rounded-full')
  })

  it('F6: every allowlist entry has a reason and is still present in its file', () => {
    for (const a of FOCUS_ALLOWLIST) {
      expect(a.reason.trim().length, `${a.file} ${a.token}`).toBeGreaterThan(0)
      const source = readFileSync(a.file, 'utf8')
      expect(tokensOf(source), `${a.file} no longer carries ${a.token}`).toContain(a.token)
    }
  })

  describe('seeded negatives (each is reported by the detector)', () => {
    const negatives: Array<[string, string, string, string]> = [
      ['focus-visible:ring-[3px]', 'src/components/x.tsx', 'focus-visible:ring-[3px]', 'F1'],
      ['focus:ring-primary/20', 'src/components/x.tsx', 'focus:ring-primary/20', 'F1'],
      ['has-focus-visible:ring-2', 'src/components/x.tsx', 'has-focus-visible:ring-2', 'F1'],
      ['focus-visible:ring-offset-2', 'src/components/x.tsx', 'focus-visible:ring-offset-2', 'F2'],
      ['outline-hidden', 'src/components/x.tsx', 'outline-hidden', 'F2'],
      ['md:outline-none', 'src/components/x.tsx', 'md:outline-none', 'F2'],
      ['outline-0! (v4 important)', 'src/components/x.tsx', 'outline-0!', 'F2'],
      ['!outline-0 (legacy important)', 'src/components/x.tsx', '!outline-0', 'F2'],
      ['!outline-none', 'src/components/x.tsx', '!outline-none', 'F2'],
      ['outline-none!', 'src/components/x.tsx', 'outline-none!', 'F2'],
      ['!outline-transparent', 'src/components/x.tsx', '!outline-transparent', 'F2'],
      ['outline-transparent', 'src/components/x.tsx', 'outline-transparent', 'F2'],
      ['[outline:none]', 'src/components/x.tsx', '[outline:none]', 'F2'],
      ['[outline:none]!', 'src/components/x.tsx', '[outline:none]!', 'F2'],
      ['[outline-width:0]', 'src/components/x.tsx', '[outline-width:0]', 'F2'],
      ['outline-[0px]', 'src/components/x.tsx', 'outline-[0px]', 'F2'],
      ['md:!outline-0 (variant, legacy important)', 'src/components/x.tsx', 'md:!outline-0', 'F2'],
      ['md:outline-2! (variant, important width)', 'src/components/x.tsx', 'md:outline-2!', 'F2'],
      [
        'focus-visible:outline-0! (focus variant, important)',
        'src/components/x.tsx',
        'focus-visible:outline-0!',
        'F2',
      ],
      [
        'aria-invalid:ring-destructive/20',
        'src/components/x.tsx',
        'aria-invalid:ring-destructive/20',
        'F3',
      ],
      ['focus:border-primary', 'src/components/x.tsx', 'focus:border-primary', 'F4'],
      ['focus-visible:shadow-md', 'src/components/x.tsx', 'focus-visible:shadow-md', 'F1'],
      ['group-focus-visible:ring-2', 'src/components/x.tsx', 'group-focus-visible:ring-2', 'F1'],
      ['focus-visible:inset-ring-2', 'src/components/x.tsx', 'focus-visible:inset-ring-2', 'F1'],
      ['peer-focus:shadow-sm', 'src/components/x.tsx', 'peer-focus:shadow-sm', 'F1'],
      [
        'has-focus-visible:outline-2 outside control.ts',
        'src/app/x.tsx',
        'has-focus-visible:outline-2',
        'F5',
      ],
      ['unlisted focus:underline', 'src/components/x.tsx', 'focus:underline', 'F6'],
      [
        'focus-within:border-primary/40 outside tool-card',
        'src/components/x.tsx',
        'focus-within:border-primary/40',
        'F4',
      ],
      [
        'allowlisted token in another file',
        'src/components/x.tsx',
        'focus-visible:opacity-100',
        'F6',
      ],
    ]
    for (const [name, path, token, rule] of negatives) {
      it(name, () => {
        expect(violations(path, asClass('p-2', token))).toContain(`${rule} ${path} ${token}`)
      })
    }
    it('a focus ring inside a CONTROL_HOVER role in control.ts', () => {
      const source =
        "export const CONTROL_HOVER = { muted: 'hover:bg-muted focus-visible:ring-2' } as const"
      expect(violations(CONTROL, source)).toContain(`F1 ${CONTROL} focus-visible:ring-2`)
    })
    it('a focus border in a control.ts constant other than FIELD_STATE', () => {
      const source = "export const PILL_STATE = 'focus-visible:border-primary'"
      expect(violations(CONTROL, source)).toContain(`F4 ${CONTROL} focus-visible:border-primary`)
    })
    it('a focus ring in a class constant outside control.ts', () => {
      const path = 'src/lib/x.ts'
      const source = "export const CHIP_CLASSES =\n  'px-2 focus:ring-2'"
      expect(violations(path, source)).toContain(`F1 ${path} focus:ring-2`)
    })
    it('a FOCUS_PROXY token copied into another file', () => {
      const path = 'src/lib/x.ts'
      const source = "const PROXY = { label: 'has-focus-visible:outline-2' }"
      expect(violations(path, source)).toContain(`F5 ${path} has-focus-visible:outline-2`)
    })
    it('has at least 13 seeded negatives', () => {
      expect(negatives.length).toBeGreaterThanOrEqual(13)
    })
  })

  describe('F7: stretched card links keep the card-side outline (Phase 47 D-04)', () => {
    it('holds on the real tree', () => {
      const hits = sources().flatMap((s) => cardLinkProblems(s.path, s.source))
      expect(hits).toEqual([])
    })

    it('pins the CardLink users to the four card files, one each, each passing F7c', () => {
      const users: Record<string, number> = {}
      for (const s of sources()) {
        if (s.path === CARD_LINK_FILE || /(^|\/)__tests__\//.test(s.path)) continue
        const n = openingTags(stripComments(s.source), 'CardLink').length
        if (n) users[s.path] = n
        if (n) expect(cardLinkProblems(s.path, s.source), s.path).toEqual([])
      }
      // Phase 47 (D-04): a fifth user must add its card here on purpose.
      expect(users).toEqual({
        'src/components/projects/project-card.tsx': 1,
        'src/app/blog/_components/blog-list.tsx': 1,
        'src/app/blog/category/[slug]/page.tsx': 1,
        'src/components/blog/related-posts.tsx': 1,
      })
    })

    it('reports a CardLink on a Card without STRETCHED_CARD (c)', () => {
      const source =
        'export const X = () => <Card lift><h2><CardLink href="/x">t</CardLink></h2></Card>'
      expect(cardLinkProblems('src/components/x.tsx', source).join()).toContain('F7c')
    })

    it('reports a second CardLink when STRETCHED_CARD is imported and used once (c)', () => {
      const source = [
        "import { CardLink, STRETCHED_CARD } from '@/components/ui/card-link'",
        'export const X = () => (<>',
        '<Card className={cn(STRETCHED_CARD, "h-full")}><h2><CardLink href="/a">a</CardLink></h2></Card>',
        '<Card lift><h2><CardLink href="/b">b</CardLink></h2></Card>',
        '</>)',
      ].join('\n')
      expect(cardLinkProblems('src/components/x.tsx', source).join()).toContain('F7c')
    })

    it('reports a raw data-card-link attribute elsewhere (a)', () => {
      const source = 'export const X = () => <a data-card-link href="/x">t</a>'
      expect(cardLinkProblems('src/components/x.tsx', source).join()).toContain('F7a')
    })

    it('reports a STRETCHED_CARD without FOCUS_PROXY (b)', () => {
      const source = "export const STRETCHED_CARD = cn('group relative')"
      expect(cardLinkProblems(CARD_LINK_FILE, source).join()).toContain('F7b')
    })

    it('reports an aria-label on a CardLink (d)', () => {
      const source =
        'const c = STRETCHED_CARD\nexport const X = () => <Card className={STRETCHED_CARD}><CardLink href="/x" aria-label="Read">t</CardLink></Card>'
      expect(cardLinkProblems('src/components/x.tsx', source).join()).toContain('F7d')
      const labelled = source.replace('aria-label="Read"', 'aria-labelledby="h"')
      expect(cardLinkProblems('src/components/x.tsx', labelled).join()).toContain('F7d')
    })

    it('leaves a paired CardLink and the real primitive alone', () => {
      const source =
        'export const X = () => <Card className={STRETCHED_CARD}><CardLink href="/x">t</CardLink></Card>'
      expect(cardLinkProblems('src/components/x.tsx', source)).toEqual([])
      expect(cardLinkProblems(CARD_LINK_FILE, readFileSync(CARD_LINK_FILE, 'utf8'))).toEqual([])
    })
  })

  describe('positive controls (the detector leaves these alone)', () => {
    it('FOCUS_PROXY and FIELD_STATE inside control.ts', () => {
      expect(violations(CONTROL, asClass(FOCUS_PROXY, FIELD_STATE))).toEqual([])
    })
    it('focus-within:border-primary/40 in tool-card.tsx', () => {
      const path = 'src/components/tools/tool-card.tsx'
      expect(violations(path, asClass('focus-within:border-primary/40'))).toEqual([])
    })
    it('decorative ring with no focus variant', () => {
      expect(violations('src/components/x.tsx', asClass('ring-2', 'ring-border/60'))).toEqual([])
    })
    it('focus-visible:opacity-100 in blog-post-article.tsx', () => {
      const path = 'src/app/blog/_components/blog-post-article.tsx'
      expect(violations(path, asClass('focus-visible:opacity-100'))).toEqual([])
    })
    it('a plain outline-ring token without a focus variant is not a focus override', () => {
      expect(violations('src/components/x.tsx', asClass('hover:shadow-md'))).toEqual([])
    })
    it('non-important outline width and colour tokens with no focus variant', () => {
      expect(violations('src/components/x.tsx', asClass('outline-2', 'outline-ring'))).toEqual([])
    })
  })
})
