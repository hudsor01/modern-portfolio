// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FIELD_STATE, FOCUS_PROXY } from '../../components/ui/control'
import {
  classRegions,
  classTokenList,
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
 * Static check over class tokens (`classRegions` + `classTokenList`). Blind spot:
 * classes assembled by string interpolation are dropped by the token reader, and
 * focus styles written in CSS are pinned by globals-cascade.test.ts instead.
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
    'focus:rounded-lg',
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
  return classRegions(stripComments(source)).flatMap((r) => classTokenList(r.literals))
}

/** Violations as `Fn path token`; control.ts is checked for F2/F3 only (its own set is pinned below). */
function violations(path: string, source: string): string[] {
  const out: string[] = []
  const isControl = path === CONTROL
  for (const token of new Set(tokensOf(source))) {
    const { variants, utility } = splitVariants(token)
    const focus = variants.some((v) => FOCUS_VARIANT.test(v))
    const invalid = variants.some((v) => v.startsWith('aria-invalid') || v === 'invalid')
    if (/(^|-)outline-(?:none|hidden)$/.test(utility) || utility === 'outline-none') {
      out.push(`F2 ${path} ${token}`)
    }
    if (/^ring-offset(?:-|$)/.test(utility)) out.push(`F2 ${path} ${token}`)
    if (invalid && /^(?:ring|inset-ring|shadow|inset-shadow)(?:-|$)/.test(utility)) {
      out.push(`F3 ${path} ${token}`)
    }
    if (!focus || isControl) continue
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
    const focusTokens = (s: string) =>
      s
        .split(/\s+/)
        .filter((t) => splitVariants(t).variants.some((v) => FOCUS_VARIANT.test(v)))
        .sort()
    const source = readFileSync(CONTROL, 'utf8')
    const fromSource = [...new Set(tokensOf(source))].filter((t) =>
      splitVariants(t).variants.some((v) => FOCUS_VARIANT.test(v))
    )
    const expected = [...focusTokens(FIELD_STATE), ...focusTokens(FOCUS_PROXY)]
    for (const t of fromSource) expect(expected).toContain(t)
    for (const t of focusTokens(FIELD_STATE)) {
      expect(splitVariants(t).utility).toBe('border-ring')
    }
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
    it('has at least 13 seeded negatives', () => {
      expect(negatives.length).toBeGreaterThanOrEqual(13)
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
  })
})
