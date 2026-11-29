// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONTROL_HOVER, CONTROL_PX, controlVariants, RADIUS_PX } from '@/components/ui/control'
import { paginationLinkClass } from '@/lib/blog-pagination'
import { MERGE_THEME, cn } from '@/lib/utils'
import { declarations, parse as parseRules, stripCssComments } from '../../app/__tests__/css-rules'
import {
  alphaPercent,
  classRegions,
  classTokenList,
  closing,
  jsxAttributes,
  openingTags,
  rel,
  screenTokens,
  splitVariants,
  stripComments,
  targetsOtherBox,
  walk,
} from './source-scan'

/**
 * Guard for SCALE-02 (audit findings C-05, C-06, C-07): one control height and
 * radius scale. S1 pins the @theme tokens to the pixel table, S2 pins cn() to
 * the same names, S3 pins the cva map. Later plans in this phase add the
 * heading (H) and legacy-control (S4-S6) sections.
 */
const CSS = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
const SIZES = ['sm', 'md', 'lg'] as const
const RADIUS_SIZE_NAMES = new Set(['none', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', 'full'])

function themeTokens(css: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const d of declarations(stripCssComments(css))) {
    if (d.context.length === 1 && d.context[0] === '@theme') out.set(d.property, d.value)
  }
  return out
}

function pxOf(value: string | undefined): number | null {
  const m = /^calc\((\d+)rem \/ 14\)$/.exec(value ?? '')
  return m ? Number(m[1]) : null
}

/** Control tokens the @theme block declares, as merge-config names. */
function scaleTokenSuffixes(css: string): { spacing: string[]; radius: string[] } {
  const tokens = [...themeTokens(css).keys()]
  return {
    spacing: tokens
      .filter((t) => t.startsWith('--height-control-'))
      .map((t) => t.slice('--height-'.length)),
    radius: tokens
      .filter((t) => t.startsWith('--radius-'))
      .map((t) => t.slice('--radius-'.length))
      .filter((n) => !RADIUS_SIZE_NAMES.has(n)),
  }
}

/**
 * Files that define the scale rather than consume it. control.ts holds every compound
 * class literally, card.tsx holds rounded-card, and the primitives map their own sizes
 * (Button's sm/lg exist whether or not anything renders them), so counting them would
 * make every "has a production consumer" check true. Tests are already outside walk().
 */
const DEFINERS = new Set([
  'src/app/globals.css',
  'src/components/ui/control.ts',
  'src/components/ui/card.tsx',
  'src/components/ui/button.tsx',
  'src/components/ui/input.tsx',
  'src/components/ui/select.tsx',
  'src/components/ui/skeleton.tsx',
])

/** Comment-stripped sources of the files that are not definers. */
function consumerCorpus(files: ReadonlyArray<{ file: string; src: string }>): string[] {
  return files.filter((f) => !DEFINERS.has(f.file)).map((f) => stripComments(f.src))
}

const productionSource = consumerCorpus(
  walk('src').map((f) => ({ file: rel(f), src: readFileSync(f, 'utf8') }))
)

function literal(utility: string): RegExp {
  return new RegExp(`(?<![\\w-])${utility}(?![\\w-])`)
}

/** `controlVariants(...)` argument texts in a source. */
function controlCalls(src: string): string[] {
  return [...src.matchAll(/controlVariants\(([^)]*)\)/g)].map((m) => m[1]!)
}

/** The size a `<Button>` opening tag renders: its `size` attribute, md when absent. */
function buttonSize(tag: string): string {
  const size = jsxAttributes(tag)
    .get('size')
    ?.replace(/^\{?['"`]|['"`]\}?$/g, '')
  return !size || size === 'default' ? 'md' : size
}

/** True when a call site in `corpus` renders control size `size`. */
function sizeConsumed(size: string, corpus: readonly string[] = productionSource): boolean {
  return corpus.some(
    (src) =>
      literal(`(?:min-)?h-control-${size}`).test(src) ||
      controlCalls(src).some((args) =>
        /size\s*:/.test(args) ? new RegExp(`size\\s*:\\s*'${size}'`).test(args) : size === 'md'
      ) ||
      openingTags(src, 'Button').some((t) => buttonSize(t) === size) ||
      (size === 'md' && /<(?:Input|SelectTrigger)(?=[\s/>])/.test(src))
  )
}

/** True when a call site in `corpus` renders the control radius. */
function controlRadiusConsumed(corpus: readonly string[] = productionSource): boolean {
  return corpus.some(
    (src) =>
      literal('rounded-control').test(src) ||
      controlCalls(src).some((args) => !/shape\s*:\s*'pill'/.test(args)) ||
      /<(?:Button|Input|SelectTrigger)(?=[\s/>])/.test(src)
  )
}

/** True when a call site in `corpus` renders the card radius. */
function cardRadiusConsumed(corpus: readonly string[] = productionSource): boolean {
  return corpus.some(
    (src) =>
      literal('rounded-card').test(src) ||
      /<(?:Card|SectionCard|ChartContainer|MetricCard)(?=[\s/>])/.test(src)
  )
}

function tokenSet(classes: string): Set<string> {
  return new Set(classes.split(/\s+/).filter(Boolean))
}

const ROLE_RADIUS_VALUES = new Set([
  '0.5rem',
  '1rem',
  '7px',
  '14px',
  'calc(7rem / 14)',
  'calc(14rem / 14)',
])

/**
 * One literal per radius role: `--radius-lg` and `--radius-2xl` must alias the role tokens
 * (Tailwind's default theme would re-supply 0.5rem / 1rem if they were deleted), and no other
 * @theme radius may restate a role value.
 */
function radiusAliasProblems(css: string): string[] {
  const tokens = themeTokens(css)
  const out: string[] = []
  if (tokens.get('--radius-lg') !== 'var(--radius-control)') out.push('--radius-lg')
  if (tokens.get('--radius-2xl') !== 'var(--radius-card)') out.push('--radius-2xl')
  for (const [name, value] of tokens) {
    if (!name.startsWith('--radius-') || name === '--radius-control' || name === '--radius-card')
      continue
    if (name === '--radius-lg' || name === '--radius-2xl') continue
    if (ROLE_RADIUS_VALUES.has(value.trim())) out.push(name)
  }
  return out
}

describe('S1 tokens', () => {
  const tokens = themeTokens(CSS)

  it('R6 alias: lg and 2xl alias the role tokens; no other radius restates a role value', () => {
    expect(radiusAliasProblems(CSS)).toEqual([])
  })

  it.each([
    ['--radius-lg: 0.5rem;', '--radius-lg'],
    ['--radius-2xl: 1rem;', '--radius-2xl'],
    ['--radius-panel: calc(7rem / 14);', '--radius-panel'],
    ['--radius-slab: 14px;', '--radius-slab'],
  ])('R6 alias reports %s', (decl, name) => {
    const css = `@theme {\n  --radius-control: calc(7rem / 14);\n  --radius-card: calc(14rem / 14);\n  --radius-lg: var(--radius-control);\n  --radius-2xl: var(--radius-card);\n  ${decl}\n}`
    // The planted declaration wins for lg/2xl (declared last) and is new for the others.
    const problems = radiusAliasProblems(css)
    expect(problems).toContain(name)
  })

  it.each(SIZES)('--height-control-%s equals the pixel table', (size) => {
    expect(pxOf(tokens.get(`--height-control-${size}`))).toBe(CONTROL_PX[size])
  })

  it('--radius-control equals the pixel table', () => {
    expect(pxOf(tokens.get('--radius-control'))).toBe(RADIUS_PX.control)
  })

  it('rejects a value that is not an exact calc(Nrem / 14)', () => {
    expect(pxOf('2.857rem')).toBeNull()
    expect(pxOf('40px')).toBeNull()
    expect(pxOf('calc(40rem / 14)')).toBe(40)
  })

  it.each(SIZES)('size %s has a production consumer', (size) => {
    expect(sizeConsumed(size)).toBe(true)
  })

  it('--radius-card equals the pixel table', () => {
    expect(pxOf(tokens.get('--radius-card'))).toBe(RADIUS_PX.card)
  })

  it('rounded-card has a production consumer', () => {
    expect(cardRadiusConsumed()).toBe(true)
  })

  it('rounded-control has a production consumer', () => {
    expect(controlRadiusConsumed()).toBe(true)
  })

  it('seeded: the defining files alone consume nothing', () => {
    const definers = [...DEFINERS]
      .filter((f) => /\.tsx?$/.test(f))
      .map((file) => ({ file, src: readFileSync(join(process.cwd(), file), 'utf8') }))
    // Unfiltered, the definers satisfy every check: that is the loophole.
    const raw = definers.map((d) => d.src)
    expect(SIZES.every((size) => sizeConsumed(size, raw))).toBe(true)
    expect(controlRadiusConsumed(raw) && cardRadiusConsumed(raw)).toBe(true)
    // Through the consumer filter, the same files count for nothing.
    const corpus = consumerCorpus([...definers, { file: 'src/x.tsx', src: '<div>x</div>' }])
    for (const size of SIZES) expect(sizeConsumed(size, corpus), size).toBe(false)
    expect(controlRadiusConsumed(corpus)).toBe(false)
    expect(cardRadiusConsumed(corpus)).toBe(false)
  })

  it('seeded: each kind of call site counts as a consumer', () => {
    expect(sizeConsumed('sm', ['<Button size="sm">x</Button>'])).toBe(true)
    expect(sizeConsumed('lg', ['<Button size="sm">x</Button>'])).toBe(false)
    expect(sizeConsumed('md', ['<Button>x</Button>'])).toBe(true)
    expect(sizeConsumed('lg', ["cn(controlVariants({ size: 'lg', fit: 'min' }), 'px-4')"])).toBe(
      true
    )
    expect(sizeConsumed('md', ["controlVariants({ shape: 'pill' })"])).toBe(true)
    expect(sizeConsumed('sm', ['<Skeleton className="h-control-sm w-20" />'])).toBe(true)
    expect(controlRadiusConsumed(["controlVariants({ size: 'sm', shape: 'pill' })"])).toBe(false)
    expect(controlRadiusConsumed(['<Input />'])).toBe(true)
    expect(cardRadiusConsumed(['<Card padding="md">x</Card>'])).toBe(true)
  })

  it('token suffixes equal MERGE_THEME', () => {
    const found = scaleTokenSuffixes(CSS)
    expect(found.spacing).toEqual(MERGE_THEME.spacing)
    expect(found.radius).toEqual(MERGE_THEME.radius)
  })

  it('seeded: an extra --height-control-xl token breaks the equality', () => {
    const planted = `${CSS}\n@theme { --height-control-xl: calc(56rem / 14); }`
    expect(scaleTokenSuffixes(planted).spacing).not.toEqual(MERGE_THEME.spacing)
  })

  it('seeded: an extra role radius token breaks the equality', () => {
    const planted = `${CSS}\n@theme { --radius-panel: calc(18rem / 14); }`
    expect(scaleTokenSuffixes(planted).radius).not.toEqual(MERGE_THEME.radius)
  })
})

describe('S2 merge', () => {
  it('collapses control heights and radii onto the later class', () => {
    expect(cn('h-control-md', 'h-control-sm')).toBe('h-control-sm')
    expect(cn('rounded-control', 'rounded-xl')).toBe('rounded-xl')
    expect(cn('h-control-md', 'h-12')).toBe('h-12')
    expect(cn('min-h-control-lg', 'min-h-[44px]')).toBe('min-h-[44px]')
  })

  it('keeps height and min-height apart', () => {
    expect(tokenSet(cn('h-control-md', 'min-h-control-md'))).toEqual(
      new Set(['h-control-md', 'min-h-control-md'])
    )
  })
})

describe('S3 map', () => {
  it('defaults to a fixed md control', () => {
    expect(tokenSet(controlVariants())).toEqual(new Set(['h-control-md', 'rounded-control']))
  })

  it('min fit uses min-height', () => {
    expect(tokenSet(controlVariants({ size: 'lg', fit: 'min' }))).toEqual(
      new Set(['min-h-control-lg', 'rounded-control'])
    )
  })

  it('pill shape is fully rounded', () => {
    expect(tokenSet(controlVariants({ size: 'sm', shape: 'pill' }))).toEqual(
      new Set(['h-control-sm', 'rounded-full'])
    )
  })

  it.each(
    SIZES.flatMap((size) =>
      (['control', 'pill'] as const).flatMap((shape) =>
        (['fixed', 'min'] as const).map((fit) => ({ size, shape, fit }))
      )
    )
  )(
    'size=$size shape=$shape fit=$fit yields exactly a height and a radius',
    ({ size, shape, fit }) => {
      const set = tokenSet(controlVariants({ size, shape, fit }))
      const height = `${fit === 'min' ? 'min-h' : 'h'}-control-${size}`
      const radius = shape === 'pill' ? 'rounded-full' : 'rounded-control'
      expect(set).toEqual(new Set([height, radius]))
    }
  )
})

/** Legacy control classes that the shared map replaces on the primitives. */
function legacyPrimitiveClasses(src: string): string[] {
  const found = src.match(/(?<![\w-])(?:h-(?:8|9|10)|size-(?:8|9|10)|rounded-md)(?![\w-])/g) ?? []
  return [...found, ...(/['"]icon(?:-\w+)?['"]\s*:/.test(src) ? ['icon size key'] : [])]
}

function between(src: string, from: string, to: string): string {
  const start = src.indexOf(from)
  const end = src.indexOf(to, start)
  expect(start).toBeGreaterThanOrEqual(0)
  expect(end).toBeGreaterThan(start)
  return src.slice(start, end)
}

describe('S3 hover role map', () => {
  it('CONTROL_HOVER has exactly the 17 roles', () => {
    expect(Object.keys(CONTROL_HOVER).sort()).toEqual(
      [
        'primary',
        'secondary',
        'secondaryTint',
        'destructive',
        'outline',
        'underline',
        'overlay',
        'muted',
        'iconLink',
        'navText',
        'breadcrumb',
        'primaryText',
        'tile',
        'pill',
        'card',
        'row',
        'nudge',
      ].sort()
    )
  })
})

describe('S4 primitives use the map', () => {
  const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8')
  const button = read('src/components/ui/button.tsx')
  const input = read('src/components/ui/input.tsx')
  const select = read('src/components/ui/select.tsx')

  it.each([
    ['button.tsx', button],
    ['input.tsx', input],
    ['select.tsx', select],
  ])('%s imports and calls controlVariants', (_n, src) => {
    expect(src).toContain("from './control'")
    expect(src).toContain('controlVariants(')
  })

  it('the buttonVariants literal has no legacy control classes', () => {
    expect(
      legacyPrimitiveClasses(between(button, 'const buttonVariants', 'function Button'))
    ).toEqual([])
  })

  it('input.tsx has no legacy control classes', () => {
    expect(legacyPrimitiveClasses(input)).toEqual([])
  })

  it('SelectTrigger has no legacy control classes', () => {
    expect(
      legacyPrimitiveClasses(between(select, 'const SelectTrigger', 'SelectTrigger.displayName'))
    ).toEqual([])
  })

  it('seeded: the detector reports both offenders', () => {
    const planted = "cva('rounded-md', { variants: { size: { default: 'h-9 px-4' } } })"
    expect(legacyPrimitiveClasses(planted)).toEqual(['rounded-md', 'h-9'])
  })
})

/**
 * S5/S6: legacy control classes. Blind spot (same as the copper guard): class lists
 * assembled outside a className/cn() expression (for example the calculator's
 * `inputClass` const used through a template) are covered by the R4 consumer pin and
 * by e2e/control-scale.spec.ts, not by R1/R2. R5 resolves module-level class-list
 * consts (`classConsts`), so a CTA's `PAGE_LINK` height and classes are read.
 */
const PRIMITIVE_TAGS = ['Button', 'Input', 'SelectTrigger'] as const
const RAW_TAGS = ['button', 'input', 'textarea', 'select'] as const

const R1_OK = /^(?:h-control-|min-h-control-)|^rounded-(?:control|full)$/
const R2_BAD = /^rounded(?:-(?:sm|md|lg|xl|2xl|3xl))?$/

interface Allow {
  file: string
  reason: string
  match: string
}

// R2: global-error.tsx is a standalone <html> document that replaces the root layout
// and does not import globals.css, so the shared tokens are not guaranteed there.
const R2_FILES = new Map([['src/app/global-error.tsx', 'standalone document without globals.css']])

const R3_ALLOW: Allow[] = [
  {
    file: 'src/app/resume/_components/HeroHeader.tsx',
    reason: 'social icon links: icon touch target, not a D-01 control',
    match: 'min-w-[44px] min-h-[44px]',
  },
  {
    file: 'src/components/layout/navbar.tsx',
    reason: 'hamburger: icon touch target, not a D-01 control',
    match: 'md:hidden p-3',
  },
  {
    file: 'src/components/layout/navbar.tsx',
    reason: 'mobile nav links: navigation rows, not D-01 controls',
    match: 'w-full text-left px-4 py-3',
  },
]

/** Screen class tokens of a tag's className attribute (see screenTokens). */
function classTokens(tag: string): string[] {
  return screenTokens(allClassTokens(tag))
}

function tagsOf(src: string, names: readonly string[]): string[] {
  const code = stripComments(src)
  return names.flatMap((n) => openingTags(code, n))
}

/** R1: unprefixed height/radius tokens on Button/Input/SelectTrigger other than the map's. */
function primitiveHits(src: string): string[] {
  return tagsOf(src, PRIMITIVE_TAGS).flatMap((tag) =>
    classTokens(tag).filter((t) => /^(?:h-|min-h-|rounded)/.test(t) && !R1_OK.test(t))
  )
}

/** R2: legacy radius utilities on raw controls. */
function rawControlHits(file: string, src: string): string[] {
  if (R2_FILES.has(file)) return []
  return tagsOf(src, RAW_TAGS).flatMap((tag) => classTokens(tag).filter((t) => R2_BAD.test(t)))
}

/**
 * R6: every a/Link/button/Button carries only a role radius (rounded-control, rounded-card,
 * rounded-full, rounded-none). Legacy Tailwind radius utilities are reported unless the tag is
 * allowlisted (own file, tag text contains the match). Variant-prefixed and child-scoped
 * tokens are screened out by screenTokens.
 */
const R6_TAGS = ['a', 'Link', 'button', 'Button'] as const
const LEGACY_RADIUS =
  /^rounded(?:-(?:t|r|b|l|s|e|tl|tr|br|bl|ss|se|es|ee))?(?:-(?:sm|md|lg|xl|2xl|3xl))?$/

const R6_ALLOW: Allow[] = [
  {
    file: 'src/components/contact/contact-info.tsx',
    reason: 'contact link tiles: tile role (10.5px, remeasure C-06), not a control',
    match: 'flex items-center gap-4 p-4 bg-muted/30 rounded-xl border border-border',
  },
  {
    file: 'src/components/contact/featured-projects.tsx',
    reason: 'featured-project link tiles: same tile role as the contact tiles',
    match: 'flex items-center gap-4 p-4 bg-muted/30 rounded-xl border border-border',
  },
  {
    file: 'src/components/navigation/navigation-breadcrumbs.tsx',
    reason: 'inline breadcrumb text link: rounded-sm only shapes its focus outline',
    match: 'hover:text-foreground transition-colors duration-150 ease-out rounded-sm',
  },
  {
    file: 'src/components/tools/tool-card.tsx',
    reason:
      'decorative icon tile link (aria-hidden, tabIndex -1): pointer-only duplicate of the card link',
    match: 'size-10 items-center justify-center rounded-xl',
  },
]

function roleRadiusHits(file: string, src: string, allow: Allow[] = R6_ALLOW): string[] {
  if (R2_FILES.has(file)) return []
  const entries = allow.filter((a) => a.file === file)
  return tagsOf(src, R6_TAGS).flatMap((tag) => {
    if (entries.some((a) => tag.includes(a.match))) return []
    return classTokens(tag).filter((t) => LEGACY_RADIUS.test(t))
  })
}

/** R5: raw anchors shaped like a CTA (D-01: every CTA draws from the map). */
const CTA_TAGS = ['a', 'Link'] as const
const CTA_BORDER = /^border(?:-[0-9]+)?$/
const CONTROL_HEIGHT = /^(?:min-)?h-control-(?:sm|md|lg)$/
/** Opaque brand fills that make an anchor a CTA even with no horizontal padding (kept from iteration 2). */
const OPAQUE_BRAND_FILL = /^bg-(?:primary|secondary|accent|destructive|foreground|success)$/
/** Horizontal padding: `px-*`, `ps-*`, `pe-*`, `pl-*`, `pr-*` or `p-*`, other than zero. */
const HORIZONTAL_PADDING = /^p[xselr]?-(?!0$|\[0(?:px|rem)?\]$)/
/** Inline-axis-only padding (`px-*`, `ps-*`, `pe-*`, `pl-*`, `pr-*`): the bordered-button shape. */
const INLINE_PADDING = /^p[xselr]-(?!0$|\[0(?:px|rem)?\]$)/
/**
 * `bg-*` utilities that paint no colour: `bg-transparent`, `bg-none`, `bg-inherit`, the
 * background-layer utilities (clip, origin, blend, size, position, repeat, attachment),
 * including their typed arbitrary forms (`bg-[length:…]`, `bg-(position:…)`), and image
 * backgrounds (`bg-[url(…)]`, `bg-[image:url(…)]`, `bg-(image:--x)`): an image surface,
 * not a colour fill. A gradient written as an image (`bg-[image:linear-gradient(…)]`) is
 * still a fill, like `bg-linear-*`.
 */
const NON_FILL_BG =
  /^bg-(?:transparent|none|inherit|(?:clip|origin|blend|size|position|attachment|repeat)(?:-.+)?|no-repeat|cover|contain|auto|fixed|local|scroll|(?:top|bottom|left|right|center)(?:-(?:top|bottom|left|right))?|[[(](?:length|size|position|percentage):.+[\])]|\[url\(.+\)\]|[[(]image:(?!.*gradient\().+[\])])$/
/** Alpha below which a tint reads as a chip or callout, not a filled CTA. */
const CTA_TINT_MAX_PCT = 40
/** Variants under which a class still applies at rest: breakpoints and container/media queries. */
const RESTING_VARIANT =
  /^(?:sm|md|lg|xl|2xl|(?:min|max)-.+|@.*|\[@(?:media|container|supports)(?!.*hover).*\])$/

/**
 * True when a `bg-*` utility paints a visible fill: any colour, theme or not, opaque or
 * not, unless it is a non-colour `bg-*` utility (`NON_FILL_BG`) or a tint below 40% alpha
 * (`/N` with N<40, `/[0.N]` below 0.4, `/[N%]` below 40). Gradients (`bg-linear-*`,
 * `bg-gradient-*`, `bg-radial-*`, `bg-conic-*`) and arbitrary or variable fills
 * (`bg-[…]`, `bg-(--…)`) are fills; a CSS-variable alpha (`/(--a)`) has no readable value
 * and counts as a fill.
 */
function isFill(utility: string): boolean {
  if (!utility.startsWith('bg-') || NON_FILL_BG.test(utility)) return false
  const alpha = /^bg-.+?\/(\d*\.?\d+|\[[^\]]+\]|\([^)]+\))$/.exec(utility)?.[1]
  if (alpha === undefined) return true
  const pct = alphaPercent(alpha)
  return Number.isNaN(pct) || pct >= CTA_TINT_MAX_PCT
}

/**
 * A CTA-shaped anchor, read structurally from the classes that apply at rest (no variant,
 * or only breakpoint/container variants; a `hover:bg-primary` text link is not a CTA):
 * - horizontal padding (`HORIZONTAL_PADDING`) plus any visible fill (`isFill`): theme
 *   fills (`bg-primary/90`, `bg-warning`, `bg-growth`, `bg-muted`), gradients and
 *   variable fills all count; `bg-transparent` and a `/10` chip tint do not;
 * - a bordered button: `border` plus inline padding (`px-*`, `ps-*`, `pe-*`). A bordered
 *   `p-4` row tile with a `/30` tint (the contact social and featured-work rows) is a
 *   list row, not a button, and is not matched;
 * - an opaque brand fill alone (`bg-primary`, `bg-accent`, … with no padding), as before.
 */
function isAnchorCta(tokens: string[]): boolean {
  const resting = tokens
    .map((t) => splitVariants(t))
    .filter((t) => t.variants.every((v) => RESTING_VARIANT.test(v)))
    .map((t) => t.utility)
  const padded = resting.some((t) => HORIZONTAL_PADDING.test(t))
  return (
    (padded && resting.some(isFill)) ||
    (resting.some((t) => INLINE_PADDING.test(t)) && resting.some((t) => CTA_BORDER.test(t))) ||
    resting.some((t) => OPAQUE_BRAND_FILL.test(t))
  )
}

/** A module-level class list: its tokens, and whether it calls `controlVariants`. */
interface ClassConst {
  tokens: string[]
  sized: boolean
}

/**
 * Module-level class-list consts of a source (column 0, as Biome formats every file):
 * `const NAME = '…'` (or a template), `cn(…)`, `clsx(…)`, `twMerge(…)` or
 * `controlVariants(…)` (`PAGE_LINK` in src/lib/blog-pagination.ts). R5 reads them where a className
 * names them (`className={NAME}`, `` `${NAME} …` ``, `cn(NAME, …)`). Blind spot: a
 * class list imported from another file or declared inside a function is not resolved.
 */
function classConsts(src: string): Map<string, ClassConst> {
  const code = stripComments(src)
  const out = new Map<string, ClassConst>()
  for (const m of code.matchAll(
    /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*/gm
  )) {
    const rest = code.slice(m.index + m[0].length)
    let init = /^(['"`])(?:[^\\]|\\.)*?\1/.exec(rest)?.[0]
    const call = /^(?:cn|clsx|twMerge|controlVariants)\s*\(/.exec(rest)
    if (!init && call) init = rest.slice(0, closing(rest, call[0].length - 1) + 1)
    if (!init) continue
    out.set(m[1]!, {
      tokens: classRegions(`className={${init}}`).flatMap((r) => classTokenList(r.literals)),
      sized: /controlVariants\(/.test(init),
    })
  }
  return out
}

/** The module-level class lists (`classConsts`) a className value names outside its strings. */
function heldClassLists(value: string, consts: ReadonlyMap<string, ClassConst>): ClassConst[] {
  const code = value.replace(/'[^'\n]*'|"[^"\n]*"/g, ' ')
  const names = new Set(
    [...code.matchAll(/(?<![\w$.-])([A-Za-z_$][\w$]*)(?![\w$])/g)].map((m) => m[1]!)
  )
  return [...names].flatMap((n) => consts.get(n) ?? [])
}

/**
 * R5: a CTA-shaped a/Link without a control height, or with a legacy radius or height.
 * An anchor that declares `aria-current` (a literal or an expression, so every link of a
 * mapped nav list) is navigation state, not a CTA (D-05: nav links are not CTA-height controls but carry
 * the control radius, R6, 25.1), so
 * the navbar's desktop and mobile links may take any active fill. The exemption is the
 * attribute, never the file: the navbar's "Let's Talk" CTAs carry no `aria-current` and
 * are still checked. The exemption covers only anchors that do not draw their classes
 * from the control map: an `aria-current` anchor whose className calls
 * `controlVariants(` or names a class const that does (`PAGE_LINK`) is a D-03 control
 * (the numbered blog pagination links) and is checked like the prev/next links.
 */
function anchorCtaHits(file: string, src: string): string[] {
  if (R2_FILES.has(file)) return []
  const consts = classConsts(src)
  return tagsOf(src, CTA_TAGS).flatMap((tag) => {
    const value = jsxAttributes(tag).get('className') ?? ''
    const held = heldClassLists(value, consts)
    const mapped = /controlVariants\(/.test(value) || held.some((h) => h.sized)
    if (jsxAttributes(tag).has('aria-current') && !mapped) return []
    const all = [...allClassTokens(tag), ...held.flatMap((h) => h.tokens)]
    if (!isAnchorCta(all)) return []
    const tokens = screenTokens(all)
    const sized = mapped || tokens.some((t) => CONTROL_HEIGHT.test(t))
    const bad = tokens.filter((t) => R2_BAD.test(t) || /^(?:min-)?h-(?!control-)/.test(t))
    return [...(sized ? [] : ['no control height']), ...bad]
  })
}

/** R3: min-h-[44px] / h-14 in a class region, unless the region matches an allowlist entry. */
function sizeTokenHits(file: string, src: string, allow: Allow[] = R3_ALLOW): string[] {
  const entries = allow.filter((a) => a.file === file)
  const hits: string[] = []
  for (const region of classRegions(stripComments(src))) {
    const tokens = region.literals.replace(/['"`]/g, ' ')
    for (const token of ['min-h-[44px]', 'h-14']) {
      const re = new RegExp(`(?<![\\w-])${token.replace(/[[\]]/g, '\\$&')}(?![\\w-])`)
      if (!re.test(tokens)) continue
      if (!entries.some((a) => tokens.includes(a.match))) hits.push(token)
    }
  }
  return hits
}

/**
 * R-weight: an anchor-scoped weight override (`[a&]:font-normal`, `[a&]:hover:font-*`)
 * has specificity 0,1,1 and beats a caller's `font-semibold`, so Button/Badge anchors
 * rendered 400. Reports every `[a&]` token whose utility is a font-weight.
 */
function anchorWeightHits(src: string): string[] {
  return (stripComments(src).match(/[^\s'"`]*\[a&\][^\s'"`]*/g) ?? []).filter(
    (t) =>
      splitVariants(t).variants.includes('[a&]') && splitVariants(t).utility.startsWith('font-')
  )
}

describe('S5 legacy control classes', () => {
  const files = walk('src').map((f) => ({ file: rel(f), src: readFileSync(f, 'utf8') }))

  it('R1: no legacy height or radius on Button/Input/SelectTrigger', () => {
    const bad = files.flatMap((f) => primitiveHits(f.src).map((t) => `${f.file}: ${t}`))
    expect(bad).toEqual([])
  })

  it('R2: no legacy radius on raw button/input/textarea/select', () => {
    const bad = files.flatMap((f) => rawControlHits(f.file, f.src).map((t) => `${f.file}: ${t}`))
    expect(bad).toEqual([])
  })

  it('R2 allowlist is not stale', () => {
    for (const file of R2_FILES.keys()) {
      const src = readFileSync(join(process.cwd(), file), 'utf8')
      expect(tagsOf(src, ['button']).some((t) => /(?<![\w:-])rounded-md(?![\w-])/.test(t))).toBe(
        true
      )
      // The same reason covers its Link CTA (R5): without the exemption it would be reported.
      expect(anchorCtaHits('', src).length).toBeGreaterThan(0)
    }
  })

  it('R6: interactive elements carry only a role radius', () => {
    const bad = files.flatMap((f) => roleRadiusHits(f.file, f.src).map((t) => `${f.file}: ${t}`))
    expect(bad).toEqual([])
  })

  it('R6 allowlist entries have a reason, match their file and are not stale', () => {
    expect(R6_ALLOW).toHaveLength(4)
    for (const a of R6_ALLOW) {
      expect(a.reason.length).toBeGreaterThan(0)
      const src = readFileSync(join(process.cwd(), a.file), 'utf8')
      expect(src).toContain(a.match)
      expect(roleRadiusHits(a.file, src, []).length, a.file).toBeGreaterThan(0)
    }
  })

  it('R5: CTA-shaped a/Link carry a control height and no legacy radius', () => {
    const bad = files.flatMap((f) => anchorCtaHits(f.file, f.src).map((t) => `${f.file}: ${t}`))
    expect(bad).toEqual([])
  })

  it('R5 checks every blog pagination link through paginationLinkClass, numbered ones included', () => {
    const src = readFileSync(join(process.cwd(), 'src/app/blog/_components/blog-list.tsx'), 'utf8')
    const links = tagsOf(src, CTA_TAGS).filter((t) =>
      /\bpaginationLinkClass\(/.test(jsxAttributes(t).get('className') ?? '')
    )
    // Previous, the numbered link (aria-current) and Next all take their classes from
    // paginationLinkClass (src/lib/blog-pagination.ts), whose PAGE_LINK calls controlVariants.
    expect(links).toHaveLength(3)
    expect(links.filter((t) => jsxAttributes(t).has('aria-current'))).toHaveLength(1)
    const helper = readFileSync(join(process.cwd(), 'src/lib/blog-pagination.ts'), 'utf8')
    expect(classConsts(helper).get('PAGE_LINK')?.sized).toBe(true)
    for (const kind of ['step', 'page', 'current'] as const) {
      const classes = paginationLinkClass(kind)
      expect(isAnchorCta(classes.split(' ')), kind).toBe(true)
      expect(classes.split(' '), kind).toContain('h-control-md')
      // No aria-current on the probe: it would exempt a literal className from R5.
      const probe = `<Link className="${classes}" href="/x">2</Link>`
      expect(anchorCtaHits('src/components/x.tsx', probe), kind).toEqual([])
    }
  })

  it('R5 still reads both navbar "Let\'s Talk" CTAs (aria-current exempts only nav links)', () => {
    const navbar = readFileSync(join(process.cwd(), 'src/components/layout/navbar.tsx'), 'utf8')
    const links = tagsOf(navbar, CTA_TAGS)
    const ctas = links.filter(
      (t) => !jsxAttributes(t).has('aria-current') && isAnchorCta(allClassTokens(t))
    )
    expect(ctas.map((t) => jsxAttributes(t).get('data-track-location'))).toEqual([
      '"nav"',
      '"nav-mobile"',
    ])
    expect(links.filter((t) => jsxAttributes(t).has('aria-current'))).toHaveLength(2)
  })

  it('R-weight: button.tsx and badge.tsx carry no [a&] font-weight token', () => {
    for (const f of ['src/components/ui/button.tsx', 'src/components/ui/badge.tsx']) {
      expect(anchorWeightHits(readFileSync(join(process.cwd(), f), 'utf8'))).toEqual([])
    }
  })

  it('R-weight: control.ts no longer warns about [a&]:font-normal', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/ui/control.ts'), 'utf8')
    expect(src).not.toContain('[a&]:font-normal')
  })

  it('R3: min-h-[44px] and h-14 only at allowlisted sites', () => {
    const bad = files.flatMap((f) => sizeTokenHits(f.file, f.src).map((t) => `${f.file}: ${t}`))
    expect(bad).toEqual([])
  })

  it('R3 allowlist entries have a reason and still match their file', () => {
    expect(R3_ALLOW).toHaveLength(3)
    for (const a of R3_ALLOW) {
      expect(a.reason.length).toBeGreaterThan(0)
      expect(readFileSync(join(process.cwd(), a.file), 'utf8')).toContain(a.match)
    }
  })

  it.each([
    'src/components/contact/contact-form.tsx',
    'src/app/tools/pipeline-coverage-calculator/_components/pipeline-coverage-calculator.tsx',
    'src/app/blog/_components/blog-list.tsx',
    'src/app/blog/_components/blog-tag-filter.tsx',
    'src/components/layout/navbar.tsx',
    'src/components/tools/tool-card.tsx',
    'src/components/projects/case-study-footer.tsx',
    'src/app/resume/resume-viewer.tsx',
  ])('R4: %s uses controlVariants', (file) => {
    const src = readFileSync(join(process.cwd(), file), 'utf8')
    expect(src).toMatch(/from '@\/components\/ui\/control'/)
    expect(src).toContain('controlVariants(')
  })
})

describe('S6 seeded negatives', () => {
  const planted = 'src/components/planted.tsx'

  it.each(["'text-sm font-medium [a&]:font-normal'", "'text-sm [a&]:hover:font-semibold'"])(
    'R-weight reports %s',
    (src) => {
      expect(anchorWeightHits(src).length).toBeGreaterThan(0)
    }
  )

  it.each(["'[a&]:hover:bg-primary-hover'", "'font-medium [a&]:hover:text-white'"])(
    'R-weight passes %s',
    (src) => {
      expect(anchorWeightHits(src)).toEqual([])
    }
  )

  it.each([
    '<Button className="h-12 px-8">x</Button>',
    '<Input className="rounded-xl" />',
    '<SelectTrigger className={cn("min-h-9", a)} />',
    // REVIEW-4 WR-01: a class in the last string of a template interpolation.
    `<Button className={\`px-4 \${a ? 'w-full' : 'h-12'}\${b ? ' gap-2' : ''}\`}>x</Button>`,
  ])('R1 reports %s', (src) => {
    expect(primitiveHits(src).length).toBeGreaterThan(0)
  })

  it.each([
    '<button className="py-4 rounded-xl">x</button>',
    '<textarea className="rounded-lg" />',
    '<input className={cn("px-2", "rounded-md")} />',
    // REVIEW-4 WR-01: the R2 regression probe, and a radius beside a second interpolation.
    `<button className={\`px-4 \${big ? 'h-12' : 'rounded-xl'}\`}>x</button>`,
    `<button className={\`px-4 \${a ? 'p-2' : 'rounded-lg'}\${b ? ' w-full' : ''}\`}>x</button>`,
  ])('R2 reports %s', (src) => {
    expect(rawControlHits(planted, src).length).toBeGreaterThan(0)
  })

  it.each(['<a className="h-14 px-8">x</a>', '<a className="min-h-[44px]">x</a>'])(
    'R3 reports %s',
    (src) => {
      expect(sizeTokenHits(planted, src).length).toBeGreaterThan(0)
    }
  )

  it.each([
    ['<Button className="px-8 w-full">x</Button>', primitiveHits],
    ['<Button className="h-control-lg print:rounded-none">x</Button>', primitiveHits],
  ])('R1 passes %s', (src, fn) => {
    expect(fn(src)).toEqual([])
  })

  it.each([
    [
      'filled anchor on padding with a legacy radius',
      '<a className="inline-flex px-6 py-3 bg-primary text-primary-foreground rounded-xl">x</a>',
    ],
    [
      'bordered Link without a height',
      '<Link className="border border-border px-4 py-2" href="/x">x</Link>',
    ],
    [
      'copper accent anchor on padding with a legacy radius',
      '<a className="inline-flex px-6 py-3 bg-accent text-white rounded-xl">x</a>',
    ],
    [
      'secondary-filled Link without a height',
      '<Link className="bg-secondary text-white px-4 py-2" href="/x">x</Link>',
    ],
    [
      'foreground-filled anchor with a legacy radius',
      "<a className={cn(controlVariants({ size: 'md' }), 'bg-foreground px-4 rounded-lg')}>x</a>",
    ],
    ['destructive-filled anchor on a raw height', '<a className="h-10 bg-destructive px-4">x</a>'],
    [
      'bordered button shape with px and py',
      '<a className="border-2 border-primary px-6 py-3 rounded-md">x</a>',
    ],
    ['filled anchor on a raw height', '<a className="h-12 bg-primary px-8">x</a>'],
    ['filled anchor on min-h-11', '<a className="min-h-11 bg-primary px-8">x</a>'],
    [
      'mapped Link restating a radius',
      "<Link className={cn(controlVariants({ size: 'lg' }), 'bg-primary px-6 rounded-lg')} href=\"/x\">x</Link>",
    ],
    [
      'mapped anchor with a breakpoint radius',
      "<a className={cn(controlVariants({ size: 'lg' }), 'bg-primary px-6 md:rounded-xl')}>x</a>",
    ],
    // REVIEW-3 WR-02: any visible fill with horizontal padding is a CTA, not six names.
    ...[
      'bg-primary/90',
      'bg-warning',
      'bg-growth',
      'bg-revenue',
      'bg-primary-hover',
      'bg-secondary-hover',
      'bg-linear-to-r from-primary to-accent',
      'bg-(--color-primary)',
      'bg-gradient-to-r from-primary to-accent',
      'bg-radial from-primary to-accent',
      'bg-conic from-primary to-accent',
      'bg-[var(--color-primary)]',
      'bg-primary/[0.9]',
      'bg-primary/[90%]',
      'bg-primary/(--alpha)',
      'bg-primary/40',
      'md:bg-primary/90',
      // A muted fill is still a fill (iteration 2 passed this as a callout).
      'bg-muted',
    ].map((fill) => [
      `${fill} anchor with a legacy radius`,
      `<a className="inline-flex px-6 py-3 ${fill} text-white rounded-xl">x</a>`,
    ]),
    ['muted callout anchor', '<a className="bg-muted px-3 py-1 rounded-md">callout</a>'],
    [
      'filled anchor on logical padding',
      '<a className="ps-6 pe-6 py-3 bg-warning rounded-lg">x</a>',
    ],
    ['filled anchor on p-*', '<Link className="p-4 bg-growth text-white" href="/x">x</Link>'],
    ['bordered anchor on ps-*', '<a className="border ps-4 py-2 rounded-md">x</a>'],
    // REVIEW-4 WR-01: the legacy radius is the last class of a template interpolation.
    [
      'filled anchor with a radius in a template ternary',
      `<a className={\`px-6 py-3 bg-primary h-control-md \${big ? 'text-lg' : 'rounded-xl'}\`}>x</a>`,
    ],
    // REVIEW-4 WR-03: the aria-current exemption does not reach a CTA without it.
    [
      'nav CTA shape without a control height',
      '<Link className="hidden md:inline-flex bg-primary text-primary-foreground px-4 rounded-lg" href="/contact">Let\'s Talk</Link>',
    ],
    [
      'muted anchor with a legacy radius and no aria-current',
      '<Link className="px-6 bg-muted rounded-xl" href="/x">x</Link>',
    ],
    // Follow-up: aria-current does not exempt an anchor drawn from the control map.
    [
      'aria-current pagination link on PAGE_LINK with a legacy radius',
      `const PAGE_LINK = cn(controlVariants({ size: 'md' }), 'inline-flex px-3 border')\n<Link aria-current="page" className={\`\${PAGE_LINK} bg-primary/20 rounded-lg\`} href="/x">2</Link>`,
    ],
    [
      'aria-current anchor calling controlVariants with a raw height',
      "<a aria-current={cur} className={cn(controlVariants({ size: 'sm' }), 'bg-primary px-3 h-10')}>1</a>",
    ],
    // REVIEW-4 IN-04: a class list held in a module-level const, and a gradient image.
    [
      'module-level const class list without a height',
      "const LINK = 'px-6 py-3 bg-primary text-white rounded-xl'\n<a className={LINK}>x</a>",
    ],
    [
      'module-level cn() const interpolated into a template',
      `const LINK = cn('inline-flex px-4', 'border')\n<Link className={\`\${LINK} rounded-lg\`} href="/x">x</Link>`,
    ],
    [
      'gradient written as an image',
      '<a className="px-6 py-3 bg-[image:linear-gradient(to_right,red,blue)] rounded-xl">x</a>',
    ],
  ])('R5 reports %s', (_name, src) => {
    expect(anchorCtaHits(planted, src).length).toBeGreaterThan(0)
  })

  it.each([
    "<Link className={cn(controlVariants({ size: 'lg', fit: 'min' }), 'bg-primary px-5')} href=\"/x\">x</Link>",
    '<a className="h-control-md min-w-10 bg-primary px-3 rounded-control">1</a>',
    '<Link className="text-link hover:underline" href="/x">x</Link>',
    '<a className="bg-primary/10 px-3 py-1 rounded-full">tag</a>',
    '<a className="bg-accent/10 text-accent-text px-3 py-1 rounded-full">tag</a>',
    '<Link className="px-4 hover:bg-accent hover:text-white" href="/x">x</Link>',
    '<a className="px-4 hover:bg-primary hover:text-white">x</a>',
    '<a className="bg-muted/30 px-3 py-1 rounded-md">callout</a>',
    '<a className="bg-primary/[0.1] bg-accent/[10%] bg-primary/39 px-3 rounded-full">tag</a>',
    '<a className="bg-transparent bg-none bg-inherit px-4 rounded-lg">x</a>',
    '<a className="bg-cover bg-center bg-no-repeat bg-clip-text bg-size-[auto_100%] px-4 rounded-lg">x</a>',
    '<a className="px-4 hover:bg-warning focus-visible:bg-primary rounded-lg">x</a>',
    '<a className="bg-primary/0 px-4 rounded-lg">x</a>',
    '<a className="flex gap-4 p-4 bg-muted/30 border border-border rounded-xl">row</a>',
    '<a className="border-b border-border pb-2">x</a>',
    // REVIEW-4 WR-03: navbar link shapes with an active fill at or above the 40% line.
    `<Link href="/x" aria-current={current} className={\`relative text-sm px-2 lg:text-base lg:px-4 py-2 rounded-control \${isActive ? 'text-primary bg-muted' : 'text-muted-foreground hover:bg-muted'}\`}>x</Link>`,
    `<Link href="/x" aria-current={current} className={\`w-full text-left px-4 py-3 rounded-control text-base min-h-[44px] flex items-center \${current ? 'text-primary bg-primary/40' : 'hover:bg-muted'}\`}>x</Link>`,
    '<a href="/x" aria-current="page" className="px-4 py-2 bg-primary rounded-control">x</a>',
    // Follow-up: a numbered pagination link (aria-current + PAGE_LINK) is checked and passes.
    `const PAGE_LINK = cn(controlVariants({ size: 'md' }), 'inline-flex px-3 border text-sm')\n<Link aria-current={item === page ? 'page' : undefined} className={\`\${PAGE_LINK} \${item === page ? 'border-primary/30 bg-primary/20 text-primary' : 'border-border'}\`} href="/x">2</Link>`,
    // REVIEW-4 IN-04: image backgrounds are not fills; a mapped const is a control height.
    '<a className="px-4 py-2 bg-[url(/a.png)] bg-cover">x</a>',
    '<a className="px-4 py-2 bg-[image:url(/a.png)] bg-(image:--hero)">x</a>',
    `const PAGE_LINK = cn(\n  controlVariants({ size: 'md' }),\n  'inline-flex px-3 border text-sm'\n)\n<Link className={\`\${PAGE_LINK} bg-primary text-white\`} href="/x">Next</Link>`,
    "const LINK = controlVariants({ size: 'lg' })\n<a className={cn(LINK, 'bg-primary px-6')}>x</a>",
  ])('R5 passes %s', (src) => {
    expect(anchorCtaHits(planted, src)).toEqual([])
  })

  it.each([
    '<Link href="/x" aria-current={c} className="relative text-sm px-2 lg:text-base lg:px-4 transition-colors duration-300 ease-out py-2 rounded-lg">x</Link>',
    '<button className="w-full text-left px-4 py-3 rounded-lg transition-colors duration-300 ease-out text-base min-h-[44px] flex items-center">x</button>',
    '<a href="#main-content" className="sr-only focus:not-sr-only focus:rounded-lg">x</a>',
    '<a className="inline-flex min-w-[44px] min-h-[44px] rounded-lg">x</a>',
    '<Button className="rounded-xl">x</Button>',
    '<button className="rounded-t-md">x</button>',
    '<Link className="rounded" href="/x">x</Link>',
    '<a className="flex items-center gap-4 p-4 bg-muted/30 rounded-xl border border-border">x</a>',
  ])('R6 reports %s', (src) => {
    // The contact-tile shape is allowlisted only in its own files, never here.
    expect(roleRadiusHits(planted, src).length).toBeGreaterThan(0)
  })

  it('R6 allowlist exempts a tag only in its own file', () => {
    const tile =
      '<a className="flex items-center gap-4 p-4 bg-muted/30 rounded-xl border border-border">x</a>'
    expect(roleRadiusHits('src/components/contact/contact-info.tsx', tile)).toEqual([])
    expect(roleRadiusHits('src/components/contact/contact-form.tsx', tile).length).toBeGreaterThan(
      0
    )
  })

  it.each([
    '<a className="rounded-control">x</a>',
    '<Link className="rounded-card" href="/x">x</Link>',
    '<button className="rounded-full">x</button>',
    '<Button className="rounded-none">x</Button>',
    '<a className="print:rounded-lg">x</a>',
    '<a className="*:rounded-lg">x</a>',
    '<div className="rounded-xl">x</div>',
  ])('R6 passes %s', (src) => {
    expect(roleRadiusHits(planted, src)).toEqual([])
  })

  it('R2 passes pills, the control radius and print variants', () => {
    expect(rawControlHits(planted, '<button className="rounded-full p-2">x</button>')).toEqual([])
    expect(rawControlHits(planted, '<input className="rounded-control" />')).toEqual([])
    expect(rawControlHits(planted, '<button className="print:rounded-lg">x</button>')).toEqual([])
  })

  it.each([
    ['<Button className="h-control-lg md:rounded-lg">x</Button>', primitiveHits],
    ['<Input className="sm:h-12" />', primitiveHits],
    ['<SelectTrigger className="hover:rounded-xl" />', primitiveHits],
  ])('R1 reports a variant-prefixed override: %s', (src, fn) => {
    expect(fn(src).length).toBeGreaterThan(0)
  })

  it.each([
    '<button className="md:rounded-lg">x</button>',
    '<textarea className="focus:rounded-xl" />',
    '<input className={cn("px-2", "lg:hover:rounded-md")} />',
  ])('R2 reports a variant-prefixed radius: %s', (src) => {
    expect(rawControlHits(planted, src).length).toBeGreaterThan(0)
  })

  it('splitVariants splits at top-level colons only', () => {
    expect(splitVariants('md:hover:text-xl')).toEqual({
      variants: ['md', 'hover'],
      utility: 'text-xl',
    })
    expect(splitVariants('[&_svg]:size-4')).toEqual({ variants: ['[&_svg]'], utility: 'size-4' })
    expect(splitVariants('print:text-sm!')).toEqual({ variants: ['print'], utility: 'text-sm' })
    expect(screenTokens(['print:text-xl', 'md:text-xl', 'mb-2'])).toEqual(['text-xl', 'mb-2'])
  })

  it('targetsOtherBox: child and pseudo-element variants only', () => {
    for (const v of [
      '[&_svg]',
      '[&>li]',
      '[&+p]',
      '[&~span]',
      '[&::after]',
      '[&:hover_svg]',
      '*',
      '**',
      'file',
      'placeholder',
      'before',
      'after',
      'marker',
      'selection',
      'first-letter',
      'first-line',
      'backdrop',
    ]) {
      expect(targetsOtherBox(v), v).toBe(true)
    }
    for (const v of [
      'md',
      'hover',
      'print',
      'group-hover',
      '[&:hover]',
      '[.dark_&]',
      'has-[svg]',
      'has-[>svg]',
      '[&:has(>svg)]',
      '[&:not(_x)]',
      '[@media(min-width:40rem)]',
      // REVIEW-3 IN-01: combinator characters inside an attribute selector or a quoted
      // value, and a selector list with one own-box branch.
      '[&[data-x=a_b]]',
      '[&[data-a~=b]]',
      "[&[data-x='a+b']]",
      '[&[data-x="a>b"]]',
      '[&:hover,&_svg]',
      '[&_svg,&.active]',
    ]) {
      expect(targetsOtherBox(v), v).toBe(false)
    }
    for (const v of ['[&[data-x=a]_svg]', "[&[data-x='a_b']>li]", '[&_svg,&>li]']) {
      expect(targetsOtherBox(v), v).toBe(true)
    }
  })

  it.each([
    '<Button className="[&[data-x=a_b]]:h-12">x</Button>',
    '<Button className="[&[data-a~=b]]:rounded-xl">x</Button>',
    `<Button className="[&[data-x='a+b']]:h-12">x</Button>`,
    '<Button className="[&:hover,&_svg]:rounded-xl">x</Button>',
  ])('R1 reports an own-box override behind an attribute or list selector: %s', (src) => {
    expect(primitiveHits(src).length).toBeGreaterThan(0)
  })

  // IN-01: a child or pseudo-element utility is not the control's or heading's own style.
  it.each([
    ['<Button className="[&_svg]:h-4 [&>svg]:rounded-sm">x</Button>', primitiveHits],
    ['<Input className="file:rounded-md file:h-8 placeholder:text-sm" />', primitiveHits],
    ['<SelectTrigger className="*:rounded-lg before:h-2" />', primitiveHits],
  ])('R1 passes other-box variants: %s', (src, fn) => {
    expect(fn(src)).toEqual([])
  })

  it.each([
    '<input className="file:rounded-md placeholder:text-sm" />',
    '<button className="[&_svg]:h-4 after:rounded-full">x</button>',
    '<textarea className="placeholder:rounded-lg" />',
  ])('R2 passes other-box variants: %s', (src) => {
    expect(rawControlHits(planted, src)).toEqual([])
  })

  it('an other-box token does not hide an own-box override beside it', () => {
    expect(primitiveHits('<Button className="[&_svg]:h-4 md:h-12">x</Button>')).toEqual(['h-12'])
    expect(rawControlHits(planted, '<input className="file:rounded-md md:rounded-lg" />')).toEqual([
      'rounded-lg',
    ])
  })
})

/*
 * SCALE-01 / D-04 heading scale. Every h1 is the base rule (fluid 32px at 320 to 42px from 640 via
 * --h1-font-size, 600, 1.25, Playfair, text-wrap: balance); section h2 = base h2 26.25/500; card/panel title = look-h3
 * 17.5/500 at either level; subsection h3 = base h3; prose h2/h3/h4 inside
 * .blog-content 26.25/21/17.5; eyebrow h4 and look-h4; ChartHeader 15.75/600 Spline;
 * footer chrome keeps its own small caps heading. Headings never carry a size or
 * weight of their own except at the allowlisted chrome sites below.
 */
const HEADING_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const
const TYPE_TOKEN =
  /^(?:text-(?:xs|sm|base|lg|xl|[2-9]xl)|text-\[.*\]|text-\(length:.*\)|font-(?:thin|light|normal|medium|semibold|bold|extrabold|black)|leading-.*)$/
const LEGACY_TOKEN = /^(?:typography-.*|heading-page)$/
const FONT_STYLE = /\b(?:fontSize|fontWeight|lineHeight|fontFamily)\b/

/** H1 files allowed to override the base rule, with the reason. */
const H1_ALLOW = new Map([
  [
    'src/app/global-error.tsx',
    'standalone <html> replacing the root layout; does not import globals.css',
  ],
])
/** h2/h3 files allowed a size/weight override (D-04 unchanged chrome), with the reason. */
const H23_ALLOW = new Map([
  ['src/components/layout/footer.tsx', 'footer chrome: small uppercase column heading'],
  ['src/components/ui/chart-container.tsx', 'ChartHeader: 15.75/600 Spline chart title'],
])

function headingTags(src: string, names: readonly string[]): string[] {
  const code = stripComments(src)
  return names.flatMap((n) => openingTags(code, n))
}

/** Every class token (prefixed ones included) of a tag's className. */
function allClassTokens(tag: string): string[] {
  const value = jsxAttributes(tag).get('className')
  if (!value) return []
  return classRegions(`className=${value}`).flatMap((r) => classTokenList(r.literals))
}

/** H1: size/weight/leading/legacy token or inline font style on an <h1>. */
function h1Hits(file: string, src: string): string[] {
  if (H1_ALLOW.has(file)) return []
  return headingTags(src, ['h1']).flatMap((tag) => {
    const hits = screenTokens(allClassTokens(tag)).filter(
      (t) => TYPE_TOKEN.test(t) || LEGACY_TOKEN.test(t)
    )
    const style = jsxAttributes(tag).get('style')
    if (style && FONT_STYLE.test(style)) hits.push(`style:${style}`)
    return hits
  })
}

/** typography-* / heading-page on any h1-h6. */
function legacyHeadingHits(src: string): string[] {
  return headingTags(src, HEADING_TAGS).flatMap((tag) =>
    screenTokens(allClassTokens(tag)).filter((t) => LEGACY_TOKEN.test(t))
  )
}

/** h2/h3 (and the ChartHeader `Heading` alias) size/weight overrides outside the allowlist. */
function h23Hits(file: string, src: string): string[] {
  if (H23_ALLOW.has(file)) return []
  return headingTags(src, ['h2', 'h3', 'Heading']).flatMap((tag) =>
    screenTokens(allClassTokens(tag)).filter((t) => TYPE_TOKEN.test(t))
  )
}

const DELETED_SELECTORS =
  /(?:^|[\s,])\.(?:heading-page|text-body(?:-lg|-sm)?|typography-h[1-4])(?![\w-])/
const DELETED_UTILITY = /@utility\s+(?:typography-h[1-4]|hero-title)\b/

/** H-CSS problems in a globals.css source. */
function headingCssProblems(css: string): string[] {
  const clean = stripCssComments(css)
  const problems: string[] = []
  const rules = parseRules(clean)
  const h1Rules = rules.filter((r) => r.selector.split(',').some((s) => s.trim() === 'h1'))
  const sizing = h1Rules.filter((r) => /(?:^|[;\s])font-size\s*:/.test(r.body))
  if (sizing.length !== 1) problems.push(`expected one h1 font-size rule, found ${sizing.length}`)
  else if (!sizing[0]!.parents.includes('@layer base')) problems.push('h1 rule not in @layer base')
  else if (!/(?:^|[;\s])font-size\s*:\s*var\(--h1-font-size\)/.test(sizing[0]!.body))
    problems.push('base h1 font-size is not var(--h1-font-size)')
  if (!sizing.some((r) => /text-wrap\s*:\s*balance/.test(r.body)))
    problems.push('base h1 lacks text-wrap: balance')
  for (const r of rules) {
    if (DELETED_SELECTORS.test(r.selector)) problems.push(`deleted selector ${r.selector}`)
  }
  const deletedUtility = clean.match(DELETED_UTILITY)
  if (deletedUtility) problems.push(`deleted ${deletedUtility[0]}`)
  return problems
}

describe('H1 one definition', () => {
  const files = walk('src').map((f) => ({ file: rel(f), src: readFileSync(f, 'utf8') }))

  it('no <h1> overrides size, weight, leading or style', () => {
    const bad = files.flatMap((f) => h1Hits(f.file, f.src).map((t) => `${f.file}: ${t}`))
    expect(bad).toEqual([])
  })

  it('every H1 allowlist entry has a reason and still overrides', () => {
    for (const [file, reason] of H1_ALLOW) {
      expect(reason.length).toBeGreaterThan(0)
      const src = readFileSync(join(process.cwd(), file), 'utf8')
      expect(h1Hits('', src).length).toBeGreaterThan(0)
    }
  })

  it('seeded negatives are reported', () => {
    for (const src of [
      '<h1 className="text-5xl">x</h1>',
      '<h1 className="font-bold mb-2">x</h1>',
      "<h1 style={{ fontSize: '2rem' }}>x</h1>",
      '<h1 className="heading-page">x</h1>',
      '<h1 className="typography-h3 mb-4">x</h1>',
      '<h1 className="md:text-6xl">x</h1>',
      '<h1 className="text-balance lg:leading-tight">x</h1>',
      '<h1 className="sm:hover:font-bold">x</h1>',
    ]) {
      expect(h1Hits('src/planted.tsx', src).length, src).toBeGreaterThan(0)
    }
  })

  it('clean H1s pass', () => {
    for (const src of [
      '<h1 className="print:text-4xl mb-2">x</h1>',
      '<h1 className="after:text-xs [&_span]:font-bold placeholder:text-sm">x</h1>',
      "<h1 style={{ animationDelay: '80ms' }}>x</h1>",
    ]) {
      expect(h1Hits('src/planted.tsx', src), src).toEqual([])
    }
  })
})

describe('H-CSS legacy classes gone', () => {
  it('globals.css has one base h1 with balance and no deleted class', () => {
    expect(headingCssProblems(CSS)).toEqual([])
  })

  it('seeded negatives are reported', () => {
    const base = '@layer base { h1 { font-size: var(--h1-font-size); text-wrap: balance; } }'
    expect(headingCssProblems(base)).toEqual([])
    expect(headingCssProblems(`${base} .heading-page{font-size:1px}`).length).toBeGreaterThan(0)
    expect(headingCssProblems(`${base} .typography-h2{font-size:1px}`).length).toBeGreaterThan(0)
    expect(
      headingCssProblems(`${base} @utility typography-h3 { color: red; }`).length
    ).toBeGreaterThan(0)
    expect(
      headingCssProblems('@layer base { h1 { font-size: var(--h1-font-size); } }').length
    ).toBeGreaterThan(0)
    expect(headingCssProblems(`${base} @utility hero-title { color: red; }`)).toEqual([
      'deleted @utility hero-title',
    ])
    expect(
      headingCssProblems('@layer base { h1 { font-size: 3rem; text-wrap: balance; } }')
    ).toEqual(['base h1 font-size is not var(--h1-font-size)'])
    expect(headingCssProblems(`${base} .x h1, h1 { font-size: 3px }`).length).toBeGreaterThan(0)
  })
})

describe('H2/H3 scale', () => {
  const files = walk('src').map((f) => ({ file: rel(f), src: readFileSync(f, 'utf8') }))

  it('no h1-h6 carries typography-* or heading-page', () => {
    const bad = files.flatMap((f) => legacyHeadingHits(f.src).map((t) => `${f.file}: ${t}`))
    expect(bad).toEqual([])
  })

  it('no h2/h3 overrides size or weight outside footer and ChartHeader', () => {
    const bad = files.flatMap((f) => h23Hits(f.file, f.src).map((t) => `${f.file}: ${t}`))
    expect(bad).toEqual([])
  })

  it('H2/H3 allowlist entries have a reason and still override', () => {
    for (const [file, reason] of H23_ALLOW) {
      expect(reason.length).toBeGreaterThan(0)
      const src = readFileSync(join(process.cwd(), file), 'utf8')
      expect(h23Hits('', src).length).toBeGreaterThan(0)
    }
  })

  it('seeded negatives are reported', () => {
    expect(legacyHeadingHits('<h3 className="typography-large mb-2">x</h3>')).toEqual([
      'typography-large',
    ])
    expect(h23Hits('src/planted.tsx', '<h2 className="text-lg font-semibold">x</h2>')).toEqual([
      'text-lg',
      'font-semibold',
    ])
    expect(h23Hits('src/planted.tsx', '<h3 className="md:text-xl mb-2">x</h3>')).toEqual([
      'text-xl',
    ])
    expect(h23Hits('src/planted.tsx', '<h2 className="lg:font-bold">x</h2>')).toEqual(['font-bold'])
    expect(h23Hits('src/planted.tsx', '<h2 className="hover:text-2xl">x</h2>')).toEqual([
      'text-2xl',
    ])
    expect(legacyHeadingHits('<h2 className="md:typography-h3">x</h2>')).toEqual(['typography-h3'])
  })

  it('clean headings pass', () => {
    expect(h23Hits('src/planted.tsx', '<h2 className="look-h3 mb-4">x</h2>')).toEqual([])
    expect(legacyHeadingHits('<h2 className="look-h3 mb-4">x</h2>')).toEqual([])
    expect(h23Hits('src/planted.tsx', '<h3 className="print:text-xl mb-2">x</h3>')).toEqual([])
    expect(
      h23Hits('src/planted.tsx', '<h2 className="after:text-xs [&>span]:font-semibold">x</h2>')
    ).toEqual([])
    expect(h23Hits('src/planted.tsx', '<h2 className="after:text-xs md:text-xl">x</h2>')).toEqual([
      'text-xl',
    ])
  })
})
