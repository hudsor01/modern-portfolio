// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  CONTROL_HOVER,
  FIELD_STATE,
  LINK_HIT_AREA_PHONE,
  WORDMARK_HIT_AREA_PHONE,
} from '../../components/ui/control'
import {
  classRegions,
  classTokenList,
  constantClassRegions,
  jsxAttributes,
  literalsOf,
  openingTags,
  rel,
  splitVariants,
  stripComments,
  targetsOtherBox,
  walk,
} from './source-scan'

/**
 * Guard for STATE-01 (hover half), D-H1 and D-H3: every hover in src is one of the
 * strings in CONTROL_HOVER / FIELD_STATE (src/components/ui/control.ts), and hover
 * sits only on elements that react to a click.
 *
 *  H1 vocabulary  an own-box `hover:` utility must be one the control map defines
 *  H2 stale ban   the retired alphas, opacity and shadow hovers fail with a clear hit
 *  H3 role pins   how many times each file uses each role is pinned; a file outside
 *                 the table may not use the map at all
 *  H4 inert tags  span/div/p/li/headings/img/svg/Badge, and a Card that is not rendered
 *                 asChild, never carry a hover, written raw or through a role constant
 *                 (`cn(CONTROL_HOVER.pill)` is resolved to its string before reading)
 *  H5 one role    each string literal's own hover utilities are exactly one role's set
 *                 (a raw `'hover:text-primary'` is the navText role written out); a partial
 *                 role (`hover:text-white` alone) or a mix of two (`hover:bg-primary/10
 *                 hover:text-primary`) fails unless HOVER_SET_ALLOWLIST names it with a reason
 *  H6 no mixing   a className / cn() / clsx() / twMerge() region applies at most one role:
 *                 it never joins a raw hover literal to a role constant, and never joins two
 *                 role constants, except .nudge (motion) beside .navText. cva() regions hold
 *                 one role per variant and are read through H5 only
 *
 * Static check over class tokens (`classRegions` + `classTokenList`), so Tailwind's
 * `hover` variant (`&:hover` inside `@media (hover: hover)`) is read from the class
 * text. `group-*`/`peer-*`/`in-*` hovers react to another element and are out of
 * scope, as are hovers retargeted to a descendant (`hover:[&_a]:underline`, `[&_svg]:`).
 * Blind spot: classes assembled by string interpolation are dropped by the token reader.
 */

const CONTROL = 'src/components/ui/control.ts'

const WHY =
  'one hover per role (D-H1): use CONTROL_HOVER / FIELD_STATE from src/components/ui/control.ts; hover only on clickable elements (D-H3)'

/** The utility of a hover token, with variants stripped. */
const utilitiesOf = (classes: string) =>
  classes
    .split(/\s+/)
    .filter(Boolean)
    .filter((t) => isOwnHover(splitVariants(t).variants))
    .map((t) => splitVariants(t).utility)

/** True when the variant list hovers the element's own box. */
function isOwnHover(variants: string[]): boolean {
  if (!variants.some((v) => v === 'hover' || v === '[&:hover]')) return false
  return !variants.some((v) => /^(?:group|peer|in)-/.test(v) || targetsOtherBox(v))
}

const VOCABULARY = new Set([
  ...Object.values(CONTROL_HOVER).flatMap(utilitiesOf),
  ...utilitiesOf(FIELD_STATE),
])

const STALE: Array<[RegExp, string]> = [
  [/^bg-primary\/(?:90|95)$/, 'bg-primary/90|95 (use CONTROL_HOVER.primary)'],
  [
    /^bg-secondary\/(?:80|90|10)$/,
    'bg-secondary/80|90|10 (use CONTROL_HOVER.secondary or .secondaryTint)',
  ],
  [/^border-secondary(?:\/|$)/, 'border-secondary (the green tile hover is retired; use .tile)'],
  [
    /^border-primary\/(?:20|25|30|50)$/,
    'border-primary/20|25|30|50 (use .tile, .pill or .card at /40)',
  ],
  [/^text-primary\/\S+$/, 'text-primary/<n> (use .primaryText)'],
  [/^opacity-/, 'opacity-* (no hover dims)'],
]

const CHAIN_EXEMPT = 'not-aria-invalid'

/** Every role's own-hover utility set, FIELD_STATE as role `field`. */
const ROLE_SETS: Array<[string, Set<string>]> = [
  ...Object.entries(CONTROL_HOVER).map(([role, classes]): [string, Set<string>] => [
    role,
    new Set(utilitiesOf(classes)),
  ]),
  ['field', new Set(utilitiesOf(FIELD_STATE))],
]

/** The role whose utility set is exactly `set`, or undefined. */
const roleOf = (set: Set<string>) =>
  ROLE_SETS.find(([, r]) => r.size === set.size && [...r].every((u) => set.has(u)))?.[0]

/** Roles that may join another role in one region: the back link's motion nudge beside navText. */
const ADD_ON: Record<string, string> = { nudge: 'navText' }

/**
 * Literal hover sets that are not one role, each with its reason. Matched by file and the
 * sorted utility set; pinned by a staleness check. Empty: every hover literal in src is a
 * whole role today.
 */
const HOVER_SET_ALLOWLIST: Array<{ file: string; set: string[]; reason: string }> = []

/** Replace role references with their strings, so a class value is read as it renders. */
function expandRoles(text: string): string {
  return text
    .replace(/\bCONTROL_HOVER\.(\w+)/g, (_, role: string) => {
      const classes = (CONTROL_HOVER as Record<string, string>)[role]
      return classes === undefined ? `'unknown-role:${role}'` : `'${classes}'`
    })
    .replace(/\bFIELD_STATE\b/g, `'${FIELD_STATE}'`)
}

/** Own-hover utilities of one string literal. */
const literalHoverSet = (literal: string) =>
  new Set(
    classTokenList(literal)
      .filter((t) => isOwnHover(splitVariants(t).variants))
      .map((t) => splitVariants(t).utility)
  )

/** H5 and H6 problems of a file (control.ts excluded by the caller). */
function roleSetProblems(path: string, code: string, allowlist = HOVER_SET_ALLOWLIST): string[] {
  const out: string[] = []
  const constants = constantClassRegions(code).map((r) => ({ ...r, text: '', constant: true }))
  for (const region of [
    ...classRegions(code).map((r) => ({ ...r, constant: false })),
    ...constants,
  ]) {
    let rawHover = false
    for (const literal of literalsOf(region.literals)) {
      const set = literalHoverSet(literal)
      if (set.size === 0) continue
      rawHover = true
      if (roleOf(set)) continue
      const sorted = [...set].sort()
      const allowed = allowlist.some(
        (a) => a.file === path && [...a.set].sort().join(' ') === sorted.join(' ')
      )
      if (!allowed) out.push(`H5 ${path} hover set {${sorted.join(' ')}} is not one role`)
    }
    if (region.constant || /^cva\s*\(/.test(code.slice(region.index))) continue
    const roles = new Set<string>()
    for (const m of region.text.matchAll(/\bCONTROL_HOVER\.(\w+)/g)) roles.add(m[1]!)
    if (/\bFIELD_STATE\b/.test(region.text)) roles.add('field')
    const main = [...roles].filter((r) => !(r in ADD_ON))
    for (const r of roles) {
      if (r in ADD_ON && !roles.has(ADD_ON[r]!)) out.push(`H6 ${path} .${r} without .${ADD_ON[r]}`)
    }
    if (main.length > 1) out.push(`H6 ${path} region joins roles ${main.sort().join(' + ')}`)
    if (rawHover && roles.size > 0)
      out.push(`H6 ${path} region joins a raw hover to a role constant`)
  }
  return [...new Set(out)]
}

/** Class tokens of a file. control.ts holds its tokens in plain string constants. */
function tokensOf(path: string, source: string): string[] {
  const code = stripComments(source)
  if (path === CONTROL) {
    return [...code.matchAll(/'([^'\n]*)'/g)].flatMap((m) => m[1]!.split(/\s+/)).filter(Boolean)
  }
  return [...classRegions(code), ...constantClassRegions(code)].flatMap((r) =>
    classTokenList(r.literals)
  )
}

const INERT_TAGS = [
  'span',
  'div',
  'p',
  'li',
  'ul',
  'section',
  'article',
  'header',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'img',
  'svg',
  'Badge',
  'Card',
]

/** Violations as `Hn path token`, sorted and de-duplicated. */
function violations(path: string, source: string): string[] {
  const out = new Set<string>()
  const isControl = path === CONTROL
  for (const token of new Set(tokensOf(path, source))) {
    const { variants, utility } = splitVariants(token)
    if (!isOwnHover(variants)) continue
    if (!VOCABULARY.has(utility)) out.add(`H1 ${path} ${token}`)
    for (const [re, label] of STALE) {
      if (re.test(utility)) out.add(`H2 ${path} ${token} stale: ${label}`)
    }
    if (utility === 'border-primary' && !(isControl && variants.includes(CHAIN_EXEMPT))) {
      out.add(`H2 ${path} ${token} stale: bare border-primary (use FIELD_STATE)`)
    }
    if (/^shadow(?:-|$)/.test(utility) && !isControl) {
      out.add(`H2 ${path} ${token} stale: shadow hover outside control.ts (use CONTROL_HOVER.card)`)
    }
  }
  if (isControl) return [...out].sort()
  const code = stripComments(source)
  for (const p of roleSetProblems(path, code)) out.add(p)
  for (const tag of [...INERT_TAGS, 'tr']) {
    for (const open of openingTags(code, tag)) {
      const attrs = jsxAttributes(open)
      const value = attrs.get('className')
      if (!value) continue
      if ((tag === 'Badge' || tag === 'Card') && attrs.has('asChild')) continue
      const tokens = classRegions(`className=${expandRoles(value)}`).flatMap((r) =>
        classTokenList(r.literals)
      )
      for (const t of tokens) {
        const { variants, utility } = splitVariants(t)
        if (!isOwnHover(variants)) continue
        if (tag === 'tr' && utility === 'bg-muted/50') continue
        out.add(`H4 ${path} <${tag}> ${t}`)
      }
    }
  }
  return [...out].sort()
}

interface Pin {
  file: string
  role: string
  count: number
}

const pin = (file: string, roles: Record<string, number>): Pin[] =>
  Object.entries(roles).map(([role, count]) => ({ file, role, count }))

const PINS: Pin[] = [
  ...pin('src/components/ui/button.tsx', {
    primary: 1,
    destructive: 1,
    outline: 2,
    secondary: 1,
    underline: 1,
  }),
  ...pin('src/components/layout/navbar.tsx', { primary: 2, muted: 3 }),
  ...pin('src/components/tools/tool-card.tsx', { primary: 1 }),
  ...pin('src/components/projects/case-study-footer.tsx', { primary: 1 }),
  ...pin('src/components/contact/contact-form.tsx', { primary: 1, field: 1 }),
  ...pin('src/app/resume/_components/pdf-viewer.tsx', { primary: 1, secondaryTint: 1 }),
  ...pin('src/components/layout/scroll-to-top.tsx', { primary: 1 }),
  ...pin('src/components/contact/contact-info.tsx', { tile: 2 }),
  ...pin('src/components/contact/featured-projects.tsx', { tile: 1 }),
  ...pin('src/app/blog/_components/blog-tag-filter.tsx', { pill: 1 }),
  ...pin('src/app/blog/_components/blog-list.tsx', { muted: 1, field: 1 }),
  ...pin('src/lib/blog-pagination.ts', { pill: 2 }),
  ...pin(
    'src/app/tools/pipeline-coverage-calculator/_components/pipeline-coverage-calculator.tsx',
    {
      pill: 1,
      field: 1,
    }
  ),
  ...pin('src/app/tools/revops-maturity-scorecard/_components/revops-maturity-scorecard.tsx', {
    pill: 1,
  }),
  ...pin('src/components/projects/project-page-layout.tsx', { muted: 1 }),
  ...pin('src/components/ui/card.tsx', { card: 1 }),
  ...pin('src/app/resume/_components/HeroHeader.tsx', { iconLink: 1, expanded: 1 }),
  ...pin('src/components/navigation/back-button.tsx', { navText: 1, nudge: 1 }),
  ...pin('src/app/blog/_components/blog-post-layout.tsx', { pill: 1, primaryText: 1, navText: 1 }),
  ...pin('src/components/blog/toc-list.tsx', { navText: 2 }),
  ...pin('src/app/blog/category/[slug]/page.tsx', { navText: 1 }),
  ...pin('src/app/projects/[slug]/_components/project-detail-client-boundary.tsx', {
    navText: 1,
  }),
  ...pin('src/app/blog/_components/blog-post-article.tsx', { overlay: 1 }),
  ...pin('src/components/ui/input.tsx', { field: 1 }),
  ...pin('src/components/ui/select.tsx', { field: 1 }),
]

/** Role uses per file: `CONTROL_HOVER.<role>` and `FIELD_STATE` (role `field`), imports excluded. */
function roleUses(source: string): Map<string, number> {
  const code = stripComments(source).replace(/^import[^;]*?from\s+['"][^'"]+['"]/gm, '')
  const counts = new Map<string, number>()
  const bump = (role: string) => counts.set(role, (counts.get(role) ?? 0) + 1)
  for (const m of code.matchAll(/\bCONTROL_HOVER\.(\w+)/g)) bump(m[1]!)
  for (const _ of code.matchAll(/\bFIELD_STATE\b/g)) bump('field')
  return counts
}

/** Pin mismatches over `files` (path -> source), plus any file using the map without a pin. */
function pinProblems(pins: Pin[], files: Map<string, string>): string[] {
  const out: string[] = []
  const pinned = new Set(pins.map((p) => p.file))
  for (const p of pins) {
    const source = files.get(p.file)
    if (source === undefined) {
      out.push(`H3 ${p.file} missing`)
      continue
    }
    const actual = roleUses(source).get(p.role) ?? 0
    if (actual !== p.count) out.push(`H3 ${p.file} ${p.role} pinned ${p.count}, found ${actual}`)
  }
  for (const [path, source] of files) {
    if (path === CONTROL || pinned.has(path)) continue
    if (roleUses(source).size > 0) out.push(`H3 ${path} uses the control map but has no pin`)
  }
  for (const p of pins) {
    const source = files.get(p.file)
    if (source === undefined) continue
    const pinnedRoles = new Set(pins.filter((q) => q.file === p.file).map((q) => q.role))
    for (const role of roleUses(source).keys()) {
      if (!pinnedRoles.has(role)) out.push(`H3 ${p.file} uses unpinned role ${role}`)
    }
  }
  return [...new Set(out)].sort()
}

/**
 * Back links are one role: every "Back to ..." link at the top of a page (blog post,
 * blog category, project detail, and BackButton on the hard-coded case studies) rests in
 * text-muted-foreground (its own class, not an inherited body colour), hovers with
 * CONTROL_HOVER.navText (BackButton adds .nudge), writes no hover literal of its own and
 * is not a Button (whose variants each carry a fill hover). `label` locates the
 * link: the nearest `<Link` opening tag before its first occurrence. The end-of-article
 * "Back to all posts" link rests in primary and is the primaryText role, pinned above.
 */
const BACK_LINKS: Array<{ file: string; label: string }> = [
  { file: 'src/app/blog/_components/blog-post-layout.tsx', label: 'Back to Blog' },
  { file: 'src/app/blog/category/[slug]/page.tsx', label: '← All articles' },
  {
    file: 'src/app/projects/[slug]/_components/project-detail-client-boundary.tsx',
    label: 'Back to Projects',
  },
  // The label is a prop, so the link is located by its test id.
  { file: 'src/components/navigation/back-button.tsx', label: 'data-testid="back-button"' },
]

/** The class tokens an opening tag writes in its own `className` (constants not resolved). */
const ownClassTokens = (open: string) =>
  classRegions(`className=${jsxAttributes(open).get('className') ?? '""'}`).flatMap((r) =>
    classTokenList(r.literals)
  )

const BACK_ROLES = new Set(['navText', 'nudge'])

/** Problems with the back link labelled `label` in `source`. */
function backLinkProblems(file: string, source: string, label: string): string[] {
  const code = stripComments(source)
  const at = code.indexOf(label)
  if (at < 0) return [`${file}: "${label}" not found`]
  const start = code.lastIndexOf('<Link', at)
  if (start < 0) return [`${file}: no <Link before "${label}"`]
  const open = openingTags(code.slice(start), 'Link')[0] ?? ''
  const out: string[] = []
  const roles = [...open.matchAll(/\bCONTROL_HOVER\.(\w+)/g)].map((m) => m[1]!)
  if (!roles.includes('navText')) out.push(`${file}: "${label}" does not use CONTROL_HOVER.navText`)
  for (const role of roles) {
    if (!BACK_ROLES.has(role)) out.push(`${file}: "${label}" uses CONTROL_HOVER.${role}`)
  }
  const own = ownClassTokens(open)
  for (const t of own) {
    if (isOwnHover(splitVariants(t).variants)) out.push(`${file}: "${label}" writes hover ${t}`)
  }
  if (!own.includes('text-muted-foreground'))
    out.push(`${file}: "${label}" does not rest in text-muted-foreground`)
  const wrapper = code.lastIndexOf('<Button', start)
  if (wrapper >= 0) {
    const tag = openingTags(code.slice(wrapper), 'Button')[0] ?? ''
    const gap = code.slice(wrapper + tag.length, start)
    if (jsxAttributes(tag).has('asChild') && gap.trim() === '')
      out.push(`${file}: "${label}" renders through Button asChild`)
  }
  return out
}

/**
 * D-10 (HDR-03): every standalone text link carries LINK_HIT_AREA, the one shared 44px
 * invisible hit box (src/components/ui/control.ts). BackButton and Button-asChild links are
 * sized controls (controlVariants heights) and are excluded, with evidence, in the 37-04 plan.
 * The constant owns the link's display, padding and negative margin, so no LINK_HIT_AREA site
 * may write its own padding or margin (`p-*`, `pt-*`, `my-*`, `mb-*`, `mx-*`, ...), height
 * (`h-*`, `min-h-*`, `max-h-*`, `size-*`) or display (`block`, `inline`, `flex`, `hidden`, ...)
 * beside it, at any variant. tailwind-merge drops whichever comes first of a conflicting
 * pair (`cn('mb-8', LINK_HIT_AREA)` silently loses the `mb-8`; `cn(LINK_HIT_AREA, 'block')`
 * loses `inline-flex`), and a side utility it keeps (`mb-8` after `my-[…]`) overrides one
 * half of the negative margin, so everything below the link moves.
 */
const HIT_AREA_PINS: Array<{ file: string; count: number }> = [
  { file: 'src/components/layout/home-page-content.tsx', count: 1 },
  { file: 'src/components/error/not-found-shell.tsx', count: 1 },
  { file: 'src/components/about/personal-info.tsx', count: 1 },
  { file: 'src/app/privacy/page.tsx', count: 1 },
  { file: 'src/app/blog/_components/blog-post-layout.tsx', count: 2 },
  { file: 'src/app/blog/category/[slug]/page.tsx', count: 1 },
  { file: 'src/app/projects/[slug]/_components/project-detail-client-boundary.tsx', count: 1 },
  { file: 'src/app/tools/pipeline-coverage-calculator/page.tsx', count: 4 },
  { file: 'src/app/tools/revops-maturity-scorecard/page.tsx', count: 4 },
]

const HIT_AREA_LINKS: Array<{ file: string; label: string; tag: string }> = [
  { file: 'src/components/layout/home-page-content.tsx', label: 'View all projects', tag: 'Link' },
  {
    file: 'src/components/error/not-found-shell.tsx',
    label: 'data-track-location="not-found"',
    tag: 'Link',
  },
  { file: 'src/components/about/personal-info.tsx', label: 'data-track="Email Click"', tag: 'a' },
  { file: 'src/app/privacy/page.tsx', label: 'Back to contact', tag: 'Link' },
  { file: 'src/app/blog/_components/blog-post-layout.tsx', label: 'Back to Blog', tag: 'Link' },
  {
    file: 'src/app/blog/_components/blog-post-layout.tsx',
    label: 'Back to all posts',
    tag: 'Link',
  },
  { file: 'src/app/blog/category/[slug]/page.tsx', label: '← All articles', tag: 'Link' },
  {
    file: 'src/app/projects/[slug]/_components/project-detail-client-boundary.tsx',
    label: 'Back to Projects',
    tag: 'Link',
  },
]

const HIT_AREA_TOOL_PAGES = [
  'src/app/tools/pipeline-coverage-calculator/page.tsx',
  'src/app/tools/revops-maturity-scorecard/page.tsx',
]

const OWN_BOX_UTILITY =
  /^-?(?:[pm][xytblrse]?|min-h|max-h|h|size)-|^(?:block|inline|inline-block|inline-flex|flex|grid|inline-grid|contents|hidden|table|inline-table|flow-root|list-item)$/

/** Own spacing, height or display utilities in a LINK_HIT_AREA opening tag. */
const ownBoxProblems = (file: string, label: string, open: string) =>
  [...new Set(ownClassTokens(open))]
    .filter((t) => OWN_BOX_UTILITY.test(splitVariants(t).utility))
    .map((t) => `${file}: "${label}" writes its own box utility ${t} beside LINK_HIT_AREA`)

/** Uses of the constant(s) `names` (a regex alternation) in `source`, imports and comments excluded. */
const hitAreaUses = (source: string, names = 'LINK_HIT_AREA') =>
  [
    ...stripComments(source)
      .replace(/^import[^;]*?from\s+['"][^'"]+['"]/gm, '')
      .matchAll(new RegExp(`\\b(?:${names})\\b`, 'g')),
  ].length

/** Problems with the `tag` link located by `label` in `source`. */
function hitAreaProblems(file: string, source: string, label: string, tag: string): string[] {
  const code = stripComments(source)
  const at = code.indexOf(label)
  if (at < 0) return [`${file}: "${label}" not found`]
  const start = code.lastIndexOf(`<${tag}`, at)
  if (start < 0) return [`${file}: no <${tag} before "${label}"`]
  const open = openingTags(code.slice(start), tag)[0] ?? ''
  const out: string[] = []
  if (!/\bLINK_HIT_AREA\b/.test(open)) out.push(`${file}: "${label}" does not use LINK_HIT_AREA`)
  return [...out, ...ownBoxProblems(file, label, open)]
}

/**
 * Every LINK_HIT_AREA use in `source` must sit in the className of the nearest opening tag
 * before it, and that tag may write no own spacing, height or display utility.
 */
function hitAreaSiteProblems(file: string, source: string, names = 'LINK_HIT_AREA'): string[] {
  const named = new RegExp(`\\b(?:${names})\\b`)
  const code = stripComments(source).replace(/^import[^;]*?from\s+['"][^'"]+['"]/gm, (m) =>
    ' '.repeat(m.length)
  )
  const out: string[] = []
  for (const use of code.matchAll(new RegExp(named, 'g'))) {
    const before = code.slice(0, use.index)
    const tags = [...before.matchAll(/<([A-Za-z][\w.]*)(?=[\s/>])/g)]
    const last = tags.at(-1)
    const open = last
      ? (openingTags(code.slice(last.index), last[1]!.replace(/\./g, '\\.'))[0] ?? '')
      : ''
    const className = jsxAttributes(open).get('className') ?? ''
    const line = before.split('\n').length
    if (!last || last.index + open.length < use.index || !named.test(className)) {
      out.push(`${file}:${line}: ${use[0]} outside a JSX className`)
      continue
    }
    out.push(...ownBoxProblems(file, `<${last[1]}> at line ${line}`, open))
  }
  return out
}

/** Every `<Link` between `<ToolRelatedReading` and its close that skips LINK_HIT_AREA, plus the link count. */
function relatedReadingProblems(
  file: string,
  source: string
): { links: number; problems: string[] } {
  const code = stripComments(source)
  const from = code.indexOf('<ToolRelatedReading')
  const to = code.indexOf('</ToolRelatedReading>')
  if (from < 0 || to < 0) return { links: 0, problems: [`${file}: no <ToolRelatedReading> block`] }
  const links = openingTags(code.slice(from, to), 'Link')
  const problems = links
    .filter((l) => !/\bLINK_HIT_AREA\b/.test(l))
    .map((l) => `${file}: related-reading link without LINK_HIT_AREA: ${l.slice(0, 80)}`)
  return { links: links.length, problems }
}

const sources = () => walk('src').map((f) => ({ path: rel(f), source: readFileSync(f, 'utf8') }))
const scanned = () => sources().filter((s) => !/(?:__tests__\/|\.test\.tsx?$)/.test(s.path))

const asClass = (...tokens: string[]) => `export const x = <div className="${tokens.join(' ')}" />`
const asTag = (tag: string, ...tokens: string[]) =>
  `export const x = <${tag} className="${tokens.join(' ')}">t</${tag}>`

describe('hover roles (STATE-01, D-H1, D-H3)', () => {
  it('H1/H2/H4: every hover is in the control vocabulary, none is stale, none sits on a static tag', () => {
    const hits = scanned().flatMap((s) => violations(s.path, s.source))
    expect(hits, WHY).toEqual([])
  })

  it('H3: role pins match, and no unpinned file uses the control map', () => {
    const files = new Map(scanned().map((s) => [s.path, s.source]))
    expect(pinProblems(PINS, files), WHY).toEqual([])
  })

  it('H5: every allowlisted hover set has a reason and is still in its file', () => {
    for (const a of HOVER_SET_ALLOWLIST) {
      expect(a.reason.trim().length, `${a.file} {${a.set.join(' ')}}`).toBeGreaterThan(0)
      const code = stripComments(readFileSync(a.file, 'utf8'))
      expect(roleSetProblems(a.file, code, []), `stale: ${a.file} {${a.set.join(' ')}}`).toContain(
        `H5 ${a.file} hover set {${[...a.set].sort().join(' ')}} is not one role`
      )
    }
  })

  it('H4/H5 read role constants: the scan sees CONTROL_HOVER through cn() and constants', () => {
    const resolved = classRegions(
      `className=${expandRoles("{cn('px-2', CONTROL_HOVER.pill)}")}`
    ).flatMap((r) => classTokenList(r.literals))
    // className={cn(...)} is read as two overlapping regions, so compare the distinct tokens.
    expect([...new Set(resolved)]).toEqual([
      'px-2',
      'hover:border-primary/40',
      'hover:text-primary',
    ])
    expect(
      tokensOf('src/lib/x.ts', "export const CHIP = 'hover:bg-muted hover:text-foreground'")
    ).toEqual(['hover:bg-muted', 'hover:text-foreground'])
  })

  it('back links: one role (navText), no own hover literal, not a Button', () => {
    const problems = BACK_LINKS.flatMap(({ file, label }) =>
      backLinkProblems(file, readFileSync(file, 'utf8'), label)
    )
    expect(problems, WHY).toEqual([])
  })

  describe('back-link seeded negatives (each is reported)', () => {
    const at = 'src/components/x.tsx'
    const cases: Array<[string, string]> = [
      [
        'a raw breadcrumb-style hover',
        `<Link href="/p" className="text-muted-foreground hover:text-foreground">Back to Projects</Link>`,
      ],
      [
        'the breadcrumb role instead of navText',
        `<Link href="/p" className={cn('text-muted-foreground', CONTROL_HOVER.breadcrumb)}>Back to Projects</Link>`,
      ],
      [
        'navText plus a raw fill hover',
        `<Link href="/p" className={cn('hover:bg-accent', CONTROL_HOVER.navText)}>Back to Projects</Link>`,
      ],
      [
        'a ghost Button wrapping the link',
        `<Button variant="ghost" asChild>\n  <Link href="/p" className={CONTROL_HOVER.navText}>Back to Projects</Link>\n</Button>`,
      ],
    ]
    for (const [name, source] of cases) {
      it(name, () => {
        expect(backLinkProblems(at, source, 'Back to Projects').length).toBeGreaterThan(0)
      })
    }
    it('navText with no resting colour (inherits the body foreground)', () => {
      const source = `<Link href="/p" className={cn('text-sm font-medium', CONTROL_HOVER.navText)}>Back to Projects</Link>`
      expect(backLinkProblems(at, source, 'Back to Projects')).toEqual([
        `${at}: "Back to Projects" does not rest in text-muted-foreground`,
      ])
    })
    it('a responsive-only resting colour', () => {
      const source = `<Link href="/p" className={cn('md:text-muted-foreground', CONTROL_HOVER.navText)}>Back to Projects</Link>`
      expect(backLinkProblems(at, source, 'Back to Projects')).toEqual([
        `${at}: "Back to Projects" does not rest in text-muted-foreground`,
      ])
    })
    it('the shared role is clean', () => {
      const ok = `<Link href="/p" className={cn('text-muted-foreground', CONTROL_HOVER.navText)}>Back to Projects</Link>`
      expect(backLinkProblems(at, ok, 'Back to Projects')).toEqual([])
    })
  })

  it('hit areas: pins match, and no other file uses LINK_HIT_AREA', () => {
    const problems: string[] = []
    const pinned = new Set(HIT_AREA_PINS.map((p) => p.file))
    for (const p of HIT_AREA_PINS) {
      const found = hitAreaUses(readFileSync(p.file, 'utf8'))
      if (found !== p.count) problems.push(`${p.file} pinned ${p.count}, found ${found}`)
    }
    for (const s of scanned()) {
      if (s.path === CONTROL || pinned.has(s.path)) continue
      if (hitAreaUses(s.source) > 0) problems.push(`${s.path} uses LINK_HIT_AREA but has no pin`)
    }
    expect(problems.sort()).toEqual([])
  })

  it('hit areas: no LINK_HIT_AREA site writes its own spacing, height or display', () => {
    const problems = HIT_AREA_PINS.flatMap(({ file }) =>
      hitAreaSiteProblems(file, readFileSync(file, 'utf8'))
    )
    expect(problems).toEqual([])
  })

  it('hit areas: the audit links use LINK_HIT_AREA', () => {
    const problems = HIT_AREA_LINKS.flatMap(({ file, label, tag }) =>
      hitAreaProblems(file, readFileSync(file, 'utf8'), label, tag)
    )
    expect(problems).toEqual([])
  })

  it('hit areas: every related-reading link uses LINK_HIT_AREA', () => {
    for (const file of HIT_AREA_TOOL_PAGES) {
      const { links, problems } = relatedReadingProblems(file, readFileSync(file, 'utf8'))
      expect(problems).toEqual([])
      expect(links, `${file} related-reading links`).toBe(4)
    }
  })

  describe('hit-area seeded negatives (each is reported)', () => {
    const at = 'src/components/x.tsx'
    const link = (className: string) => `<Link href="/p" className=${className}>Back</Link>`
    const cases: Array<[string, string]> = [
      ['a link without the constant', link(`{cn('text-muted-foreground', CONTROL_HOVER.navText)}`)],
      ['min-h-[44px] instead of the constant', link(`"min-h-[44px] text-muted-foreground"`)],
      ['the constant plus an own py-2', link(`{cn('py-2', LINK_HIT_AREA)}`)],
      [
        'the constant plus a negative margin',
        link(`{cn(LINK_HIT_AREA, '-my-[calc((1lh-var(--hit-target))/2)]')}`),
      ],
    ]
    for (const [name, source] of cases) {
      it(name, () => {
        expect(hitAreaProblems(at, source, 'Back', 'Link').length).toBeGreaterThan(0)
      })
    }
    // tailwind-merge cases: each loses a constant class, or keeps one that breaks the
    // padding/margin cancellation or the inline-flex box.
    const own = (cls: string) => link(`{cn(LINK_HIT_AREA, '${cls}')}`)
    const ownBox: Array<[string, string]> = [
      ['mb-8 after the constant (overrides the bottom negative margin)', own('mb-8')],
      ['mb-8 before the constant (silently dropped)', link(`{cn('mb-8', LINK_HIT_AREA)}`)],
      ['block (drops inline-flex)', own('block')],
      ['pt-2', own('pt-2')],
      ['pb-1', own('pb-1')],
      ['mt-4', own('mt-4')],
      ['p-2', own('p-2')],
      ['m-0', own('m-0')],
      ['mx-auto', own('mx-auto')],
      ['h-11', own('h-11')],
      ['max-h-8', own('max-h-8')],
      ['size-11', own('size-11')],
      ['inline', own('inline')],
      ['inline-block', own('inline-block')],
      ['flex', own('flex')],
      ['grid', own('grid')],
      ['hidden', own('hidden')],
      ['md:block', own('md:block')],
    ]
    for (const [name, source] of ownBox) {
      it(`own box utility: ${name}`, () => {
        expect(hitAreaProblems(at, source, 'Back', 'Link')).toEqual([
          expect.stringMatching(/writes its own box utility/),
        ])
        expect(hitAreaSiteProblems(at, source)).toEqual([
          expect.stringMatching(/writes its own box utility/),
        ])
      })
    }
    it('the constant outside a className is reported', () => {
      expect(hitAreaSiteProblems(at, `const x = LINK_HIT_AREA`)).toEqual([
        `${at}:1: LINK_HIT_AREA outside a JSX className`,
      ])
    })
    it('a related-reading link without the constant', () => {
      const source = `<ToolRelatedReading heading="x"><li><Link href="/a" className="hover:underline">a</Link></li></ToolRelatedReading>`
      expect(relatedReadingProblems(at, source).problems.length).toBe(1)
    })
    it('the constant beside a colour and a role is clean', () => {
      const ok = link(`{cn('text-muted-foreground', LINK_HIT_AREA, CONTROL_HOVER.navText)}`)
      expect(hitAreaProblems(at, ok, 'Back', 'Link')).toEqual([])
    })
  })

  it('the vocabulary is exactly the utilities of CONTROL_HOVER and FIELD_STATE', () => {
    expect([...VOCABULARY].sort()).toEqual(
      [
        'bg-accent',
        'bg-black/70',
        'bg-destructive/90',
        'bg-muted',
        'bg-muted/50',
        'bg-primary-hover',
        'bg-primary/10',
        'bg-secondary-hover',
        'bg-secondary/20',
        'border-primary',
        'border-primary-hover',
        'border-primary/40',
        'shadow-md',
        'text-foreground',
        'text-primary',
        'text-primary-foreground',
        'text-primary-hover',
        'text-white',
        'translate-x-[-2px]',
        'underline',
      ].sort()
    )
  })

  describe('seeded negatives (each is reported by the detector)', () => {
    const negatives: Array<[string, string, string, string]> = [
      ['span with hover', 'src/components/x.tsx', asTag('span', 'hover:bg-muted'), 'H4'],
      ['Badge with hover', 'src/components/x.tsx', asTag('Badge', 'hover:border-primary/50'), 'H4'],
      ['div with a shadow hover', 'src/components/x.tsx', asTag('div', 'hover:shadow-md'), 'H4'],
      ['li with a role hover', 'src/components/x.tsx', asTag('li', 'hover:bg-primary-hover'), 'H4'],
      ['tr with a non-row hover', 'src/components/x.tsx', asTag('tr', 'hover:bg-muted'), 'H4'],
      ['bg-primary/95', 'src/components/x.tsx', asClass('hover:bg-primary/95'), 'H2'],
      ['bg-primary/90', 'src/components/x.tsx', asClass('hover:bg-primary/90'), 'H2'],
      [
        'variant-wrapped secondary/90',
        'src/components/x.tsx',
        asClass('[a&]:hover:bg-secondary/90'),
        'H2',
      ],
      ['bg-secondary/10', 'src/components/x.tsx', asClass('hover:bg-secondary/10'), 'H2'],
      ['border-secondary/30', 'src/components/x.tsx', asClass('hover:border-secondary/30'), 'H2'],
      ['border-primary/50', 'src/components/x.tsx', asClass('hover:border-primary/50'), 'H2'],
      ['border-primary/30', 'src/components/x.tsx', asClass('hover:border-primary/30'), 'H2'],
      [
        'bare border-primary outside control.ts',
        'src/components/x.tsx',
        asClass('hover:border-primary'),
        'H2',
      ],
      ['text-primary/70', 'src/components/x.tsx', asClass('hover:text-primary/70'), 'H2'],
      ['opacity-80', 'src/components/x.tsx', asClass('hover:opacity-80'), 'H2'],
      ['shadow-lg', 'src/components/x.tsx', asClass('hover:shadow-lg'), 'H2'],
      ['outside the vocabulary', 'src/components/x.tsx', asClass('hover:bg-pink-500'), 'H1'],
      [
        'responsive wrapper does not hide a stale alpha',
        'src/components/x.tsx',
        asClass('md:hover:bg-primary/95'),
        'H2',
      ],
      [
        'a role constant on a span',
        'src/components/x.tsx',
        `export const x = <span className={cn('px-2', CONTROL_HOVER.pill)}>t</span>`,
        'H4',
      ],
      [
        'a role constant alone on a div',
        'src/components/x.tsx',
        `export const x = <div className={CONTROL_HOVER.tile}>t</div>`,
        'H4',
      ],
      [
        'a role constant in a template literal on an li',
        'src/components/x.tsx',
        `export const x = <li className={\`px-2 \${CONTROL_HOVER.muted}\`}>t</li>`,
        'H4',
      ],
      [
        'FIELD_STATE on a p',
        'src/components/x.tsx',
        `export const x = <p className={cn(FIELD_STATE)}>t</p>`,
        'H4',
      ],
      [
        'a raw hover on a plain Card (the project-stats regression)',
        'src/components/x.tsx',
        asTag('Card', 'hover:border-primary/40'),
        'H4',
      ],
      [
        'a role constant on a plain Card',
        'src/components/x.tsx',
        `export const x = <Card padding="md" className={cn('relative', CONTROL_HOVER.card)}>t</Card>`,
        'H4',
      ],
      [
        'a partial role (outline without its fill)',
        'src/components/x.tsx',
        asTag('button', 'hover:text-white'),
        'H5',
      ],
      [
        'half tile, half navText',
        'src/components/x.tsx',
        asTag('a', 'hover:bg-primary/10', 'hover:text-primary'),
        'H5',
      ],
      [
        'a role split across two literals',
        'src/components/x.tsx',
        `export const x = <a className={cn('hover:bg-muted', 'hover:text-foreground')}>t</a>`,
        'H5',
      ],
      [
        'a partial role in a class constant',
        'src/lib/x.ts',
        "export const CHIP_CLASSES = 'px-2 hover:border-primary/40'",
        'H5',
      ],
      [
        'a raw hover joined to a role constant',
        'src/components/x.tsx',
        `export const x = <a className={cn('hover:underline', CONTROL_HOVER.navText)}>t</a>`,
        'H6',
      ],
      [
        'two role constants in one region',
        'src/components/x.tsx',
        `export const x = <a className={cn(CONTROL_HOVER.navText, CONTROL_HOVER.muted)}>t</a>`,
        'H6',
      ],
      [
        'the nudge without navText',
        'src/components/x.tsx',
        `export const x = <a className={cn(CONTROL_HOVER.muted, CONTROL_HOVER.nudge)}>t</a>`,
        'H6',
      ],
    ]
    for (const [name, path, source, rule] of negatives) {
      it(name, () => {
        expect(violations(path, source).some((v) => v.startsWith(`${rule} ${path} `))).toBe(true)
      })
    }
    it('has at least 10 seeded negatives', () => {
      expect(negatives.length).toBeGreaterThanOrEqual(10)
    })

    it('a role-pin row with a wrong count is reported', () => {
      const path = 'src/components/x.tsx'
      const files = new Map([[path, 'const a = CONTROL_HOVER.pill\nconst b = CONTROL_HOVER.pill']])
      expect(pinProblems([{ file: path, role: 'pill', count: 1 }], files)).toEqual([
        `H3 ${path} pill pinned 1, found 2`,
      ])
    })
    it('a file that uses the map without a pin is reported', () => {
      const files = new Map([['src/components/y.tsx', 'const a = CONTROL_HOVER.tile']])
      expect(pinProblems([], files)).toEqual([
        'H3 src/components/y.tsx uses the control map but has no pin',
      ])
    })
    it('a role used but not pinned in a pinned file is reported', () => {
      const path = 'src/components/x.tsx'
      const files = new Map([[path, 'const a = CONTROL_HOVER.pill + CONTROL_HOVER.tile']])
      expect(pinProblems([{ file: path, role: 'pill', count: 1 }], files)).toEqual([
        `H3 ${path} uses unpinned role tile`,
      ])
    })
  })

  describe('positive controls (the detector leaves these alone)', () => {
    const clean = (path: string, source: string) => expect(violations(path, source)).toEqual([])
    it('Link with the nav text hover', () => {
      clean('src/components/x.tsx', asTag('Link', 'hover:text-primary'))
    })
    it('tr with the row hover', () => {
      clean('src/components/x.tsx', asTag('tr', 'hover:bg-muted/50'))
    })
    it('descendant link hover on a div', () => {
      clean('src/components/x.tsx', asTag('div', 'hover:[&_a]:underline'))
    })
    it('group-hover on an svg', () => {
      clean('src/components/x.tsx', asTag('svg', 'group-hover:translate-x-1'))
    })
    it('the FIELD_STATE hover inside control.ts', () => {
      clean(CONTROL, "export const F = 'enabled:not-aria-invalid:hover:border-primary'")
    })
    it('an a-scoped hover fill', () => {
      clean('src/components/ui/badge.tsx', "const v = cva('[a&]:hover:bg-primary-hover')")
    })
    it('a Badge rendered asChild may hover', () => {
      clean(
        'src/components/x.tsx',
        '<Badge asChild className="hover:bg-primary-hover"><a href="/" /></Badge>'
      )
    })
    it('a hover retargeted to a descendant', () => {
      clean('src/components/x.tsx', asTag('div', '[&_svg]:hover:opacity-80'))
    })
    it('role literals on a button', () => {
      clean('src/components/x.tsx', asTag('button', 'hover:bg-muted', 'hover:text-foreground'))
    })
    it('a role constant on a Card rendered asChild', () => {
      clean(
        'src/components/x.tsx',
        `export const x = <Card asChild className={cn('relative', CONTROL_HOVER.card)}><a href="/" /></Card>`
      )
    })
    it('a role constant on a link, and navText plus the nudge', () => {
      clean(
        'src/components/x.tsx',
        `export const x = <Link className={cn('px-2', CONTROL_HOVER.navText, CONTROL_HOVER.nudge)}>t</Link>`
      )
    })
    it('one role per cva variant', () => {
      clean(
        'src/components/ui/x.tsx',
        "const v = cva('', { variants: { a: { x: 'hover:bg-primary-hover', y: 'hover:bg-accent hover:text-white' } } })"
      )
    })
    it('an allowlisted literal set passes, with its reason', () => {
      const path = 'src/components/x.tsx'
      const code = asTag('a', 'hover:bg-primary/10', 'hover:text-primary')
      const allow = [{ file: path, set: ['text-primary', 'bg-primary/10'], reason: 'probe' }]
      expect(roleSetProblems(path, code, allow)).toEqual([])
      expect(roleSetProblems(path, code, [])).toHaveLength(1)
    })
  })
})

/**
 * A11Y-10 (D-01..D-04): below md every footer link carries the phone-only hit area
 * (`LINK_HIT_AREA_PHONE`, or `WORDMARK_HIT_AREA_PHONE` for the wordmark), and from md up the
 * footer's class strings stay exactly what they were: only `max-md:` tokens and the two
 * constants may be added.
 */
describe('footer phone hit areas (A11Y-10, D-01..D-04)', () => {
  const FOOTER = 'src/components/layout/footer.tsx'
  const PHONE = 'LINK_HIT_AREA_PHONE|WORDMARK_HIT_AREA_PHONE'

  // Every class token the footer wrote before A11Y-10, in source order, constants and
  // `max-md:` tokens excluded.
  const DESKTOP_FOOTER_CLASSES = [
    'bg-card border-t border-border print:hidden',
    'w-full mx-auto px-4 sm:px-6 lg:px-8 max-w-7xl py-12',
    'grid grid-cols-2 gap-8 md:grid-cols-4',
    'col-span-2 md:col-span-1 md:row-span-2',
    'font-display text-lg text-foreground',
    'mt-2',
    'row-span-2 grid grid-rows-subgrid items-start gap-y-3',
    'col-span-2 md:col-span-1',
    'font-sans text-xs font-semibold uppercase tracking-wider text-muted-foreground',
    'space-y-2',
    'text-sm text-muted-foreground hover:text-primary',
    'mt-10 pt-6 border-t border-border flex flex-col md:flex-row justify-between items-center gap-3 text-sm text-muted-foreground',
    'flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1',
    'hover:text-primary',
    'hover:text-primary',
  ]
    .join(' ')
    .split(' ')

  /** Class tokens of `source` that are not `max-md:` additions, in source order. */
  const desktopTokens = (source: string) => {
    let end = 0
    return classRegions(stripComments(source))
      .filter((r) => {
        // A cn( region nested in its className region would count its literals twice.
        const outer = r.index < end
        end = Math.max(end, r.index + r.text.length)
        return !outer
      })
      .flatMap((r) => classTokenList(r.literals))
      .filter((t) => !splitVariants(t).variants.includes('max-md'))
  }

  const footer = () => readFileSync(FOOTER, 'utf8')

  /** Opening tags of every `<Link` and `<a` in `source` that lack a phone constant. */
  const bareLinks = (source: string) => {
    const code = stripComments(source)
    return [...openingTags(code, 'Link'), ...openingTags(code, 'a')].filter(
      (t) => !new RegExp(`\\b(?:${PHONE})\\b`).test(t)
    )
  }

  it('the constants are the max-md: forms, not LINK_HIT_AREA itself', () => {
    expect(LINK_HIT_AREA_PHONE).toContain('max-md:inline-flex')
    expect(WORDMARK_HIT_AREA_PHONE).toContain('max-md:flex max-md:w-fit')
  })

  it('footer.tsx uses the section/Privacy/Built-by constant 3 times and the wordmark one once', () => {
    expect(hitAreaUses(footer(), 'LINK_HIT_AREA_PHONE')).toBe(3)
    expect(hitAreaUses(footer(), 'WORDMARK_HIT_AREA_PHONE')).toBe(1)
  })

  it('no other scanned file uses either constant', () => {
    const problems = scanned()
      .filter((s) => s.path !== CONTROL && s.path !== FOOTER)
      .filter((s) => hitAreaUses(s.source, PHONE) > 0)
      .map((s) => `${s.path} uses a phone hit-area constant but is not the footer`)
    expect(problems).toEqual([])
  })

  it('every constant sits in a className with no own spacing, height or display', () => {
    expect(hitAreaSiteProblems(FOOTER, footer(), PHONE)).toEqual([])
  })

  it('every footer link carries a phone constant (3 Link in the map/Privacy/wordmark, 1 a)', () => {
    const code = stripComments(footer())
    expect(openingTags(code, 'Link')).toHaveLength(3)
    expect(openingTags(code, 'a')).toHaveLength(1)
    expect(bareLinks(footer())).toEqual([])
  })

  it('from md up the footer classes are unchanged', () => {
    expect(desktopTokens(footer())).toEqual(DESKTOP_FOOTER_CLASSES)
  })

  describe('seeded negatives (each is reported)', () => {
    const at = FOOTER
    const link = (className: string) => `<Link href="/p" className=${className}>Back</Link>`
    it('a footer link without a constant', () => {
      expect(bareLinks(link(`"hover:text-primary"`))).toHaveLength(1)
    })
    it('a constant plus max-md:py-2', () => {
      const src = link(`{cn('hover:text-primary', LINK_HIT_AREA_PHONE, 'max-md:py-2')}`)
      expect(hitAreaSiteProblems(at, src, PHONE)).toEqual([
        expect.stringMatching(/writes its own box utility max-md:py-2/),
      ])
    })
    it('a constant plus block', () => {
      const src = link(`{cn('hover:text-primary', LINK_HIT_AREA_PHONE, 'block')}`)
      expect(hitAreaSiteProblems(at, src, PHONE)).toEqual([
        expect.stringMatching(/writes its own box utility block/),
      ])
    })
    it('a desktop token change', () => {
      const changed = footer().replace('"space-y-2', '"space-y-3')
      expect(changed).not.toBe(footer())
      expect(desktopTokens(changed)).not.toEqual(DESKTOP_FOOTER_CLASSES)
    })
    it('an added unprefixed token', () => {
      const changed = footer().replace('className="space-y-2', 'className="py-2 space-y-2')
      expect(changed).not.toBe(footer())
      expect(desktopTokens(changed)).not.toEqual(DESKTOP_FOOTER_CLASSES)
    })
    it('the constant used in another file', () => {
      const other = `export const x = <a className={cn('x', LINK_HIT_AREA_PHONE)}>t</a>`
      expect(hitAreaUses(other, PHONE)).toBe(1)
    })
    it('the constant beside a colour and a hover is clean', () => {
      const ok = link(
        `{cn('text-sm text-muted-foreground hover:text-primary', LINK_HIT_AREA_PHONE)}`
      )
      expect(hitAreaSiteProblems(at, ok, PHONE)).toEqual([])
      expect(bareLinks(ok)).toEqual([])
    })
  })
})
