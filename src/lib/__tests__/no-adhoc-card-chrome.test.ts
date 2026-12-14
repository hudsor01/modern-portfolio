// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from '../../app/__tests__/css-rules'
import {
  alphaPercent,
  asChildSites,
  classRegions,
  classTokenList,
  firstChildTag,
  jsxAttributes,
  openingTags,
  rel,
  screenTokens,
  splitVariants,
  stripComments,
  walk,
} from './source-scan'

/**
 * Guard for SCALE-03 / audit C-09: one Card provides all card chrome (D-05).
 *
 * Documented not-cards (D-05): navbar pill container, timeframe segmented
 * control, header/footer/mobile-menu surfaces without a radius, the résumé
 * viewer overlay, tinted callouts on `bg-muted` / `bg-secondary/10` /
 * `bg-primary/5`, badges and skeletons.
 *
 * Static check only. Blind spot: chrome assembled outside a `className` /
 * `cn()` / `cva()` expression, or a transparent bordered box without
 * `bg-card`, is not seen. The phase-24 computed-style screenshot diff is the
 * runtime backstop.
 *
 * C6 finds card elements by tag name only: the Card primitives (`CARD_TAGS`) and the
 * top-level components in src that render one, derived to a fixed point
 * (`cardComponentNames`: `ProjectCard`, `ToolCard`, the grids and pages that render
 * them). A card reached any other way (a component declared inside another, a render
 * prop, `{children}`, an element in a variable, a dynamic tag) is not recognised.
 */

const CARD_FILE = 'src/components/ui/card.tsx'

interface AllowEntry {
  file: string
  reason: string
  match: string
}

const ALLOWLIST: AllowEntry[] = [
  {
    file: 'src/components/layout/navbar.tsx',
    reason: 'D-05 not-card: desktop nav pill container',
    match: 'bg-card rounded-xl px-2 py-2',
  },
  {
    file: 'src/components/projects/project-page-layout.tsx',
    reason: 'D-05 not-card: timeframe segmented control',
    match: 'bg-card border border-border rounded-xl p-1',
  },
]

const CARD_TAGS = ['Card', 'SectionCard', 'ChartContainer', 'MetricCard']

const BG_CARD = /(?<![\w:/-])bg-card(?![\w/-])/
const RADIUS = /(?<![\w:/-])rounded(?:-(?!none(?![\w-])|full(?![\w-]))[\w[\]./%-]+)?(?![\w/-])/
const SHADOW = /(?<![\w:/-])shadow(?:-[\w[\]./%-]+)?(?![\w/-])/
const GLASS = /(?<![\w:/-])glass(?![\w/-])/
const PORTFOLIO_CARD = /portfolio-card/
const BAD_VARIANT = /["'`](?:glass|gradient|outline|elevated)["'`]/

function classText(src: string): string[] {
  return classRegions(src).map((r) => r.literals)
}

/** C1: ad-hoc chrome (bg-card + radius in one class region). */
function adhocChrome(path: string, source: string): string[] {
  if (path === CARD_FILE) return []
  const src = stripComments(source)
  const out: string[] = []
  for (const lit of classText(src)) {
    if (!BG_CARD.test(lit) || !RADIUS.test(lit)) continue
    const allowed = ALLOWLIST.some((a) => a.file === path && lit.includes(a.match))
    if (!allowed) out.push(`${path}: ${lit.trim()}`)
  }
  return out
}

/**
 * Chrome tokens Card already sets, which an `asChild` child must not restate. Slot
 * joins the child's className after Card's with no tailwind-merge
 * (`[slotProps.className, childProps.className].join(' ')`), so both survive and CSS
 * order picks one: any background, radius, shadow, border width/colour or padding.
 * Only a `print:` reset is exempt.
 */
const CHILD_CHROME = /^(?:bg-|rounded(?:$|-)|shadow(?:$|-)|border(?:$|-)|p[xytrbl]?-)/

/** Every class token of an opening tag (or any source) in its class regions. */
function classTokens(text: string): string[] {
  return classText(text).flatMap(classTokenList)
}

/**
 * Screen tokens of an opening tag's className, through the same bracket-aware splitter
 * as scales.test.ts (see `screenTokens` in source-scan.ts).
 */
function screenClassTokens(open: string): string[] {
  return screenTokens(classTokens(open))
}

/** C2: chrome restated on the card components, or on the child of `<Card asChild>`. */
function restatedChrome(path: string, source: string): string[] {
  const src = stripComments(source)
  const out: string[] = []
  for (const tag of CARD_TAGS) {
    for (const open of openingTags(src, tag)) {
      for (const lit of classText(open)) {
        if (BG_CARD.test(lit) || RADIUS.test(lit) || SHADOW.test(lit)) {
          out.push(`${path}: <${tag}> ${lit.trim()}`)
        }
      }
    }
  }
  for (const { child } of asChildSites(src)) {
    if (!child) continue
    for (const t of screenClassTokens(child)) {
      if (CHILD_CHROME.test(t)) out.push(`${path}: <Card asChild> child restates ${t}`)
    }
  }
  return out
}

/** C3: portfolio-card, bare glass, banned variants, inline radius on a card. */
function legacyCardSurface(path: string, source: string): string[] {
  const src = stripComments(source)
  const out: string[] = []
  if (PORTFOLIO_CARD.test(src)) out.push(`${path}: portfolio-card`)
  for (const lit of classText(src)) {
    if (GLASS.test(lit)) out.push(`${path}: glass token in "${lit.trim()}"`)
  }
  for (const tag of CARD_TAGS) {
    for (const open of openingTags(src, tag)) {
      const attrs = jsxAttributes(open)
      const variant = attrs.get('variant')
      if (variant && BAD_VARIANT.test(variant)) out.push(`${path}: <${tag}> variant ${variant}`)
      const style = attrs.get('style')
      if (style && /borderRadius/.test(style)) out.push(`${path}: <${tag}> inline borderRadius`)
    }
  }
  for (const open of openingTags(src, '[A-Za-z][\\w.]*')) {
    const style = jsxAttributes(open).get('style')
    if (!style || !/borderRadius/.test(style)) continue
    if (classText(open).some((lit) => BG_CARD.test(lit))) {
      out.push(`${path}: bg-card element with inline borderRadius`)
    }
  }
  return out
}

/** A component name: PascalCase with a lowercase letter (`ToolCard`, `KPIAlerts`, not `PAGE_LINK`). */
const COMPONENT_NAME = /^[A-Z](?=[\w$]*[a-z])[A-Za-z0-9$]*$/
/**
 * A top-level statement start (column 0, as Biome formats every file): group 1 or 2 is
 * the declared name of `function Name` / `const Name =` (arrow, `React.memo`, `forwardRef`).
 */
const TOP_LEVEL =
  /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s*\*?\s*([\w$]+)?|(?:const|let|var)\s+([\w$]+)|class\b|type\b|interface\b|enum\b)/gm

/**
 * Names of the components that render a card element: the card primitives (`CARD_TAGS`)
 * plus every top-level component in `files` whose declaration renders one of them, to a
 * fixed point (`ToolCard` renders `<Card>`, `ProjectCard` renders `<Card asChild>` inside
 * its link, a grid that renders `<ProjectCard>` renders a card too). A declaration runs
 * from its name to the next top-level statement. Recognised by tag name only: a card
 * reached another way (a component declared inside another, a render prop,
 * `{children}`, an element held in a variable, a dynamic `<Component>`) is not seen.
 */
function cardComponentNames(files: ReadonlyArray<{ source: string }>): Set<string> {
  const declarations: Array<{ name: string; body: string }> = []
  for (const { source } of files) {
    const src = stripComments(source)
    const found = [...src.matchAll(TOP_LEVEL)]
    found.forEach((m, i) => {
      const name = m[1] ?? m[2]
      if (!name || !COMPONENT_NAME.test(name)) return
      declarations.push({ name, body: src.slice(m.index, found[i + 1]?.index ?? src.length) })
    })
  }
  const names = new Set<string>(CARD_TAGS)
  for (let grew = true; grew; ) {
    grew = false
    const opening = tagPattern(names)
    for (const { name, body } of declarations) {
      if (!names.has(name) && opening.test(body)) {
        names.add(name)
        grew = true
      }
    }
  }
  return names
}

/** An opening tag of any of `names`. */
function tagPattern(names: Iterable<string>): RegExp {
  return new RegExp(`<(?:${[...names].map((n) => n.replace(/\$/g, '\\$')).join('|')})(?=[\\s/>])`)
}

let productionCardNames: Set<string> | undefined
/** `cardComponentNames` over every production source, computed once. */
function cardNames(): Set<string> {
  productionCardNames ??= cardComponentNames(sources())
  return productionCardNames
}

/**
 * Opening tags that render a card box: the card primitives, the components that render
 * one (`cardNames`), and every `<Card asChild>` child.
 */
function cardElementTags(src: string, names: ReadonlySet<string>): string[] {
  const children = asChildSites(src).flatMap(({ child }) => (child ? [child] : []))
  return [...[...names].flatMap((tag) => openingTags(src, tag.replace(/\$/g, '\\$'))), ...children]
}

/**
 * The source between the opening tag `open` (found at `at`) and its matching closing tag:
 * same-name elements are counted, nested self-closing ones are skipped. '' when `open`
 * is self-closing; the rest of the source when no closing tag is found.
 */
function elementBody(src: string, at: number, open: string): string {
  const name = /^<([A-Za-z][\w.]*)/.exec(open)?.[1]
  if (!name || open.endsWith('/>')) return ''
  const escaped = name.replace(/\./g, '\\.')
  const tag = new RegExp(`<(/?)${escaped}(?=[\\s/>])`, 'g')
  const start = at + open.length
  tag.lastIndex = start
  let depth = 1
  for (let m = tag.exec(src); m; m = tag.exec(src)) {
    if (m[1]) {
      if (--depth === 0) return src.slice(start, m.index)
      continue
    }
    const inner = openingTags(src.slice(m.index), escaped)[0] ?? ''
    if (!inner.endsWith('/>')) depth++
    tag.lastIndex = m.index + Math.max(inner.length, 1)
  }
  return src.slice(start)
}

/**
 * Opening tags of non-card elements whose children contain a card element (a card
 * primitive or a component that renders one, `cardNames`), at any depth.
 */
function cardWrappers(src: string, names: ReadonlySet<string>): string[] {
  const out: string[] = []
  const opening = tagPattern(names)
  let from = 0
  for (const open of openingTags(src, '[A-Za-z][\\w.]*')) {
    const at = src.indexOf(open, from)
    from = at + open.length
    if (names.has(/^<([A-Za-z][\w.]*)/.exec(open)?.[1] ?? '')) continue
    if (liftTokens(classTokens(open)).relayed.length === 0) continue
    if (opening.test(elementBody(src, at, open))) out.push(open)
  }
  return out
}

/**
 * C6: a per-site hover lift. `.hover-lift` (globals.css, reached through Card `lift`) is
 * the one lift: its distance, shadow, easing and reduced-motion handling are pinned
 * there. Any other hover-driven move of the box is a second lift. The rule is
 * structural, not a list of spellings: a token is a lift when
 * (a) its variant chain holds a hover condition in any form (`isOwnHover`): a `hover`
 *     variant at any position (`hover:`, `md:hover:`, `hover:md:`, `*:hover:`), or an
 *     arbitrary variant whose selector holds a positive `:hover` in any letter case
 *     (`[&:hover]:`, `[&:is(:hover)]:`, `[&:where(:hover)]:`,
 *     `[@media(hover:hover)]:[&:hover]:`, `has-[a:hover]:`). A `:hover` under an odd
 *     number of `:not(…)` is the inverse condition (`[&:not(:hover)]:` applies at rest)
 *     and is not a hover; and
 * (b) its utility moves the box upward (`movesBox`). The move itself is read, not the
 *     property name: the vertical component of a translate, or the block-start offset,
 *     must be negative.
 *     - Translate: `-translate-y-*` / `-translate-*` (a named value other than 0, or a
 *       negated bracket value), `translate-y-[v]` with v negative, `translate-[x_y]` with
 *       y negative (a one-value `translate-[v]` moves both axes, so v), and the
 *       arbitrary property `[translate:x_y]` (a one-value CSS `translate` moves x only).
 *     - Transform: `[transform:…]` and `transform-[…]` are parsed for their translate
 *       functions: `translateY(y)`, `translate(x, y)`, `translate3d(x, y, z)`,
 *       `matrix(…, ty)`, `matrix3d(…)`, each a lift when y is negative. `scale()`,
 *       `rotate()`, `skew()`, `perspective()` and `none` move nothing, nor do
 *       `transform-none`, `transform-gpu`, `transform-cpu`, `scale-*`, `rotate-*` (so the
 *       reduced-motion reset `motion-reduce:hover:transform-none` is clean).
 *     - Block-start offsets: `-mt-*`, `-my-*`, `-m-*`, `-top-*`, `-inset-y-*`,
 *       `-inset-*`, a negative bracket value (`top-[-2px]`, `mt-[-2px]`), and the
 *       arbitrary properties `[top:…]`, `[margin-top:…]`, `[margin-block-start:…]`,
 *       `[inset-block-start:…]` and the first (block-start) component of `[margin:…]`,
 *       `[inset:…]`, `[margin-block:…]`, `[inset-block:…]` (so `[margin:0_-1rem]` is
 *       horizontal only).
 *     A value's sign is computed (`lengthSign`), not guessed from a `-`: `calc()` is
 *     evaluated as a sum of per-unit terms, so `calc(-1*2px)` is negative and
 *     `calc(100%-2px)`, `calc(1rem-2px)` have no determinable sign. A move whose sign is
 *     not determinable is not reported (known limit: a calc() that is negative only at
 *     some sizes is missed). A CSS variable (`translate-y-(--x)`, `[translate:var(--x)]`,
 *     `[transform:var(--t)]`, a `var()` in any component, since one variable can expand
 *     to several) has no readable sign and counts as a lift (conservative). A horizontal
 *     or depth translate (`-translate-x-1`, `translate-x-[-2px]`, `translate-[-2px_0]`)
 *     and a positive or zero value (`translate-y-1`, `translate-y-1/2`, `-top-0`) do not
 *     move the box up.
 *
 * Group and peer hover (`group-hover:`, `group-hover/name:`, `group-[…:hover]:`,
 * `peer-hover:`, `in-hover:`) moves an element because something else is hovered. The
 * rule is unchanged from the first version of this guard: on an icon or badge inside a
 * card (the ArrowUpRight nudge in project-card.tsx) that is a nudge, not a lift, and is
 * allowed. It is now enforced rather than assumed: the same token on a card element
 * itself (any card element: the Card primitives and every component derived to render
 * one, as described in the file header; or the child of `<Card asChild>`, see
 * `cardElementTags`) lifts the card and is reported, and so is the
 * same token on any element that contains a card element (`cardWrappers`: a
 * `<div className="group-hover:-translate-y-1"><Card>…</Card></div>` wrapper at any depth
 * above the card), because moving the wrapper moves the card with it.
 */
/** Offset/margin utilities whose value moves the block-start edge (named form). */
const BLOCK_START_OFFSET = '(?:mt|my|m|top|inset-y|inset(?!-[xse]-))'
/** Arbitrary CSS properties -> index of the component that moves the block-start edge. */
const BLOCK_START_PROPERTY = new Map([
  ['top', 0],
  ['margin-top', 0],
  ['margin-block-start', 0],
  ['inset-block-start', 0],
  ['margin', 0],
  ['inset', 0],
  ['margin-block', 0],
  ['inset-block', 0],
  ['--tw-translate-y', 0],
  // CSS `translate: x y z`: the second component is vertical (one value moves x only).
  ['translate', 1],
])

/** A value's sign: -1, 0, 1, 'var' (a CSS variable: unreadable), or null (not determinable). */
type Sign = -1 | 0 | 1 | 'var' | null

/** Top-level parts of a CSS value split at `sep` (whitespace or a comma), parentheses respected. */
function cssParts(value: string, sep: ' ' | ','): string[] {
  const out: string[] = []
  let depth = 0
  let part = ''
  for (const ch of value) {
    if (ch === '(') depth++
    else if (ch === ')') depth--
    if (depth === 0 && (sep === ' ' ? /\s/.test(ch) : ch === sep)) {
      out.push(part)
      part = ''
    } else part += ch
  }
  out.push(part)
  return out.map((p) => p.trim()).filter(Boolean)
}

/** A length expression as per-unit coefficients (`calc(1rem - 2px)` -> rem 1, px -2), or null. */
function linearTerms(expr: string): Map<string, number> | null {
  const tokens = expr.match(/\d*\.?\d+[a-z%]*|calc\(|[-+*/()]|\S/gi) ?? []
  let i = 0
  const scale = (m: Map<string, number>, k: number) =>
    new Map([...m].map(([u, c]) => [u, c * k] as [string, number]))
  const scalar = (m: Map<string, number>) =>
    [...m.keys()].every((u) => u === '') ? (m.get('') ?? 0) : null
  const factor = (): Map<string, number> | null => {
    const t = tokens[i++]
    if (t === undefined) return null
    if (t === '-' || t === '+') {
      const f = factor()
      return f && (t === '-' ? scale(f, -1) : f)
    }
    if (t === '(' || t.toLowerCase() === 'calc(') {
      const e = sum()
      return tokens[i++] === ')' ? e : null
    }
    const n = /^(\d*\.?\d+)([a-z%]*)$/i.exec(t)
    return n ? new Map([[n[2]!.toLowerCase(), Number(n[1])]]) : null
  }
  const product = (): Map<string, number> | null => {
    let left = factor()
    while (left && (tokens[i] === '*' || tokens[i] === '/')) {
      const op = tokens[i++]
      const right = factor()
      if (!right) return null
      const k = scalar(right)
      if (op === '/') left = k ? scale(left, 1 / k) : null
      else if (k !== null) left = scale(left, k)
      else {
        const l = scalar(left)
        left = l === null ? null : scale(right, l)
      }
    }
    return left
  }
  const sum = (): Map<string, number> | null => {
    let left = product()
    while (left && (tokens[i] === '+' || tokens[i] === '-')) {
      const op = tokens[i++]
      const right = product()
      if (!right) return null
      const next = new Map(left)
      for (const [u, c] of right) next.set(u, (next.get(u) ?? 0) + (op === '-' ? -c : c))
      left = next
    }
    return left
  }
  const result = sum()
  return result && i === tokens.length ? result : null
}

/**
 * The sign of one CSS length (a Tailwind `_` reads as a space). A `calc()` is a sum of
 * per-unit terms: its sign is determinable only when every non-zero term has the same
 * sign (`calc(-1*2px)` -1, `calc(100%-2px)` null).
 */
function lengthSign(raw: string): Sign {
  const v = raw.replace(/_/g, ' ').trim()
  if (/var\(|^--/.test(v)) return 'var'
  const terms = linearTerms(v)
  if (!terms) return null
  const coefficients = [...terms.values()].filter((c) => c !== 0)
  if (coefficients.length === 0) return 0
  if (coefficients.every((c) => c < 0)) return -1
  return coefficients.every((c) => c > 0) ? 1 : null
}

const lifts = (sign: Sign) => sign === -1 || sign === 'var'
const negate = (sign: Sign): Sign => (sign === 1 ? -1 : sign === -1 ? 1 : sign)

/** The y argument index of each translating transform function. */
const TRANSFORM_Y = new Map([
  ['translatey', 0],
  ['translate', 1],
  ['translate3d', 1],
  ['matrix', 5],
  ['matrix3d', 13],
])

/** True when a CSS transform value moves the box up: a translate function with a negative y. */
function transformLifts(value: string): boolean {
  return cssParts(value.replace(/_/g, ' '), ' ').some((call) => {
    const fn = /^([\w-]+)\((.*)\)$/s.exec(call)
    if (!fn) return false
    const name = fn[1]!.toLowerCase()
    if (name === 'var') return true
    const at = TRANSFORM_Y.get(name)
    if (at === undefined) return false
    const args = cssParts(fn[2]!, ',')
    if (args.some((a) => /var\(/.test(a))) return true
    return args[at] !== undefined && lifts(lengthSign(args[at]!))
  })
}

/** True when a utility moves the box upward, or moves it by a CSS variable. */
function movesBox(utility: string): boolean {
  const property = /^\[([\w-]+):(.+)\]$/.exec(utility)
  if (property) {
    const name = property[1]!.toLowerCase()
    if (name === 'transform') return transformLifts(property[2]!)
    const at = BLOCK_START_PROPERTY.get(name)
    if (at === undefined) return false
    const parts = cssParts(property[2]!.replace(/_/g, ' '), ' ')
    if (parts.some((p) => /var\(/.test(p))) return true
    return parts[at] !== undefined && lifts(lengthSign(parts[at]!))
  }
  if (/^transform(?:-(?:none|gpu|cpu))?$/.test(utility)) return false
  const tf = /^transform-(?:\[(.+)\]|\((.+)\))$/.exec(utility)
  if (tf) return tf[1] === undefined || transformLifts(tf[1])
  const m = new RegExp(`^(-?)(translate-y|translate|${BLOCK_START_OFFSET})-(.+)$`).exec(utility)
  if (!m) return false
  const [, negative, kind, raw] = m as unknown as [string, string, string, string]
  if (kind === 'translate' && /^(?:x|z|3d|none)(?:-|$)/.test(raw)) return false
  let sign: Sign
  if (raw.startsWith('[') && raw.endsWith(']')) {
    const parts = cssParts(raw.slice(1, -1).replace(/_/g, ' '), ' ')
    if (parts.some((p) => /var\(/.test(p))) return true
    // `translate-[x_y]` moves y by the second value; one value moves both axes.
    const y = kind === 'translate' && parts.length > 1 ? parts[1] : parts[0]
    sign = y === undefined ? null : lengthSign(y)
  } else if (raw.startsWith('(')) {
    sign = 'var'
  } else {
    sign = raw === '0' ? 0 : raw === 'auto' ? null : 1
  }
  return lifts(negative ? negate(sign) : sign)
}

/** Hover relayed from an ancestor or sibling: `group-hover`, `peer-hover/x`, `in-hover`. */
function isRelayedHover(variant: string): boolean {
  return /^(?:group|peer|in)-/.test(variant) && variant.includes('hover')
}

/**
 * True when a selector holds a positive `:hover`: one under an even number of `:not(…)`
 * (`[&:not(:hover)]` is the element at rest; `[&:not(:not(:hover))]` is hovered).
 */
function positiveHover(selector: string): boolean {
  const nots: boolean[] = []
  let negations = 0
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i]
    if (ch === '(') {
      const isNot = /:not$/i.test(selector.slice(0, i))
      nots.push(isNot)
      if (isNot) negations++
    } else if (ch === ')') {
      if (nots.pop()) negations--
    } else if (ch === ':' && /^:hover(?![\w-])/i.test(selector.slice(i)) && negations % 2 === 0) {
      return true
    }
  }
  return false
}

/**
 * The element's own hover: `hover` at any position of the chain, or an arbitrary
 * (`[…]`) or `has-[…]` variant whose selector holds a positive `:hover`
 * (`positiveHover`; CSS pseudo-classes are case-insensitive, so `:HOVER` too).
 */
function isOwnHover(variant: string): boolean {
  if (variant === 'hover') return true
  if (isRelayedHover(variant)) return false
  return /^(?:\[|has-\[)/.test(variant) && positiveHover(variant)
}

/** Lift tokens of a token list: `own` = own-hover lifts, `relayed` = group/peer nudges. */
function liftTokens(tokens: string[]): { own: string[]; relayed: string[] } {
  const own: string[] = []
  const relayed: string[] = []
  for (const t of tokens) {
    const { variants, utility } = splitVariants(t)
    if (!movesBox(utility)) continue
    if (variants.some(isOwnHover)) own.push(t)
    else if (variants.some(isRelayedHover)) relayed.push(t)
  }
  return { own, relayed }
}

function perSiteLift(
  path: string,
  source: string,
  names: ReadonlySet<string> = cardNames()
): string[] {
  if (path === CARD_FILE) return []
  const src = stripComments(source)
  const own = liftTokens(classTokens(src)).own
  const onCard = cardElementTags(src, names).flatMap(
    (open) => liftTokens(classTokens(open)).relayed
  )
  const aroundCard = cardWrappers(src, names).flatMap(
    (open) => liftTokens(classTokens(open)).relayed
  )
  return [
    ...own,
    ...onCard.map((t) => `${t} on a card element`),
    ...aroundCard.map((t) => `${t} on an element wrapping a card`),
  ].map((t) => `${path}: ${t}`)
}

/**
 * C7: dark-theme ghost chrome. A translucent white fill, border, divider, outline,
 * gradient stop or outer ring below 40% alpha (`bg-white/5`, `border-white/10`,
 * `hover:bg-white/10`, `divide-white/5`, `bg-white/[0.2]`, `bg-white/[5%]`,
 * `bg-white/25`) only shows on a dark surface. This site is light-only: white composited
 * over `--color-background` (oklch 0.985) or `--color-card` (0.995) renders nothing, so
 * a tile or table built from it has no boundary and looks like card chrome in source
 * while drawing none (B-WR-05). Every alpha notation is read as a percentage: `/N`,
 * `/[0.N]` and `/[N%]`. The 40% line separates those dark-theme idioms (all 5-20% in the
 * stripped code) from the frosted overlays on imagery this site does draw (`bg-white/90`
 * badges); a CSS-variable alpha (`/(--a)`) has no readable value and is not matched.
 *
 * Legal: overlays and white that paints over the element's own content, so it shows
 * whatever the page surface is. `bg-black/50`, `text-white` on a dark fill and
 * `bg-white/90` badges. A `ring-white/*` below the line is ghost chrome with or without
 * `ring-inset`: on a light surface both spellings draw nothing (the blog featured-image
 * edge `ring-1 ring-inset ring-white/10` was deleted for that reason). A white shadow (`shadow-white/10`, `drop-shadow-white/10`, a dark-theme glow) and a
 * ring offset (`ring-offset-white/10`, painted on the page surface) are ghost chrome
 * under the same alpha rule, and so are Tailwind 4's inset and text colours:
 * `inset-shadow-white/10` (the dark-theme glass top highlight), `inset-ring-white/10`
 * and `text-shadow-white/10`. Both ring spellings, `ring-white/*` and `inset-ring-white/*`,
 * are banned; there is no carve-out.
 */
const GHOST_UTILITY =
  /^(bg|border(?:-[trblxyse])?|divide|outline|from|via|to|ring-offset|inset-ring|inset-shadow|text-shadow|ring|shadow|drop-shadow)-white\/(\d*\.?\d+|\[\d*\.?\d+%?\])$/
const GHOST_MAX_PCT = 40

function ghostTokens(path: string, source: string): string[] {
  return classText(stripComments(source)).flatMap((lit) => {
    const tokens = classTokenList(lit)
    return tokens
      .filter((t) => {
        const m = GHOST_UTILITY.exec(splitVariants(t).utility)
        if (!m) return false
        const pct = alphaPercent(m[2]!)
        return pct > 0 && pct < GHOST_MAX_PCT
      })
      .map((t) => `${path}: ${t}`)
  })
}

/**
 * C8 (Phase 47, D-12): a lifted Card is one of two shapes. (1) A stretched card: its class
 * carries STRETCHED_CARD and it holds exactly one `<CardLink>` and no other link, never
 * enclosed by a Link (the project, blog index, category and related-reading cards).
 * (2) A whole-card link: `<Card asChild lift>` whose child is a `<Link>` (case-study footer,
 * project CTA section). A Card wrapped in a Link is gone (the Card draws its own outline).
 */
interface LiftCard {
  path: string
  stretched: boolean
  enclosedByLink: boolean
  cardLinks: number
  otherLinks: number
  asChildLink: boolean
  /** asChild Card over an `<article>` that is not STRETCHED_CARD (the tool card, see below). */
  handRolled: boolean
}

/** Source between a Card's opening tag and its matching `</Card>` (nesting-aware). */
function cardBody(src: string, from: number): string {
  const tag = /<(\/?)Card(?=[\s/>])/g
  tag.lastIndex = from
  let depth = 1
  for (let m = tag.exec(src); m; m = tag.exec(src)) {
    if (m[1]) depth -= 1
    else if (!openingTags(src.slice(m.index), 'Card')[0]?.endsWith('/>')) depth += 1
    if (depth === 0) return src.slice(from, m.index)
  }
  return src.slice(from)
}

function liftCards(path: string, source: string): LiftCard[] {
  const src = stripComments(source)
  const out: LiftCard[] = []
  let from = 0
  for (const open of openingTags(src, 'Card')) {
    const at = src.indexOf(open, from)
    from = at + open.length
    const attrs = jsxAttributes(open)
    if (!attrs.has('lift')) continue
    const stack: string[] = []
    const tag = /<(\/?)([A-Za-z][\w.]*)(?=[\s/>])/g
    const before = src.slice(0, at)
    for (let m = tag.exec(before); m; m = tag.exec(before)) {
      const name = m[2]!
      if (m[1]) {
        const i = stack.lastIndexOf(name)
        if (i !== -1) stack.length = i
        continue
      }
      const full = openingTags(src.slice(m.index), name.replace(/\./g, '\\.'))[0] ?? ''
      if (!full.endsWith('/>')) stack.push(name)
    }
    const body = open.endsWith('/>') ? '' : cardBody(src, from)
    const child = attrs.has('asChild') ? firstChildTag(src, from) : null
    const stretched = /\bSTRETCHED_CARD\b/.test(attrs.get('className') ?? '')
    out.push({
      path,
      stretched,
      enclosedByLink: stack.includes('Link'),
      cardLinks: openingTags(body, 'CardLink').length,
      otherLinks: openingTags(body, 'Link').length + openingTags(body, 'a').length,
      asChildLink: child !== null && /^<Link(?=[\s/>])/.test(child),
      handRolled: !stretched && child !== null && /^<article(?=[\s/>])/.test(child),
    })
  }
  return out
}

/**
 * The tool card is a different pattern, not a pending migration: its link is the visible
 * "Open <tool>" primary button (name = its own text, WCAG 2.5.3 holds), stretched over the
 * card with `after:inset-0`, and that button draws its own focus outline. CardLink would
 * carve the outline off the button and title the card instead, so it stays the one
 * non-stretched lifted article Card allowed, pinned by path.
 */
const HAND_ROLLED_CARD_FILE = 'src/components/tools/tool-card.tsx'

/** C8 violations for one source file. */
function liftCardViolations(path: string, source: string): string[] {
  return liftCards(path, source).flatMap((c) => {
    const out: string[] = []
    if (c.enclosedByLink) out.push(`${path}: lifted Card inside a Link`)
    if (c.stretched) {
      if (c.cardLinks !== 1) out.push(`${path}: stretched Card holds ${c.cardLinks} CardLink`)
      if (c.otherLinks > 0) out.push(`${path}: stretched Card holds another link`)
    } else if (c.handRolled && path === HAND_ROLLED_CARD_FILE) {
      // pinned in the C8 test
    } else if (!c.asChildLink) {
      out.push(`${path}: lifted Card is neither stretched nor an asChild Link`)
    } else if (c.cardLinks > 0) {
      out.push(`${path}: asChild Link Card holds a CardLink`)
    }
    return out
  })
}

/** Lifted cards per file, by shape. */
function liftShapeCounts(
  shape: 'stretched' | 'asChildLink' | 'handRolled'
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const s of sources())
    for (const c of liftCards(s.path, s.source)) if (c[shape]) out[s.path] = (out[s.path] ?? 0) + 1
  return out
}

function sources(): Array<{ path: string; source: string }> {
  return walk('src').map((f) => ({ path: rel(f), source: readFileSync(f, 'utf8') }))
}

describe('no ad-hoc card chrome (SCALE-03)', () => {
  it('C1: bg-card with a radius only in card.tsx and the two documented not-cards', () => {
    const hits = sources().flatMap((s) => adhocChrome(s.path, s.source))
    expect(hits).toEqual([])
  })

  it('C2: card components restate no bg-card, radius or shadow', () => {
    const hits = sources().flatMap((s) => restatedChrome(s.path, s.source))
    expect(hits).toEqual([])
  })

  it('C2: every production <Card asChild> has a child the scan reads', () => {
    // The same walk as the guards (asChildSites): a self-closing <Card asChild /> is not a
    // site, so it cannot count as one with a readable child here while C2 reads nothing.
    const children = sources().flatMap((s) =>
      asChildSites(stripComments(s.source)).map(
        ({ child }) => `${s.path}: ${child?.slice(0, 12) ?? 'none'}`
      )
    )
    expect(children.filter((c) => c.endsWith(': none'))).toEqual([])
    // Exact: the 11 asChild sites as of phase 24, plus the two table-of-contents cards (phase 43:
    // toc-card.tsx <nav>, toc-list.tsx <details>). A lost site (refactored to an expression
    // child, or off asChild) must change this number on purpose, not slip under a floor.
    expect(children, children.join('\n')).toHaveLength(13)
  })

  it('C3: no portfolio-card, bare glass, glass/gradient/outline variants or inline radius', () => {
    const hits = sources().flatMap((s) => legacyCardSurface(s.path, s.source))
    expect(hits).toEqual([])
  })

  it('C6: no per-site hover lift outside card.tsx (.hover-lift is the one lift)', () => {
    const hits = sources().flatMap((s) => perSiteLift(s.path, s.source))
    expect(hits).toEqual([])
  })

  it('C7: no dark-theme ghost chrome (white below 40% alpha on fills, borders, dividers)', () => {
    const hits = sources().flatMap((s) => ghostTokens(s.path, s.source))
    expect(hits).toEqual([])
  })

  it('C8: every lifted Card is a stretched CardLink card or an asChild whole-card link', () => {
    expect(sources().flatMap((s) => liftCardViolations(s.path, s.source))).toEqual([])
    // Phase 47 (D-12): the four stretched cards (project, blog index, category, related).
    expect(liftShapeCounts('stretched')).toEqual({
      'src/components/projects/project-card.tsx': 1,
      'src/app/blog/_components/blog-list.tsx': 1,
      'src/app/blog/category/[slug]/page.tsx': 1,
      'src/components/blog/related-posts.tsx': 1,
    })
    // The whole-card links that stay (out of D-02): case-study footer, project CTA section.
    expect(liftShapeCounts('asChildLink')).toEqual({
      'src/components/projects/case-study-footer.tsx': 1,
      'src/components/projects/project-cta-section.tsx': 3,
    })
    // The one hand-rolled stretched article card (precedent for STRETCHED_CARD).
    expect(liftShapeCounts('handRolled')).toEqual({ [HAND_ROLLED_CARD_FILE]: 1 })
  })

  const FILE = 'src/app/example.tsx'
  const STRETCHED_OK =
    '<Card lift className={STRETCHED_CARD}><h2><CardLink href="/x">t</CardLink></h2></Card>'

  it.each([
    [
      'a lifted Card in a div without STRETCHED_CARD',
      '<div><Card lift padding="md">x</Card></div>',
    ],
    ['a stretched Card inside a Link', `<Link href="/x">${STRETCHED_OK}</Link>`],
    [
      'a Card wrapped in a Link without STRETCHED_CARD',
      '<Link href="/x"><Card lift>x</Card></Link>',
    ],
    [
      'a stretched Card with two CardLinks',
      '<Card lift className={STRETCHED_CARD}><CardLink href="/a">a</CardLink><CardLink href="/b">b</CardLink></Card>',
    ],
    [
      'a hand-rolled asChild article Card outside the pinned file',
      '<Card asChild lift><article><a href="/x">x</a></article></Card>',
    ],
    ['a stretched Card with no CardLink', '<Card lift className={STRETCHED_CARD}>x</Card>'],
    [
      'a stretched Card with an extra Link',
      '<Card lift className={STRETCHED_CARD}><CardLink href="/a">a</CardLink><Link href="/b">b</Link></Card>',
    ],
    [
      'a stretched Card with an extra anchor',
      '<Card lift className={STRETCHED_CARD}><CardLink href="/a">a</CardLink><a href="/b">b</a></Card>',
    ],
    [
      'an asChild Link Card holding a CardLink',
      '<Card asChild lift><Link href="/x"><CardLink href="/y">y</CardLink></Link></Card>',
    ],
  ])('C8 seeded: %s is reported', (_name, src) => {
    expect(liftCardViolations(FILE, src).length).toBeGreaterThan(0)
  })

  it.each([
    ['a stretched Card with one CardLink', STRETCHED_OK],
    [
      'a stretched asChild article Card',
      '<Card asChild lift className={cn(STRETCHED_CARD, "p")}><article><h3><CardLink href="/x">x</CardLink></h3></article></Card>',
    ],
    ['an asChild whole-card Link', '<Card asChild lift><Link href="/x">x</Link></Card>'],
    ['a Card without lift', '<div><Card padding="md">x</Card></div>'],
  ])('C8 positive: %s passes', (_name, src) => {
    expect(liftCardViolations(FILE, src)).toEqual([])
  })

  it('C4: every allowlist entry is justified and still present', () => {
    expect(ALLOWLIST).toHaveLength(2)
    for (const a of ALLOWLIST) {
      expect(a.reason.length).toBeGreaterThan(0)
      const src = stripComments(readFileSync(join(process.cwd(), a.file), 'utf8'))
      expect(
        classText(src).some((lit) => lit.includes(a.match)),
        `stale allowlist entry: ${a.file} no longer contains "${a.match}"`
      ).toBe(true)
    }
  })

  it('C4: globals.css defines no .portfolio-card or .glass rule', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
    const bad = parse(css).filter((r) => /\.portfolio-card|\.glass(?![\w-])/.test(r.selector))
    expect(bad.map((r) => r.selector)).toEqual([])
  })

  describe('C5 seeded self-tests', () => {
    const FILE = 'src/app/example.tsx'
    const negatives: Array<[string, (p: string, s: string) => string[], string]> = [
      ['div bg-card + rounded', adhocChrome, '<div className="bg-card border rounded-xl p-6">'],
      [
        'cn() split across literals',
        adhocChrome,
        "const c = cn('p-6', cond && 'bg-card', 'rounded-md')",
      ],
      ['Card restating chrome', restatedChrome, '<Card className="bg-card rounded-2xl">'],
      [
        'asChild child restating a radius',
        restatedChrome,
        '<Card asChild lift><Link className="rounded-2xl" href="/x">x</Link></Card>',
      ],
      [
        'asChild child restating shadow and padding',
        restatedChrome,
        '<Card asChild padding="lg">\n  <article className="shadow-lg p-8">x</article>\n</Card>',
      ],
      [
        'asChild child restating a border colour',
        restatedChrome,
        '<Card asChild><Link href="/x" className={cn("group", "border-primary/40")}>x</Link></Card>',
      ],
      [
        'asChild child restating a breakpoint radius',
        restatedChrome,
        '<Card asChild><header className="md:rounded-xl">x</header></Card>',
      ],
      [
        'SectionCard shadow',
        restatedChrome,
        '<SectionCard className="shadow-lg" title="t">x</SectionCard>',
      ],
      ['bare glass token', legacyCardSurface, '<div className="glass rounded-2xl p-6">'],
      [
        'glass variant',
        legacyCardSurface,
        '<ChartContainer variant="glass" title="t">x</ChartContainer>',
      ],
      [
        'inline borderRadius on bg-card',
        legacyCardSurface,
        '<div className="bg-card" style={{ borderRadius: 8 }}>x</div>',
      ],
      ['portfolio-card', legacyCardSurface, '<div className="portfolio-card">x</div>'],
      [
        'ghost tile',
        ghostTokens,
        '<div className="bg-white/5 rounded-xl p-4 border border-white/10">x</div>',
      ],
      [
        'ghost row hover',
        ghostTokens,
        '<tr className="border-b border-white/5 hover:bg-white/5 transition-colors">',
      ],
      ['ghost arbitrary alpha', ghostTokens, "cn('p-6', 'hover:bg-white/[0.07]')"],
      ['ghost side border', ghostTokens, '<div className="border-t border-t-white/20">x</div>'],
      ['ghost divider', ghostTokens, '<tbody className="divide-y divide-white/10">'],
      ['ghost divider at 5%', ghostTokens, '<tbody className="divide-y divide-white/5">'],
      ['ghost decimal alpha at 20%', ghostTokens, '<div className="bg-white/[0.2]">x</div>'],
      ['ghost percent alpha', ghostTokens, '<div className="bg-white/[5%]">x</div>'],
      ['ghost at 25%', ghostTokens, '<div className="bg-white/25">x</div>'],
      ['ghost at 8%', ghostTokens, '<div className="border border-white/8">x</div>'],
      ['ghost at 39%', ghostTokens, '<div className="bg-white/39">x</div>'],
      ['ghost logical side border', ghostTokens, '<div className="border-s-white/10">x</div>'],
      ['ghost outline', ghostTokens, '<div className="outline outline-white/10">x</div>'],
      ['ghost gradient stop', ghostTokens, '<div className="bg-linear-to-b from-white/10">x</div>'],
      ['ghost outer ring', ghostTokens, '<div className="ring-1 ring-white/10">x</div>'],
      ['ghost on a child variant', ghostTokens, '<table className="[&_tr]:border-white/5">'],
      ['ghost stacked variant', ghostTokens, "cn('md:hover:bg-white/[10%]')"],
      // REVIEW-4 IN-03: Tailwind 4 inset-shadow, inset-ring and text-shadow colours.
      [
        'ghost inset shadow',
        ghostTokens,
        '<div className="inset-shadow-sm inset-shadow-white/10">x</div>',
      ],
      ['ghost inset ring', ghostTokens, '<div className="inset-ring inset-ring-white/10">x</div>'],
      [
        'ghost inset ring beside ring-inset',
        ghostTokens,
        '<div className="ring-inset inset-ring-white/[0.2]">x</div>',
      ],
      [
        'ghost text shadow',
        ghostTokens,
        '<p className="text-shadow-sm text-shadow-white/[5%]">x</p>',
      ],
      // REVIEW-4 WR-01: the ghost class is the last class of a template interpolation.
      [
        'ghost in a template ternary',
        ghostTokens,
        `<div className={\`p-4 \${a ? 'bg-muted' : 'border-white/10'}\`}>x</div>`,
      ],
      // REVIEW-3 IN-03: white shadows and ring offsets; a variant-scoped ring-inset.
      ['ghost white shadow', ghostTokens, '<div className="shadow-lg shadow-white/10">x</div>'],
      ['ghost white drop shadow', ghostTokens, '<div className="drop-shadow-white/20">x</div>'],
      [
        'ghost ring offset',
        ghostTokens,
        '<div className="ring-2 ring-offset-2 ring-offset-white/10">x</div>',
      ],
      [
        'inset ring (ring-inset no longer exempts)',
        ghostTokens,
        '<div className="absolute inset-0 ring-1 ring-inset ring-white/10" />',
      ],
      [
        'ring beside unprefixed ring-inset',
        ghostTokens,
        '<div className="ring-inset hover:ring-white/10 md:ring-white/20" />',
      ],
      [
        'stacked-variant ring beside matching ring-inset',
        ghostTokens,
        '<div className="md:ring-inset md:ring-white/10 md:hover:ring-white/20" />',
      ],
      [
        'outer ring beside md:ring-inset',
        ghostTokens,
        '<div className="md:ring-inset ring-1 ring-white/10">x</div>',
      ],
      [
        'outer ring beside hover:ring-inset',
        ghostTokens,
        '<div className="hover:ring-inset ring-white/10">x</div>',
      ],
      [
        'hover ring beside md:ring-inset',
        ghostTokens,
        '<div className="md:ring-inset hover:ring-white/10">x</div>',
      ],
      [
        'per-site lift on a tinted link',
        perSiteLift,
        '<Link className="p-8 bg-primary/5 border-2 rounded-2xl hover:-translate-y-1" href="/x">x</Link>',
      ],
      [
        'per-site lift in cn()',
        perSiteLift,
        "const c = cn('transition', active && 'hover:-translate-y-0.5')",
      ],
      [
        'per-site lift on an arbitrary offset',
        perSiteLift,
        '<div className="hover:-translate-y-[3px]">x</div>',
      ],
      [
        'stacked breakpoint lift',
        perSiteLift,
        '<Link className="md:hover:-translate-y-1" href="/x" />',
      ],
      [
        'lift with the variant after hover',
        perSiteLift,
        '<div className="hover:md:-translate-y-1" />',
      ],
      ['arbitrary hover variant lift', perSiteLift, '<div className="[&:hover]:-translate-y-1" />'],
      [
        'arbitrary negative value lift',
        perSiteLift,
        '<div className="hover:translate-y-[-2px]" />',
      ],
      ['negative arbitrary value lift', perSiteLift, "cn('hover:-translate-y-[3.5px]')"],
      ['both-axis lift', perSiteLift, '<div className="hover:-translate-1" />'],
      ['two-value arbitrary lift', perSiteLift, '<div className="hover:translate-[0_-2px]" />'],
      ['lift on every child', perSiteLift, '<ul className="*:hover:-translate-y-1" />'],
      // REVIEW-3 WR-01: arbitrary-property, transform and calc() forms, and :hover inside
      // a functional pseudo-class.
      ['arbitrary translate property', perSiteLift, '<div className="hover:[translate:0_-2px]" />'],
      [
        'arbitrary transform property',
        perSiteLift,
        '<div className="hover:[transform:translateY(-2px)]" />',
      ],
      [
        'arbitrary transform utility',
        perSiteLift,
        '<div className="hover:transform-[translateY(-2px)]" />',
      ],
      ['calc() negative lift', perSiteLift, '<div className="hover:translate-y-[calc(-1*2px)]" />'],
      ['two-value calc() lift', perSiteLift, '<div className="hover:translate-[0_calc(-2px)]" />'],
      ['hover inside :is()', perSiteLift, '<div className="[&:is(:hover)]:-translate-y-1" />'],
      [
        'hover inside :where()',
        perSiteLift,
        '<div className="[&:where(:hover)]:-translate-y-1" />',
      ],
      ['upper-case :HOVER', perSiteLift, '<div className="[&:HOVER]:-translate-y-1" />'],
      [
        'descendant hover via has-[]',
        perSiteLift,
        '<div className="has-[a:hover]:-translate-y-1" />',
      ],
      ['negative margin lift', perSiteLift, '<div className="hover:-mt-1" />'],
      ['negative top lift', perSiteLift, '<div className="relative hover:-top-1" />'],
      ['arbitrary negative top', perSiteLift, '<div className="relative hover:top-[-2px]" />'],
      ['arbitrary top property', perSiteLift, '<div className="relative hover:[top:-2px]" />'],
      ['arbitrary margin-top property', perSiteLift, '<div className="hover:[margin-top:-2px]" />'],
      ['variable translate', perSiteLift, '<div className="hover:translate-y-(--lift)" />'],
      // REVIEW-4 WR-02: the move is read from the transform function and the component.
      [
        'translate() with a negative y',
        perSiteLift,
        '<div className="hover:[transform:translate(0,-2px)]" />',
      ],
      [
        'translate3d() with a negative y',
        perSiteLift,
        '<div className="hover:[transform:translate3d(0,-2px,0)]" />',
      ],
      [
        'translateY() after scale()',
        perSiteLift,
        '<div className="hover:[transform:scale(1.02)_translateY(-1px)]" />',
      ],
      [
        'matrix() with a negative ty',
        perSiteLift,
        '<div className="hover:[transform:matrix(1,0,0,1,0,-2)]" />',
      ],
      ['variable transform', perSiteLift, '<div className="hover:[transform:var(--t)]" />'],
      ['variable transform utility', perSiteLift, '<div className="hover:transform-(--t)" />'],
      [
        'negated positive calc()',
        perSiteLift,
        '<div className="hover:-translate-y-[calc(2px)]" />',
      ],
      [
        'one-value translate moves both axes',
        perSiteLift,
        '<div className="hover:translate-[-2px]" />',
      ],
      ['block-start margin shorthand', perSiteLift, '<div className="hover:[margin:-1rem_0]" />'],
      ['negative block margin', perSiteLift, '<div className="hover:-my-1" />'],
      ['negative inset-y', perSiteLift, '<div className="relative hover:-inset-y-1" />'],
      [
        'hover under two :not()',
        perSiteLift,
        '<div className="[&:not(:not(:hover))]:-translate-y-1" />',
      ],
      // REVIEW-4 WR-01: a lift in a template interpolation beside a second interpolation.
      [
        'lift in a template ternary',
        perSiteLift,
        `<div className={\`p-4 \${a ? 'x' : 'hover:-translate-y-1'}\${b ? ' y' : ''}\`} />`,
      ],
      [
        'variable translate property',
        perSiteLift,
        '<div className="hover:[translate:var(--l)]" />',
      ],
      [
        'group-hover lift on a Card',
        perSiteLift,
        '<div className="group"><Card className="group-hover:-translate-y-1">x</Card></div>',
      ],
      [
        'group-hover lift on a wrapper around a Card',
        perSiteLift,
        '<li className="group"><div className="transition group-hover:-translate-y-1"><Card>x</Card></div></li>',
      ],
      [
        'peer-hover lift two levels above a SectionCard',
        perSiteLift,
        '<div className="peer-hover:-translate-y-0.5"><section><div /><SectionCard title="t">x</SectionCard></section></div>',
      ],
      [
        'group-hover lift on a wrapper around a mapped ChartContainer',
        perSiteLift,
        '<div className="group-hover/row:translate-y-[-2px]">{items.map((i) => <ChartContainer key={i} title="t">x</ChartContainer>)}</div>',
      ],
      // REVIEW-4 IN-02: a card reached through a component that renders one.
      [
        'group-hover lift on a wrapper around mapped ProjectCards',
        perSiteLift,
        '<div className="grid group-hover:-translate-y-1">{items.map((i) => <ProjectCard key={i.id} project={i} />)}</div>',
      ],
      [
        'group-hover lift on a wrapper around a ToolCard',
        perSiteLift,
        '<li className="group-hover/row:translate-y-[-2px]"><ToolCard tool={t} /></li>',
      ],
      [
        'group-hover lift on a ToolCard element',
        perSiteLift,
        '<ToolCard className="group-hover:-translate-y-1" tool={t} />',
      ],
      [
        'group-hover lift on the asChild child',
        perSiteLift,
        '<Card asChild><Link className="group-hover/row:-translate-y-0.5" href="/x">x</Link></Card>',
      ],
    ]
    for (const [name, fn, code] of negatives) {
      it(`reports: ${name}`, () => {
        expect(fn(FILE, code).length).toBeGreaterThan(0)
      })
    }

    const clean = [
      '<Card className="print:rounded-none print:shadow-none">x</Card>',
      '<Card asChild lift padding="md"><Link className="group flex h-full flex-col" href="/x">x</Link></Card>',
      '<Card asChild><fieldset className="print:p-0 print:border-0">x</fieldset></Card>',
      '<Card asChild><Link href="/x"><div className="rounded-xl bg-primary/5 p-3">x</div></Link></Card>',
      '<Card asChild><Link className="[&_svg]:rounded-full *:p-2 after:bg-primary" href="/x">x</Link></Card>',
      '<span className="bg-accent rounded-full px-3">x</span>',
      '<div className="bg-card/50 rounded-lg">x</div>',
      '<div className="rounded-xl bg-muted p-4">x</div>',
    ]
    for (const code of clean) {
      it(`passes: ${code}`, () => {
        expect(adhocChrome(FILE, code)).toEqual([])
        expect(restatedChrome(FILE, code)).toEqual([])
        expect(legacyCardSurface(FILE, code)).toEqual([])
        expect(perSiteLift(FILE, code)).toEqual([])
        expect(ghostTokens(FILE, code)).toEqual([])
      })
    }

    it('C7 passes visible overlays', () => {
      for (const code of [
        '<div className="absolute inset-0 bg-black/50">x</div>',
        '<span className="bg-primary text-white">x</span>',
        '<div className="bg-white/90 backdrop-blur-sm">x</div>',
        '<div className="ring-1 ring-white/40" />',
        '<div className="ring-inset ring-white/90" />',
        '<div className="shadow-white/40 shadow-black/10 ring-offset-white" />',
        '<div className="inset-shadow-white/40 inset-ring-white/90 text-shadow-white/50" />',
        '<p className="text-shadow-black/10 inset-shadow-black/5 inset-ring-black/10">x</p>',
        '<div className="bg-white/40 border-white/[0.4] outline-white/[40%]">x</div>',
        '<div className="bg-white/0 hover:bg-white/80">x</div>',
        '<div className="bg-white/(--alpha)">x</div>',
        '<div className="bg-white border-border">x</div>',
        '<p className="text-white/80">x</p>',
      ]) {
        expect(ghostTokens(FILE, code), code).toEqual([])
      }
    })

    it('C6 passes an icon nudge and the shared lift', () => {
      expect(
        perSiteLift(FILE, '<ArrowUpRight className="group-hover:-translate-y-0.5" />')
      ).toEqual([])
      expect(
        perSiteLift(
          FILE,
          '<Card asChild lift><Link className="group" href="/x"><ArrowUpRight className="group-hover:-translate-y-0.5 md:group-hover/card:translate-y-[-2px]" /></Link></Card>'
        )
      ).toEqual([])
      for (const code of [
        '<span className="absolute top-1/2 -translate-y-1/2" />',
        "cn('data-[side=top]:-translate-y-1')",
        '<div className="hover:translate-y-1 hover:-translate-x-1" />',
        '<div className="-translate-y-2 group-hover:translate-y-0" />',
        '<button className="hover:translate-x-[-2px] hover:translate-y-0.5 hover:mt-1" />',
        '<div className="hover:[translate:2px_0] hover:-translate-z-1 hover:top-1/2" />',
        "cn('[@media(min-width:40rem)]:-translate-y-1', 'focus-visible:-mt-1')",
        // REVIEW-4 WR-02: transforms that move nothing up, and the inverse hover condition.
        '<div className="motion-reduce:hover:transform-none" />',
        '<div className="-rotate-2 hover:transform-none hover:[transform:none]" />',
        '<div className="hover:transform-gpu hover:transform-cpu hover:scale-105" />',
        '<div className="hover:[transform:scale(1.02)] hover:[transform:rotate(-2deg)]" />',
        '<div className="hover:[transform:translateX(-2px)] hover:[transform:scale(var(--s))]" />',
        '<div className="hover:translate-x-[-2px] hover:translate-[-2px_0] hover:[translate:-2px]" />',
        '<div className="[&:not(:hover)]:-translate-y-1" />',
        '<div className="hover:-top-0 hover:[transform-origin:-1px] hover:inset-shadow-sm" />',
        // REVIEW-4 IN-01: subtraction is not a sign; horizontal-only shorthand components.
        '<div className="hover:translate-y-[calc(100%-2px)] hover:-translate-y-[calc(100%-2px)]" />',
        '<div className="hover:mt-[calc(1rem-2px)] hover:top-[calc(50%-1px)]" />',
        '<div className="hover:[margin:0_-1rem] hover:[inset:auto_-1px]" />',
      ]) {
        expect(perSiteLift(FILE, code), code).toEqual([])
      }
      expect(perSiteLift(FILE, '<Card asChild lift><Link href="/x">x</Link></Card>')).toEqual([])
      // A relayed nudge on an element that holds no card, beside or after a card, is not a lift.
      for (const code of [
        '<div className="group"><div className="group-hover:-translate-y-1"><ArrowUpRight /></div><Card>x</Card></div>',
        '<div className="group-hover:-translate-y-1" /><Card>x</Card>',
        '<div className="group"><div className="group-hover:-translate-y-1"><div>a</div></div><div><Card>x</Card></div></div>',
        '<Card><div className="group-hover:-translate-y-0.5"><span>x</span></div></Card>',
      ]) {
        expect(perSiteLift(FILE, code), code).toEqual([])
      }
      expect(perSiteLift(CARD_FILE, "cva('hover:-translate-y-1')")).toEqual([])
    })

    it('C6 derives the components that render a card, to a fixed point', () => {
      const names = cardComponentNames([
        { source: 'export function Tile() {\n  return <Card>x</Card>\n}\n' },
        { source: 'const Grid = () => (\n  <div>\n    <Tile />\n  </div>\n)\n' },
        {
          source:
            'export function Plain() {\n  const Icon = icon\n  return <div><Icon /></div>\n}\nfunction Other() {\n  return <SectionCard title="t">x</SectionCard>\n}\n',
        },
      ])
      expect([...names].filter((n) => !CARD_TAGS.includes(n)).sort()).toEqual([
        'Grid',
        'Other',
        'Tile',
      ])
      const wrap = (inner: string) => `<li className="group-hover:-translate-y-1">${inner}</li>`
      expect(perSiteLift(FILE, wrap('<Grid />'), names).length).toBeGreaterThan(0)
      expect(perSiteLift(FILE, wrap('<Plain />'), names)).toEqual([])
      expect(perSiteLift(FILE, '<Icon className="group-hover:-translate-y-0.5" />', names)).toEqual(
        []
      )
    })

    it('C6 recognises the production card components (staleness pin)', () => {
      // Each must still render a Card; if one stops, this fails and the list moves on purpose.
      for (const name of ['ProjectCard', 'ToolCard', 'CaseStudyFooter', 'RelatedPosts']) {
        expect(cardNames().has(name), name).toBe(true)
      }
      for (const name of ['ArrowUpRight', 'Link', 'Icon', 'Badge']) {
        expect(cardNames().has(name), name).toBe(false)
      }
    })

    it('C2 splits variants at top-level colons only (shared splitter)', () => {
      expect(screenClassTokens('<a className="md:bg-[url(a:b)] print:p-0 hover:p-2!">')).toEqual([
        'bg-[url(a:b)]',
        'p-2',
      ])
      expect(
        restatedChrome(FILE, '<Card asChild><Link className="md:bg-[url(a:b)]" href="/x" /></Card>')
      ).toEqual(['src/app/example.tsx: <Card asChild> child restates bg-[url(a:b)]'])
    })

    it('C2 child lookup stops at </Card> when the child is an expression', () => {
      const code =
        '<Card asChild lift>{children}</Card>\n<div className="rounded-xl shadow-lg p-8">x</div>'
      expect(firstChildTag(code, code.indexOf('>') + 1)).toBeNull()
      expect(restatedChrome(FILE, code)).toEqual([])
      expect(
        restatedChrome(FILE, '<Card asChild>{render()}</Card><Link className="rounded-2xl" />')
      ).toEqual([])
      expect(
        restatedChrome(
          FILE,
          '<Card asChild>\n  <Link className="rounded-2xl" href="/x" />\n</Card>'
        )
      ).toEqual(['src/app/example.tsx: <Card asChild> child restates rounded-2xl'])
    })

    it('asChildSites skips a self-closing <Card asChild /> and reads expression children as null', () => {
      const code =
        '<Card asChild {...rest} />\n<div className="rounded-xl">x</div>\n<Card asChild>{children}</Card>\n<Card asChild><Link className="p-2" href="/x">x</Link></Card>\n<Card>x</Card>'
      const sites = asChildSites(code)
      expect(sites.map((s) => s.child?.slice(0, 5) ?? null)).toEqual([null, '<Link'])
      expect(sites.filter((s) => s.child !== null)).toHaveLength(1)
    })

    it('card.tsx itself is exempt from C1', () => {
      expect(adhocChrome(CARD_FILE, '<div className="bg-card rounded-card">')).toEqual([])
    })
  })
})
