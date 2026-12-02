// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { axisStyles, chartCssVars, chartTints, segmentColors } from '@/lib/charts'
import { contrast, oklchToSrgb, readGlobalsCss, srgbMix, tokenSpec, type RGB } from './color-math'
import { jsxAttributes, openingTags, properties, rel, stripComments, walk } from './source-scan'

/**
 * G3: chart text stays legible. Part A holds every chart token to a contrast floor
 * (text 4.5:1, data-conveying graphics 3:1, WCAG 1.4.3 / 1.4.11). Part B scans chart
 * source so a series colour cannot reach a text position (Recharts derives cartesian and
 * polar axis tick text from `stroke`, legend text from the entry colour, tooltip item
 * text from the series colour, Pie string labels from the slice colour, and series /
 * LabelList labels from the entry fill unless a fill is given).
 */

const TEXT = [
  'text',
  'textStrong',
  'axis',
  'copperText',
  'mutedForeground',
  'popoverForeground',
  'cardForeground',
] as const
const GRAPHIC = [
  'chart1',
  'chart2',
  'chart3',
  'chart4',
  'revenue',
  'transactions',
  'commissions',
  'cac',
  'primary',
  'secondary',
  'success',
  'destructive',
  'warning',
  'copper',
  'positive',
  'negative',
  'neutral',
  'axisLine',
] as const
const SURFACE = ['background', 'card', 'popover'] as const
const DECORATIVE = new Map<string, string>([
  [
    'grid',
    'Dashed gridlines are decorative under WCAG 1.4.11: axis ticks and series carry the data. --color-border is 1.37:1 against the card by design (orchestrator resolution 1).',
  ],
  ['border', 'Tooltip container outline: the tooltip is identified by its text, not its edge.'],
])

const css = readGlobalsCss()
const SURFACE_TOKENS = ['--color-card', '--color-background', '--color-popover']

const TINT =
  /^color-mix\(in srgb, var\((--color-[a-z0-9-]+)\) (\d+(?:\.\d+)?)%, var\(--color-card\)\)$/

/** sRGB of a `var(--color-*)` token, or of a chartTints mix of one with the card. */
function rgbOf(value: string): RGB {
  const name = /^var\((--color-[a-z0-9-]+)\)$/.exec(value)?.[1]
  if (name) return oklchToSrgb(tokenSpec(css, name))
  const tint = TINT.exec(value)
  if (!tint) throw new Error(`not a colour token: ${value}`)
  return srgbMix(tokenSpec(css, tint[1]!), tokenSpec(css, '--color-card'), Number(tint[2]) / 100)
}

/** `name vs bg = ratio` for every var below `floor` against any of `backgrounds`. */
function floorViolations(
  vars: Record<string, string>,
  floor: number,
  backgrounds: string[]
): string[] {
  const out: string[] = []
  for (const [name, value] of Object.entries(vars)) {
    for (const bg of backgrounds) {
      const ratio = contrast(rgbOf(value), oklchToSrgb(tokenSpec(css, bg)))
      if (ratio < floor) out.push(`${name} vs ${bg} = ${ratio.toFixed(2)}`)
    }
  }
  return out
}

const pick = (keys: readonly string[]) =>
  Object.fromEntries(keys.map((k) => [k, chartCssVars[k as keyof typeof chartCssVars]]))

describe('chart token classification', () => {
  it('the four sets are disjoint and cover every chartCssVars key', () => {
    const all = [...TEXT, ...GRAPHIC, ...SURFACE, ...DECORATIVE.keys()]
    expect(new Set(all).size).toBe(all.length)
    expect([...all].sort()).toEqual(Object.keys(chartCssVars).sort())
  })

  it('the decorative exemption is exactly grid and border, each with a reason', () => {
    expect([...DECORATIVE.keys()].sort()).toEqual(['border', 'grid'])
    for (const reason of DECORATIVE.values()) expect(reason.length).toBeGreaterThan(20)
  })
})

describe('token contrast floors', () => {
  it('text tokens reach 4.5:1 on card, background and popover', () => {
    expect(floorViolations(pick(TEXT), 4.5, SURFACE_TOKENS)).toEqual([])
  })

  it('graphic tokens reach 3:1 on card and background', () => {
    expect(floorViolations(pick(GRAPHIC), 3, ['--color-card', '--color-background'])).toEqual([])
  })

  it('chartTints reach 3:1 on card and background', () => {
    expect(Object.keys(chartTints).length).toBeGreaterThan(0)
    expect(floorViolations(chartTints, 3, ['--color-card', '--color-background'])).toEqual([])
  })

  it('every segmentColors value is a graphic token value', () => {
    const graphic = new Set(GRAPHIC.map((k) => chartCssVars[k]))
    for (const [name, value] of Object.entries(segmentColors)) {
      expect(graphic.has(value), name).toBe(true)
    }
  })

  it('funnel fills carry white text at 4.5:1', () => {
    const white: RGB = [1, 1, 1]
    const fills = ['primary', 'secondary', 'destructive', 'chart4', 'chart3'] as const
    for (const key of fills) {
      expect(contrast(rgbOf(chartCssVars[key]), white), key).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('the floors catch a sub-floor token', () => {
    expect(floorViolations({ seeded: 'var(--color-input)' }, 4.5, ['--color-card'])).toHaveLength(1)
    expect(floorViolations({ seeded: 'var(--color-border)' }, 3, ['--color-card'])).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// Part B: text-position scan
// ---------------------------------------------------------------------------

const TEXT_OK = new RegExp(`^chartCssVars\\.(?:${TEXT.join('|')})$`)
const TEXT_TAGS = [
  'XAxis',
  'YAxis',
  'ChartXAxis',
  'ChartYAxis',
  'Legend',
  'Tooltip',
  'text',
  'tspan',
  'Label',
  'LabelList',
  'PolarAngleAxis',
  'PolarRadiusAxis',
]
/** Axes whose tick text Recharts fills with the axis `stroke` (unless `tick` sets a fill). */
const STROKE_TICK_AXES = new Set(['XAxis', 'YAxis', 'PolarAngleAxis', 'PolarRadiusAxis'])
const POLAR_AXES = ['PolarAngleAxis', 'PolarRadiusAxis']
/**
 * A `tick` value that is exactly one src/components/charts/polar-ticks.tsx renderer and
 * nothing else: the bare component (`{PolarWordTick}`), or one arrow that passes its own
 * parameter straight through (`{(p) => <PolarWordTick {...p} format={f} />}`, optionally
 * parenthesised). Extra attributes are plain `name={value}` pairs, never a paint or style
 * (the renderers paint their own text, held by the text-colour rule on <text>/<tspan>).
 */
const NEUTRAL_POLAR_TICK = new RegExp(
  [
    String.raw`^\{\s*(?:`,
    '(PolarWordTick|PolarRadiusTick)',
    String.raw`|\(\s*([A-Za-z_$][\w$]*)\s*\)\s*=>\s*\(?\s*<\s*(PolarWordTick|PolarRadiusTick)`,
    String.raw`\s+\{\s*\.\.\.\s*\2\s*\}`,
    String.raw`(?:\s+(?!(?:fill|color|stroke|style|className)\b)[A-Za-z_$][\w$]*=\{[^{}<>]*\})*`,
    String.raw`\s*\/>\s*\)?`,
    String.raw`)\s*\}$`,
  ].join('')
)
const POLAR_TICKS_MODULE = '@/components/charts/polar-ticks'

/**
 * True when `name` in `src` is the shared renderer: a value import of exactly that name,
 * unaliased, from polar-ticks (not `import type`, not `{ name as X }` or `{ X as name }`,
 * not type-only per specifier), and no declaration in the file rebinds it.
 */
function bindsSharedPolarTick(src: string, name: string): boolean {
  const imports = [...src.matchAll(/\bimport\s+(type\s+)?\{([^}]*)\}\s*from\s*(['"])([^'"]+)\3/g)]
  const imported = imports.some(
    (m) =>
      !m[1] &&
      m[4] === POLAR_TICKS_MODULE &&
      (m[2] ?? '')
        .split(',')
        .map((spec) => spec.trim())
        .includes(name)
  )
  if (!imported) return false
  const rebinds = [
    // function / class / var declarations
    new RegExp(String.raw`\b(?:function|class|const|let|var)\s+${name}\b`),
    // destructuring: const { a, ${name} } = …  /  const [ ${name} ] = …
    new RegExp(String.raw`\b(?:const|let|var)\s*[{[][^=;]*\b${name}\b[^=;]*[}\]]\s*=`),
    // any import that aliases to the name, or a default / namespace import of it
    new RegExp(String.raw`\bas\s+${name}\b|\bimport\s+${name}\b`),
    // a parameter: (…${name}…) => / function f(…${name}…) {
    new RegExp(String.raw`\([^()]*\b${name}\b[^()]*\)\s*(?:=>|\{)`),
  ]
  return !rebinds.some((re) => re.test(src))
}

/** The tick is exactly one shared polar-ticks renderer, bound to the shared module. */
function sharedPolarTick(tick: string, src: string): boolean {
  const m = NEUTRAL_POLAR_TICK.exec(tick)
  if (!m) return false
  const name = (m[1] ?? m[3]) as string
  return bindsSharedPolarTick(src, name)
}

/** Elements whose `label` prop draws text; without a fill it takes the entry (series) fill. */
const SERIES_LABEL_TAGS = [
  'Bar',
  'Line',
  'Area',
  'Scatter',
  'Radar',
  'RadialBar',
  'Funnel',
  'ReferenceLine',
  'ReferenceDot',
  'ReferenceArea',
]
const COLOUR_KEY = /\b(?:fill|color)\s*[=:]\s*\{?\s*("[^"]*"|'[^']*'|[^,}\s]+)/g

/** True when `value` sets a fill and every fill/colour in it is a text token. */
function neutralTextPaint(value: string): boolean {
  const colours = [...value.matchAll(COLOUR_KEY)].map((m) => m[1]!)
  return /\bfill\s*:/.test(value) && colours.every((c) => TEXT_OK.test(c))
}

/** Removes a `cursor={{ ... }}` attribute (a hover highlight, not text). */
function withoutCursor(tag: string): string {
  const start = tag.indexOf('cursor={{')
  if (start === -1) return tag
  let depth = 0
  for (let i = start + 'cursor='.length; i < tag.length; i++) {
    if (tag[i] === '{') depth++
    else if (tag[i] === '}' && --depth === 0) return tag.slice(0, start) + tag.slice(i + 1)
  }
  return tag
}

const brief = (tag: string) => tag.replace(/\s+/g, ' ').slice(0, 90)

/** Tooltip elements whose `content` replaces Recharts' default (neutral) tooltip markup. */
const CONTENT_TOOLTIPS = ['Tooltip', 'ChartTooltip', 'StandardTooltip']

/**
 * Source of a top-level `function Name` / `const Name =` / `let Name =` declaration: from
 * its start up to the next line that begins a new top-level statement (a line starting at
 * column 0 with anything but a closing bracket). Chart source is Biome-formatted, so a
 * top-level statement is exactly a line that starts at column 0.
 */
function declaration(src: string, name: string): string | null {
  const id = name.replace(/\$/g, '\\$')
  const start = new RegExp(
    `^(?:export\\s+)?(?:async\\s+)?(?:function\\s+${id}(?![\\w$])|(?:const|let)\\s+${id}(?![\\w$]))`,
    'm'
  ).exec(src)
  if (!start) return null
  const rest = src.slice(start.index)
  const next = /\n(?=[^\s)\]}])/.exec(rest)
  return next ? rest.slice(0, next.index) : rest
}

/** Comment-stripped source and repo-relative path of an `@/` or relative module imported by `file`. */
function importedModule(spec: string, file: string): { src: string; file: string } | null {
  if (!(spec.startsWith('@/') || spec.startsWith('.'))) return null
  const base = spec.startsWith('@/')
    ? join(process.cwd(), 'src', spec.slice(2))
    : resolve(dirname(join(process.cwd(), file)), spec)
  const target = [
    `${base}.tsx`,
    `${base}.ts`,
    join(base, 'index.tsx'),
    join(base, 'index.ts'),
  ].find((f) => existsSync(f))
  return target ? { src: stripComments(readFileSync(target, 'utf8')), file: rel(target) } : null
}

/** A declaration that only renames another component: `const Tip = OtherTip` / `= ns.Tip`. */
const ALIAS =
  /^(?:export\s+)?const\s+[\w$]+\s*(?::[^=\n]+)?=\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)[ \t]*(?:;|\n|$)/

/** A declaration a reference resolves to, with the module it is declared in. */
interface Found {
  body: string
  src: string
  file: string
}

/**
 * The declaration a reference path (`Name`, `renderTip`, `tips.revenue`, `ns.Member`)
 * names as `file` sees it: a top-level declaration in the file, else through its `@/` or
 * relative import (named, renamed with `as`, or a namespace import for a member path).
 */
function findDeclaration(path: string, src: string, file: string): Found | null {
  const [root, member] = path.split('.') as [string, string | undefined]
  const local = declaration(src, root)
  if (local) return { body: local, src, file }
  for (const m of src.matchAll(/\bimport\s+(?:type\s+)?([^'";]+?)\s+from\s*['"]([^'"]+)['"]/g)) {
    const clause = m[1]!
    const named = (/\{([^}]*)\}/.exec(clause)?.[1] ?? '').split(',').map((part) => {
      const [imported, as] = part
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)
      return { imported: (imported ?? '').trim(), local: (as ?? imported ?? '').trim() }
    })
    const hit = named.find((n) => n.local === root)
    const namespace = new RegExp(`\\*\\s*as\\s+${root.replace(/\$/g, '\\$')}(?![\\w$])`).test(
      clause
    )
    if (!hit && !(namespace && member)) continue
    const target = importedModule(m[2]!, file)
    const body = target ? declaration(target.src, hit ? hit.imported : member!) : null
    return target && body ? { body, ...target } : null
  }
  return null
}

/** How many aliases (`const Tip = Mid`, `const Mid = Base`) a reference is followed through. */
const MAX_ALIASES = 4

/**
 * The declarations a reference path resolves to, as `file` sees it (findDeclaration). A
 * declaration that is only an alias (`const Tip = OtherTip`) is followed to the
 * declaration it names, through at most MAX_ALIASES aliases, and every one is returned.
 * null when any link is not found, or the chain is longer (a cycle included).
 */
function referenceChain(path: string, src: string, file: string, aliases = 0): Found[] | null {
  const found = findDeclaration(path, src, file)
  if (!found) return null
  const alias = ALIAS.exec(found.body.trimStart())?.[1]
  if (!alias) return [found]
  if (aliases >= MAX_ALIASES) return null
  const target = referenceChain(alias, found.src, found.file, aliases + 1)
  return target === null ? null : [found, ...target]
}

/** Index of the `}` closing the `{` at `start` (strings skipped). */
function closingCurly(expr: string, start: number): number {
  let depth = 0
  let quote: string | null = null
  for (let i = start; i < expr.length; i++) {
    const ch = expr[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return i
  }
  return expr.length
}

/** Components Recharts or chart.tsx render with neutral text; an inline use need not resolve. */
const NEUTRAL_CONTENT = new Set(['ChartTooltipContent', 'DefaultTooltipContent'])
/** Keywords and literals: a `(` or `[` after one is not a call or an index. */
const KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'else',
  'export',
  'default',
  'extends',
  'as',
  'satisfies',
  'keyof',
  'true',
  'false',
  'null',
  'undefined',
  'this',
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'return',
  'typeof',
  'function',
  'await',
  'yield',
  'void',
  'delete',
  'new',
  'in',
  'of',
  'case',
  'super',
  'import',
])

/** The module `name` is imported from in `src` (default, namespace or named), else null. */
function importSpecifier(src: string, name: string): string | null {
  for (const m of src.matchAll(/\bimport\s+(?:type\s+)?([^'";]+?)\s+from\s*['"]([^'"]+)['"]/g)) {
    const clause = m[1]!
    const named = /\{([^}]*)\}/.exec(clause)?.[1] ?? ''
    const outside = clause.replace(/\{[^}]*\}/, '')
    const bare = outside.split(',').map((part) => part.trim().replace(/^\*\s*as\s+/, ''))
    const renamed = named.split(',').map((part) => {
      const [imported, local] = part
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)
      return (local ?? imported ?? '').trim()
    })
    if ([...bare, ...renamed].includes(name)) return m[2]!
  }
  return null
}

/**
 * True when `name` is imported from an installed package (`react`, `lucide-react`): its
 * markup is not chart code and cannot carry a series colour into tooltip text. A package
 * that is not installed does not count, so the reference stays unresolved.
 */
function fromPackage(src: string, name: string): boolean {
  const spec = importSpecifier(src, name)
  if (!spec || spec.startsWith('.') || spec.startsWith('@/')) return false
  const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!
  return existsSync(join(process.cwd(), 'node_modules', pkg, 'package.json'))
}

/**
 * Names `code` binds itself: parameters of every arrow and function in it (destructured
 * ones included), function names, and `const`/`let`/`var` declarations (destructuring
 * included). Over-collects type names in annotations, which are never renderers.
 */
function boundNames(code: string): Set<string> {
  const out = new Set<string>()
  const addAll = (text: string) => {
    for (const m of text.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)/g)) out.add(m[1]!)
  }
  for (const m of code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*=>/g)) out.add(m[1]!)
  for (const m of code.matchAll(/\)\s*(?::[^=;{}()]+)?=>/g)) {
    let depth = 0
    for (let j = m.index; j >= 0; j--) {
      if (code[j] === ')') depth++
      else if (code[j] === '(' && --depth === 0) {
        addAll(code.slice(j, m.index + 1))
        break
      }
    }
  }
  for (const m of code.matchAll(/\bfunction\b\s*([\w$]*)\s*\(/g)) {
    if (m[1]) out.add(m[1])
    const open = m.index + m[0].length - 1
    addAll(code.slice(open, closingBracket(code, open) + 1))
  }
  for (const m of code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) out.add(m[1]!)
  for (const m of code.matchAll(/\b(?:const|let|var)\s*([{[])/g)) {
    const open = m.index + m[0].length - 1
    addAll(code.slice(open, closingBracket(code, open) + 1))
  }
  for (const m of code.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g)) out.add(m[1]!)
  return out
}

/** Index of the bracket closing the `(`, `[` or `{` at `start` (strings skipped). */
function closingBracket(code: string, start: number): number {
  const open = code[start]!
  const close = open === '(' ? ')' : open === '[' ? ']' : '}'
  let depth = 0
  let quote: string | null = null
  for (let i = start; i < code.length; i++) {
    const ch = code[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === open) depth++
    else if (ch === close && --depth === 0) return i
  }
  return code.length - 1
}

/** An empty tooltip: `null`, `undefined`, `false` or nothing renders no markup at all. */
const EMPTY_CONTENT = /^(?:null|undefined|false|)$/

/** Index just past the `>` that ends the JSX tag opening at `start` (braces and strings skipped). */
function tagEnd(expr: string, start: number): number {
  let depth = 0
  let quote: string | null = null
  for (let i = start + 1; i < expr.length; i++) {
    const ch = expr[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '{') depth++
    else if (ch === '}') depth--
    else if (ch === '>' && depth === 0) return i + 1
  }
  return expr.length
}

/**
 * `[then, else]` of a top-level `cond ? a : b` (the else side may itself be one), or null.
 * JSX elements are skipped whole, so a `?` or `:` in their text is not an operator, and an
 * arrow function is not a ternary (its body is read as an inline function).
 */
function ternaryBranches(expr: string): [string, string] | null {
  let depth = 0
  let jsx = 0
  let quote: string | null = null
  let question = -1
  let nested = 0
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '<' && /[A-Za-z/>]/.test(expr[i + 1] ?? '')) {
      const end = tagEnd(expr, i)
      if (expr[i + 1] === '/') jsx--
      else if (expr[end - 2] !== '/') jsx++
      i = end - 1
      continue
    }
    if (jsx > 0) {
      if (ch === '{') i = closingCurly(expr, i)
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if ('([{'.includes(ch)) depth++
    else if (')]}'.includes(ch)) depth--
    else if (depth === 0 && ch === '=' && expr[i + 1] === '>') return null
    else if (depth === 0 && ch === '?') {
      if (expr[i + 1] === '.' || expr[i + 1] === '?' || expr[i - 1] === '?') continue
      if (question === -1) question = i
      else nested++
    } else if (depth === 0 && ch === ':' && question !== -1) {
      if (nested > 0) nested--
      else return [expr.slice(question + 1, i).trim(), expr.slice(i + 1).trim()]
    }
  }
  return null
}

/**
 * The source a `content=` tooltip renders. A reference (`{Name}`, `{renderTip}`,
 * `{tips.revenue}`, `{ui.Tip}`) must resolve through `referenceChain`; each branch of a
 * top-level ternary, and each operand of `??` / `||` (the last of `&&`), is read the same
 * way; anything else (an element, an inline function, intrinsic markup) is its own source
 * plus the source of every component it renders (`<Name …/>`), every function it calls
 * and every object it indexes (`tips[kind]`, each member of which is read), each of which
 * must resolve, except: the code's own parameters and locals (their code is part of it),
 * components and functions from an installed package (`Fragment` from react, a
 * lucide-react icon), JS globals called as functions (`encodeURIComponent`,
 * `new Map()`), and ChartTooltipContent / DefaultTooltipContent, whose markup is
 * neutral. Every resolved declaration that renders markup is read the same way in turn,
 * MAX_DEPTH components deep. `null`, `undefined` and `false` (a branch with no tooltip)
 * render nothing. null when anything it renders cannot be found, or nests deeper.
 */
function contentSource(
  value: string,
  src: string,
  file: string,
  missing: string[] = []
): string | null {
  return expressionSource(value.replace(/^\{\s*|\s*\}$/g, ''), src, file, missing)
}

/**
 * The content operands of a top-level `a ?? b` / `a || b` (every operand can be what
 * renders) and `cond && a` (only the last operand renders), or null when `expr` has no
 * top-level logical operator. JSX is skipped whole and an arrow function is not split.
 */
function logicalOperands(expr: string): string[] | null {
  const cuts: { at: number; op: string }[] = []
  let depth = 0
  let jsx = 0
  let quote: string | null = null
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '<' && /[A-Za-z/>]/.test(expr[i + 1] ?? '')) {
      const end = tagEnd(expr, i)
      if (expr[i + 1] === '/') jsx--
      else if (expr[end - 2] !== '/') jsx++
      i = end - 1
      continue
    }
    if (jsx > 0) {
      if (ch === '{') i = closingCurly(expr, i)
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if ('([{'.includes(ch)) depth++
    else if (')]}'.includes(ch)) depth--
    else if (depth === 0 && ch === '=' && expr[i + 1] === '>') return null
    else if (depth === 0 && /^(?:\?\?|\|\||&&)/.test(expr.slice(i, i + 2))) {
      cuts.push({ at: i, op: expr.slice(i, i + 2) })
      i++
    }
  }
  if (cuts.length === 0) return null
  // `??` and `||` bind looser than `&&`: split on them, then keep each part's last `&&` operand.
  const out: string[] = []
  let last = 0
  for (const { at } of [...cuts.filter((c) => c.op !== '&&'), { at: expr.length }]) {
    const part = expr.slice(last, at)
    const ands = cuts.filter((c) => c.op === '&&' && c.at >= last && c.at < at)
    out.push((ands.length > 0 ? part.slice(ands[ands.length - 1]!.at - last + 2) : part).trim())
    last = at + 2
  }
  return out
}

/** True when `code` (strings aside) holds JSX or calls createElement, so it renders markup. */
function rendersMarkup(code: string): boolean {
  const bare = code.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, '""')
  return /<\/[A-Za-z][\w$.]*\s*>|\/>|<>|\bcreateElement\s*\(/.test(bare)
}

/** The property values of a declaration that is an object literal (`const tips = { … }`), else null. */
function objectValues(body: string): string[] | null {
  const m = /^(?:export\s+)?(?:const|let)\s+[\w$]+\s*(?::[^=\n]+)?=\s*\{/.exec(body.trimStart())
  if (!m) return null
  const text = body.trimStart()
  const open = m[0].length - 1
  return [...properties(text.slice(open, closingBracket(text, open) + 1)).values()]
}

/**
 * True when a declaration renders markup, or is an object literal holding a component
 * (`const tips = { revenue: RevenueTip }`): a tooltip may render it, by key or computed.
 */
function holdsMarkup(found: Found): boolean {
  if (rendersMarkup(found.body)) return true
  return (objectValues(found.body) ?? []).some((v) => {
    if (!/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(v)) return false
    const target = referenceChain(v, found.src, found.file)?.at(-1)
    return !!target && rendersMarkup(target.body)
  })
}

/** How many components deep a tooltip is followed (Tip -> Row -> Swatch -> Icon). */
const MAX_DEPTH = 4

/** Where a walk through a tooltip's components is, and what it has seen and could not read. */
interface Walk {
  missing: string[]
  depth: number
  seen: ReadonlySet<string>
}

/** The joined parts, or null when any part is null. */
function joined(parts: (string | null)[]): string | null {
  return parts.some((p) => p === null) ? null : parts.join('\n')
}

/**
 * The source a tooltip content expression renders (see contentSource); every name it
 * could not resolve is pushed onto `walk.missing`.
 */
function expressionSource(
  expr: string,
  src: string,
  file: string,
  missing: string[],
  walk: Walk = { missing, depth: 0, seen: new Set() }
): string | null {
  let e = expr.trim()
  while (e.startsWith('(') && closingBracket(e, 0) === e.length - 1) e = e.slice(1, -1).trim()
  if (EMPTY_CONTENT.test(e)) return ''
  const branches = ternaryBranches(e)
  if (branches) return joined(branches.map((b) => expressionSource(b, src, file, missing, walk)))
  const operands = logicalOperands(e)
  if (operands) return joined(operands.map((o) => expressionSource(o, src, file, missing, walk)))
  if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(e)) {
    const chain = referenceChain(e, src, file)
    if (chain === null) {
      missing.push(e)
      return null
    }
    return followChain(e, chain, walk)
  }
  return markupSource(e, src, file, walk)
}

/**
 * A resolved reference: its chain's source plus everything its declaration renders,
 * followed component by component up to MAX_DEPTH (a visited set stops cycles). An object
 * of components is read value by value, each of which must resolve. ChartTooltipContent /
 * DefaultTooltipContent are read but not followed: their markup is neutral.
 */
function followChain(name: string, chain: Found[], walk: Walk): string | null {
  const last = chain[chain.length - 1]!
  const bodies = chain.map((f) => f.body)
  const key = `${last.file}@${last.src.indexOf(last.body)}`
  if (NEUTRAL_CONTENT.has(name.split('.').pop()!) || walk.seen.has(key)) return bodies.join('\n')
  if (!holdsMarkup(last)) return bodies.join('\n')
  if (walk.depth >= MAX_DEPTH) {
    walk.missing.push(`${name} (components nested more than ${MAX_DEPTH} deep)`)
    return null
  }
  const inner: Walk = {
    missing: walk.missing,
    depth: walk.depth + 1,
    seen: new Set([...walk.seen, key]),
  }
  const values = rendersMarkup(last.body) ? null : objectValues(last.body)
  const rendered = values
    ? joined([
        last.body,
        ...values.map((v) => expressionSource(v, last.src, last.file, walk.missing, inner)),
      ])
    : markupSource(last.body, last.src, last.file, inner)
  return rendered === null ? null : [...bodies.slice(0, -1), rendered].join('\n')
}

/**
 * Markup (an element, an inline function, a component body) plus the source of everything
 * it renders. Components it renders (`<Name …/>`), functions it calls and objects it
 * indexes (`tips[kind]`) must resolve, unless bound in the code itself, from an installed
 * package, a JS global called as a function, or neutral content. Any other identifier is
 * followed when it resolves to a declaration that renders markup (`createElement(TipB)`,
 * `const Row = TipRow`), and is otherwise not a renderer.
 */
function markupSource(e: string, src: string, file: string, walk: Walk): string | null {
  const code = e.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, '""')
  const bound = boundNames(code)
  const tags = [...code.matchAll(/<([A-Z][\w$]*(?:\.[A-Za-z_$][\w$]*)?)(?=[\s/>])/g)].map(
    (m) => m[1]!
  )
  const calls = [...code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g)]
    .map((m) => m[1]!)
    .filter((n) => !KEYWORDS.has(n))
  const indexed = [...code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?:\?\.\s*)?\[/g)].map(
    (m) => m[1]!
  )
  const free = [...code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)(?![\w$])/g)].map((m) => m[1]!)
  const required = new Set([...tags, ...calls, ...indexed])
  const bodies = [e]
  for (const name of new Set([...required, ...free])) {
    const root = name.split('.')[0]!
    // A parameter or local of the code is part of `e`, already scanned.
    if (bound.has(root) || KEYWORDS.has(root)) continue
    const chain = referenceChain(name, src, file)
    if (chain !== null) {
      const last = chain[chain.length - 1]!
      // A data const (a config map, rows) is not a renderer; only a called helper is read.
      if (!holdsMarkup(last) && !tags.includes(name) && !calls.includes(name)) continue
      const followed = followChain(name, chain, walk)
      if (followed === null) return null
      bodies.push(followed)
      continue
    }
    if (!required.has(name)) continue
    if (NEUTRAL_CONTENT.has(name.split('.').pop()!)) continue
    // Installed packages (react's Fragment, lucide-react icons); `React.*` is react's.
    if (fromPackage(src, root) || (root === 'React' && name !== root)) continue
    // A JS global used as a function or object (`encodeURIComponent`, `new Map(…)`).
    if (!tags.includes(name) && root in globalThis) continue
    walk.missing.push(name)
    return null
  }
  return bodies.join('\n')
}

/** The expression of every top-level `{...expr}` spread in an opening tag, in order. */
function tagSpreads(tag: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote: string | null = null
  for (let i = 0; i < tag.length; i++) {
    const ch = tag[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '{') {
      if (depth === 0 && tag.startsWith('{...', i)) {
        const end = closingCurly(tag, i)
        if (end >= tag.length) break
        out.push(tag.slice(i + 4, end).trim())
        i = end
        continue
      }
      depth++
    } else if (ch === '}') depth--
  }
  return out
}

/**
 * Spreads on an axis can carry its stroke (the tick text fill), so each one must be
 * readable: the shared `axisStyles` (its stroke is pinned to `chartCssVars.axis` below),
 * a rest parameter of a wrapper typed without paints (`...props` in lazy-charts), or a
 * conditional object literal (`(angle && { angle })`) naming no paint key.
 */
const AXIS_PAINT_KEY = /\b(?:stroke|fill|color|tick|style)\b/
function axisSpreadProblems(tag: string, src: string): string[] {
  return tagSpreads(tag).filter((e) => {
    if (e === 'axisStyles') return false
    if (/^[A-Za-z_$][\w$]*$/.test(e)) {
      return !new RegExp(`\\.\\.\\.${e.replace(/\$/g, '\\$')}\\s*\\}\\s*[:)]`).test(src)
    }
    const literal = /^\(\s*[\w$.]+\s*&&\s*\{([^{}]*)\}\s*\)$/.exec(e)
    return !literal || AXIS_PAINT_KEY.test(literal[1]!)
  })
}

function textScan(raw: string, file = 'src/seeded.tsx'): string[] {
  const src = stripComments(raw)
  const out: string[] = []
  const hit = (rule: string, tag: string) => out.push(`${rule}: ${brief(tag)}`)

  // A chart may draw Recharts' legend markup itself (DefaultLegendContent, outside the
  // chart's SVG); it takes the same neutral label colour.
  for (const tag of [...openingTags(src, 'Legend'), ...openingTags(src, 'DefaultLegendContent')]) {
    if (!tag.includes('{...legendProps}')) hit('legend-props', tag)
    const wrapper = /wrapperStyle=\{\{[^}]*\}\}/.exec(tag)?.[0]
    if (wrapper && /\bcolor\b/.test(wrapper)) hit('legend-wrapper-color', tag)
  }
  for (const tag of openingTags(src, 'Tooltip')) {
    if (!tag.includes('{...tooltipProps}') && !tag.includes('content=')) hit('tooltip-props', tag)
  }
  for (const tag of openingTags(src, 'ChartTooltip')) {
    if (!tag.includes('content=')) hit('chart-tooltip-content', tag)
  }
  // Custom tooltip content is exempt from tooltipProps, so the markup it renders is held
  // to the same rule: every fill/colour a text token, Recharts' DefaultTooltipContent
  // only with the neutral tooltipProps (its item text otherwise takes the series colour).
  for (const name of CONTENT_TOOLTIPS) {
    for (const tag of openingTags(src, name)) {
      const value = jsxAttributes(withoutCursor(tag)).get('content')
      if (value === undefined) continue
      const missing: string[] = []
      const body = contentSource(value, src, file, missing)
      if (body === null) {
        // Name what could not be read, and how to make it readable.
        const names = [...new Set(missing)].join(', ')
        hit(
          `tooltip-content-unresolved(${names}: declare each in this file or import it from @/, a relative module or an installed package; components are followed ${MAX_DEPTH} deep)`,
          tag
        )
        continue
      }
      for (const part of [value, body]) {
        for (const m of part.matchAll(COLOUR_KEY)) {
          if (!TEXT_OK.test(m[1]!)) hit(`tooltip-content-colour(${m[1]})`, tag)
        }
        for (const inner of openingTags(part, 'DefaultTooltipContent')) {
          if (!inner.includes('{...tooltipProps}')) hit('tooltip-content-props', tag)
        }
      }
    }
  }
  for (const name of TEXT_TAGS) {
    for (const raw of openingTags(src, name)) {
      const tag = withoutCursor(raw)
      for (const m of tag.matchAll(COLOUR_KEY)) {
        if (!TEXT_OK.test(m[1]!)) hit(`text-colour(${m[1]})`, raw)
      }
      if (STROKE_TICK_AXES.has(name)) {
        const stroke = jsxAttributes(tag).get('stroke')
        if (stroke !== undefined && stroke !== '{chartCssVars.axis}')
          hit(`axis-stroke(${stroke})`, raw)
        for (const spread of axisSpreadProblems(tag, src)) hit(`axis-spread(${spread})`, raw)
      }
    }
  }
  // Without a stroke a polar axis keeps Recharts' default #ccc, which becomes the tick
  // text fill (1.6:1); its tick must then carry a neutral fill, be off, or be exactly one
  // of the shared polar-ticks renderers (they paint their own <text>/<tspan>, held by the
  // text-colour rule above when polar-ticks.tsx itself is scanned).
  for (const name of POLAR_AXES) {
    for (const tag of openingTags(src, name)) {
      const attrs = jsxAttributes(tag)
      if (attrs.has('stroke') || attrs.get('tick') === '{false}') continue
      if (sharedPolarTick(attrs.get('tick') ?? '', src)) continue
      if (!neutralTextPaint(attrs.get('tick') ?? '')) hit('polar-tick-fill', tag)
    }
  }
  // The radius axis line paints Recharts' default #ccc (1.6:1, off-palette) unless its stroke
  // is a token: a `stroke` prop (already held to chartCssVars.axis above), an axisLine whose
  // stroke is a graphic token (axisLine or grid), or no line at all.
  for (const tag of openingTags(src, 'PolarRadiusAxis')) {
    const attrs = jsxAttributes(tag)
    if (attrs.has('stroke')) continue
    const line = attrs.get('axisLine') ?? ''
    if (line !== '{false}' && !/stroke:\s*chartCssVars\.(axisLine|grid)\b/.test(line))
      hit('polar-axis-line', tag)
  }
  for (const name of SERIES_LABEL_TAGS) {
    for (const tag of openingTags(src, name)) {
      const label = jsxAttributes(tag).get('label')
      if (label === undefined || label === '{false}') continue
      if (!/^\{\{[\s\S]*\}\}$/.test(label) || !neutralTextPaint(label)) hit('series-label', tag)
    }
  }
  for (const tag of openingTags(src, 'LabelList')) {
    const fill = jsxAttributes(tag)
      .get('fill')
      ?.replace(/^\{\s*|\s*\}$/g, '')
    if (!fill || !TEXT_OK.test(fill)) hit('labellist-fill', tag)
  }
  // A bare `label` (true) makes Recharts paint each label in its slice colour.
  for (const tag of openingTags(src, 'Pie')) {
    const label = jsxAttributes(tag).get('label')
    if (label === undefined || label === '{false}') continue
    if (/^\{neutralPieLabel\(/.test(label)) continue
    if (/^\{\{[\s\S]*\}\}$/.test(label) && neutralTextPaint(label)) continue
    hit('pie-label', tag)
  }
  return out
}

const TEXT_ROOTS = ['src/app/projects', 'src/components/charts']

describe('series colours stay out of chart text positions', () => {
  it('chart source is clean', () => {
    const offenders: string[] = []
    for (const root of TEXT_ROOTS) {
      for (const file of walk(root)) {
        for (const hit of textScan(readFileSync(file, 'utf8'), rel(file))) {
          offenders.push(`${rel(file)}: ${hit}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it.each([
    ['legend-props', '<Legend />'],
    ['legend-props', '<DefaultLegendContent payload={payload} />'],
    ['tooltip-props', '<Tooltip formatter={f} />'],
    [
      'legend-wrapper-color',
      '<Legend wrapperStyle={{ color: chartCssVars.text }} {...legendProps} />',
    ],
    ['axis-stroke', '<XAxis stroke={chartCssVars.revenue} />'],
    ['axis-stroke', '<XAxis {...axisStyles} stroke={seriesColors.a} />'],
    ['axis-spread', '<XAxis dataKey="m" {...seriesAxis} />'],
    ['axis-spread', '<YAxis {...(wide && { stroke: seriesColors.a })} />'],
    ['axis-spread', '<YAxis {...{ tick: { fill: seriesColors.a } }} />'],
    ['axis-spread', '<XAxis {...props} />'],
    ['text-colour', "<YAxis label={{ value: 'x', fill: seriesColors.commissions }} />"],
    ['text-colour', '<text fill={chartCssVars.warning}>'],
    ['chart-tooltip-content', '<ChartTooltip />'],
    ['pie-label', '<Pie label={({ name }) => name} />'],
    ['pie-label', '<Pie dataKey="v" label />'],
    ['pie-label', '<Pie label outerRadius={80} />'],
    ['pie-label', '<Pie label={{ position: "outside" }} />'],
    [
      'tooltip-content-colour',
      '<Tooltip content={({ payload }) => <p style={{ color: payload[0].color }}>x</p>} />',
    ],
    [
      'tooltip-content-colour',
      'function Tip() { return <span style={{ color: seriesColors.a }}>x</span> }\n<Tooltip content={<Tip />} />',
    ],
    [
      'tooltip-content-colour',
      'const Tip = () => <text fill={chartCssVars.revenue}>x</text>\n<Tooltip content={Tip} />',
    ],
    [
      'tooltip-content-props',
      'function Tip(p) { return <DefaultTooltipContent {...p} /> }\n<StandardTooltip content={Tip} />',
    ],
    ['tooltip-content-unresolved', "import { Tip } from 'some-lib'\n<Tooltip content={<Tip />} />"],
    [
      'tooltip-content-colour',
      'const renderTip = ({ payload }) => <p style={{ color: payload[0].color }}>x</p>\n<Tooltip content={renderTip} />',
    ],
    [
      'tooltip-content-colour',
      'function renderTip() { return <text fill={seriesColors.a}>x</text> }\n<Tooltip content={renderTip} />',
    ],
    [
      'tooltip-content-colour',
      'const tips = {\n  revenue: ({ payload }) => <span style={{ color: payload[0].color }}>x</span>,\n}\n<Tooltip content={tips.revenue} />',
    ],
    ['tooltip-content-unresolved', '<Tooltip content={renderTip} />'],
    ['tooltip-content-unresolved', '<ChartTooltip content={tips.revenue} />'],
    [
      'tooltip-content-unresolved',
      "import * as tips from 'some-lib'\n<Tooltip content={tips.revenue} />",
    ],
    // WR-03: components reached through an inline function, a ternary or an alias.
    [
      'tooltip-content-colour',
      'function SeriesTip(p) { return <p style={{ color: p.payload[0].color }}>x</p> }\n<Tooltip content={(p) => <SeriesTip {...p} />} />',
    ],
    ['tooltip-content-unresolved', '<Tooltip content={(p) => <Missing {...p} />} />'],
    [
      'tooltip-content-colour',
      'function TipA() { return <span>x</span> }\nfunction TipB(p) { return <span style={{ color: p.color }}>y</span> }\n<Tooltip content={wide ? <TipA /> : <TipB />} />',
    ],
    [
      'tooltip-content-unresolved',
      'function TipA() { return <span>x</span> }\n<Tooltip content={wide ? <TipA /> : <Missing />} />',
    ],
    [
      'tooltip-content-colour',
      'const TipA = () => <span>x</span>\nconst TipB = ({ payload }) => <span style={{ color: payload[0].color }}>y</span>\n<Tooltip content={wide ? TipA : TipB} />',
    ],
    [
      'tooltip-content-unresolved',
      'const TipA = () => <span>x</span>\n<Tooltip content={wide ? TipA : renderTip} />',
    ],
    [
      'tooltip-content-colour',
      'function TipA() { return <span>x</span> }\nfunction TipB(p) { return <span style={{ color: p.color }}>y</span> }\n<Tooltip content={(p) => (p.wide ? <TipA /> : <TipB />)} />',
    ],
    [
      'tooltip-content-colour',
      'function SeriesTip(p) { return <p style={{ color: p.payload[0].color }}>x</p> }\nconst Tip = SeriesTip\n<Tooltip content={Tip} />',
    ],
    ['tooltip-content-unresolved', 'const Tip = OtherTip\n<Tooltip content={Tip} />'],
    [
      'tooltip-content-colour',
      'function renderRows(p) { return <i style={{ color: p.color }} /> }\n<Tooltip content={(p) => <div>{renderRows(p)}</div>} />',
    ],
    ['tooltip-content-unresolved', '<Tooltip content={(p) => <div>{renderRows(p)}</div>} />'],
    ['tooltip-content-props', '<Tooltip content={(p) => <DefaultTooltipContent {...p} />} />'],
    ['text-colour', '<PolarAngleAxis tick={{ fill: seriesColors.current }} />'],
    ['axis-stroke', '<PolarRadiusAxis stroke={chartCssVars.chart2} />'],
    ['polar-tick-fill', '<PolarAngleAxis dataKey="category" />'],
    ['polar-tick-fill', '<PolarRadiusAxis tick={{ fontSize: 12 }} />'],
    ['polar-tick-fill', '<PolarAngleAxis tick={(props) => <OtherTick {...props} />} />'],
    ['polar-tick-fill', '<PolarAngleAxis tick={(props) => <MyPolarWordTick {...props} />} />'],
    // A PolarWordTick that is not the shared renderer is not trusted.
    ['polar-tick-fill', '<PolarAngleAxis tick={(props) => <PolarWordTick {...props} />} />'],
    // WR-01: the exemption is the whole value, bound to the shared module, and nothing more.
    [
      'polar-tick-fill',
      "import { PolarRadiusTick, PolarWordTick } from '@/components/charts/polar-ticks'\n<PolarAngleAxis tick={(p) => <PolarWordTick {...p} /> && <Text {...p} />} />",
    ],
    [
      'polar-tick-fill',
      "import { PolarRadiusTick, PolarWordTick } from '@/components/charts/polar-ticks'\n<PolarAngleAxis tick={(p) => (<><PolarWordTick {...p} /><Text {...p} /></>)} />",
    ],
    [
      'polar-tick-fill',
      "import { PolarRadiusTick, PolarWordTick } from '@/components/charts/polar-ticks'\n<PolarAngleAxis tick={(p) => <PolarWordTick {...p} fill={seriesColors.current} />} />",
    ],
    [
      'polar-tick-fill',
      "import { PolarRadiusTick, PolarWordTick } from '@/components/charts/polar-ticks'\n<PolarAngleAxis tick={(p) => <PolarWordTick {...q} />} />",
    ],
    [
      'polar-tick-fill',
      "import { polarWordDy } from '@/components/charts/polar-ticks'\nfunction PolarWordTick(p) { return <Text {...p} fill={seriesColors.current} /> }\n<PolarAngleAxis tick={(p) => <PolarWordTick {...p} />} />",
    ],
    [
      'polar-tick-fill',
      "import type { PolarWordTick } from '@/components/charts/polar-ticks'\n<PolarAngleAxis tick={PolarWordTick} />",
    ],
    [
      'polar-tick-fill',
      "import { type PolarWordTick } from '@/components/charts/polar-ticks'\n<PolarAngleAxis tick={PolarWordTick} />",
    ],
    [
      'polar-tick-fill',
      "import { PolarWordTick as Shared } from '@/components/charts/polar-ticks'\nfunction PolarWordTick(p) { return <Text {...p} /> }\n<PolarAngleAxis tick={PolarWordTick} />",
    ],
    [
      'polar-tick-fill',
      "import { PolarRadiusTick, PolarWordTick } from '@/components/charts/polar-ticks'\nfunction Chart() {\n  const PolarWordTick = (p) => <Text {...p} />\n  return <PolarAngleAxis tick={PolarWordTick} />\n}",
    ],
    [
      'polar-tick-fill',
      "import { PolarRadiusTick, PolarWordTick } from '@/components/charts/polar-ticks'\nconst render = (PolarWordTick) => <PolarAngleAxis tick={PolarWordTick} />",
    ],
    [
      'polar-tick-fill',
      "import { PolarWordTick } from './polar-ticks'\n<PolarAngleAxis tick={PolarWordTick} />",
    ],
    ['text-colour', '<tspan fill={seriesColors.current}>x</tspan>'],
    ['polar-axis-line', '<PolarRadiusAxis tick={false} />'],
    ['polar-axis-line', '<PolarRadiusAxis tick={false} axisLine={{ stroke: "#ccc" }} />'],
    [
      'polar-axis-line',
      '<PolarRadiusAxis tick={false} axisLine={{ stroke: chartCssVars.chart2 }} />',
    ],
    ['series-label', '<Bar dataKey="v" label />'],
    ['series-label', '<Line dataKey="v" label={{ position: "top" }} />'],
    ['series-label', '<Area dataKey="v" label={{ fill: seriesColors.a }} />'],
    ['series-label', '<ReferenceLine y={5} label="Target" />'],
    ['series-label', '<Scatter label={<CustomLabel />} />'],
    ['labellist-fill', '<LabelList dataKey="v" position="top" />'],
    // WR-04: what stays unresolved: a package that is not installed, an undeclared call,
    // and a JS global used as a component.
    [
      'tooltip-content-unresolved',
      "import { Sparkle } from 'not-an-installed-package'\n<Tooltip content={(p) => <div><Sparkle />{p.label}</div>} />",
    ],
    ['tooltip-content-unresolved', '<Tooltip content={(p) => <p>{formatRow(p)}</p>} />'],
    ['tooltip-content-unresolved', '<Tooltip content={(p) => <Map {...p} />} />'],
    ['tooltip-content-unresolved', '<Tooltip content={on ? <Missing /> : null} />'],
    // WR-03: every operand of ?? / ||, every member of an indexed object, and the
    // components a tooltip's components render are read.
    [
      'tooltip-content-colour',
      'const Plain = () => <span>x</span>\nconst TipB = ({ payload }) => <span style={{ color: payload[0].color }}>y</span>\n<Tooltip content={Plain ?? TipB} />',
    ],
    [
      'tooltip-content-colour',
      'const custom = () => <span>x</span>\nconst TipB = ({ payload }) => <span style={{ color: payload[0].color }}>y</span>\n<Tooltip content={custom || TipB} />',
    ],
    [
      'tooltip-content-unresolved',
      'const TipB = ({ payload }) => <span style={{ color: payload[0].color }}>y</span>\n<Tooltip content={override ?? TipB} />',
    ],
    [
      'tooltip-content-colour',
      'const TipB = ({ payload }) => <span style={{ color: payload[0].color }}>y</span>\n<Tooltip content={wide && <TipB />} />',
    ],
    [
      'tooltip-content-colour',
      'const TipB = ({ payload }) => <span style={{ color: payload[0].color }}>y</span>\nconst tips = { b: TipB }\n<Tooltip content={tips[kind]} />',
    ],
    [
      'tooltip-content-colour',
      'const TipB = ({ payload }) => <span style={{ color: payload[0].color }}>y</span>\nconst tips = { b: TipB }\n<Tooltip content={(p) => tips[p.kind](p)} />',
    ],
    [
      'tooltip-content-unresolved',
      'const TipB = ({ payload }) => <span style={{ color: payload[0].color }}>y</span>\nconst tips = { b: TipB, c: Missing }\n<Tooltip content={tips[kind]} />',
    ],
    ['tooltip-content-unresolved', '<Tooltip content={tips[kind]} />'],
    [
      'tooltip-content-colour',
      'function Row(p) { return <i style={{ color: p.color }} /> }\nfunction SeriesTip(p) { return <div><Row {...p} /></div> }\n<Tooltip content={(p) => <SeriesTip {...p} />} />',
    ],
    [
      'tooltip-content-colour',
      'function Row(p) { return <i style={{ color: p.color }} /> }\nfunction SeriesTip(p) { return <div><Row {...p} /></div> }\n<Tooltip content={<SeriesTip />} />',
    ],
    [
      'tooltip-content-colour',
      "import { createElement } from 'react'\nconst TipB = ({ payload }) => <span style={{ color: payload[0].color }}>y</span>\n<Tooltip content={(p) => createElement(TipB, p)} />",
    ],
    [
      'tooltip-content-colour',
      "import { memo } from 'react'\nconst TipB = memo(({ payload }) => <span style={{ color: payload[0].color }}>y</span>)\n<Tooltip content={<TipB />} />",
    ],
    [
      'tooltip-content-colour',
      'const TipB = ({ payload }) => <span style={{ color: payload[0].color }}>y</span>\n<Tooltip content={(p) => { const C = TipB; return <C {...p} /> }} />',
    ],
    [
      'tooltip-content-unresolved',
      'function L1() { return <div><L2 /></div> }\nfunction L2() { return <div><L3 /></div> }\nfunction L3() { return <div><L4 /></div> }\nfunction L4() { return <div><L5 /></div> }\nfunction L5() { return <div><L6 /></div> }\nfunction L6() { return <span style={{ color: chartCssVars.textStrong }}>x</span> }\n<Tooltip content={<L1 />} />',
    ],
    // IN-03: an alias chain is followed to its end, and fails when it is too long.
    [
      'tooltip-content-colour',
      'function Base(p) { return <i style={{ color: p.color }} /> }\nconst Mid = Base\nconst Tip = Mid\n<Tooltip content={Tip} />',
    ],
    ['tooltip-content-unresolved', 'const A = B\nconst B = A\n<Tooltip content={A} />'],
    [
      'tooltip-content-unresolved',
      'const Base = () => <span>x</span>\nconst A1 = Base\nconst A2 = A1\nconst A3 = A2\nconst A4 = A3\nconst A5 = A4\n<Tooltip content={A5} />',
    ],
  ])('flags %s', (rule, seeded) => {
    expect(textScan(seeded).some((h) => h.startsWith(rule))).toBe(true)
  })

  it.each([
    '<Legend {...legendProps} />',
    '<DefaultLegendContent {...legendProps} payload={payload} />',
    '<Tooltip {...tooltipProps} cursor={{ fill: chartCssVars.primary }} />',
    "import { ChartTooltipContent } from '@/components/ui/chart'\n<Tooltip content={<ChartTooltipContent />} />",
    "import { ChartTooltipContent } from '@/components/ui/chart'\n<ChartTooltip content={<ChartTooltipContent />} />",
    '<XAxis stroke={chartCssVars.axis} />',
    '<XAxis dataKey="m" {...axisStyles} angle={-45} />',
    '<YAxis {...axisStyles} tickFormatter={pct} {...(width && { width })} />',
    'function A({ dataKey, ...props }: P) { return <XAxis dataKey={dataKey} {...props} /> }',
    "<YAxis label={{ value: 'x', fill: chartCssVars.text }} />",
    '<text fill={chartCssVars.text}>',
    '<Pie label={neutralPieLabel((p) => p.name)} />',
    '<Pie label={false} />',
    '<Pie label={{ fill: chartCssVars.text }} />',
    '<PolarAngleAxis dataKey="category" tick={{ fontSize: 12, fill: chartCssVars.axis }} />',
    '<PolarRadiusAxis stroke={chartCssVars.axis} />',
    'import { PolarRadiusTick, PolarWordTick } from \'@/components/charts/polar-ticks\'\n<PolarAngleAxis dataKey="category" tick={(props) => <PolarWordTick {...props} />} />',
    "import { PolarRadiusTick, PolarWordTick } from '@/components/charts/polar-ticks'\n<PolarAngleAxis tick={PolarWordTick} />",
    "import { PolarRadiusTick, PolarWordTick } from '@/components/charts/polar-ticks'\n<PolarRadiusAxis axisLine={{ stroke: chartCssVars.axisLine }} tick={(props) => (\n  <PolarRadiusTick {...props} format={f} minStepPx={18} />\n)} />",
    '<PolarRadiusAxis tick={false} axisLine={false} />',
    '<PolarRadiusAxis tick={false} axisLine={{ stroke: chartCssVars.axisLine }} />',
    '<PolarRadiusAxis tick={false} axisLine={{ stroke: chartCssVars.grid }} />',
    '<Bar dataKey="v" fill={chartCssVars.chart1} label={{ position: "top", fill: chartCssVars.text }} />',
    '<Bar dataKey="v" fill={chartCssVars.chart1} label={false} />',
    '<ReferenceLine y={5} stroke={chartCssVars.axisLine} />',
    '<LabelList dataKey="v" fill={chartCssVars.text} />',
    'function Tip() { return <span style={{ color: chartCssVars.textStrong }}>x</span> }\n<Tooltip content={<Tip />} />',
    'function Tip(p) { return <DefaultTooltipContent {...p} {...tooltipProps} /> }\n<Tooltip content={Tip} />',
    'const renderTip = () => <span style={{ color: chartCssVars.textStrong }}>x</span>\n<Tooltip content={renderTip} />',
    'const tips = {\n  revenue: () => <span style={{ color: chartCssVars.textStrong }}>x</span>,\n}\n<Tooltip content={tips.revenue} />',
    '<Tooltip content={<div style={{ color: chartCssVars.textStrong }}>x</div>} />',
    'function SeriesTip() { return <p style={{ color: chartCssVars.textStrong }}>x</p> }\n<Tooltip content={(p) => <SeriesTip {...p} />} />',
    "import { ChartTooltipContent } from '@/components/ui/chart'\n<ChartTooltip content={wide ? <ChartTooltipContent /> : <ChartTooltipContent hideLabel />} />",
    '<Tooltip content={(p) => <DefaultTooltipContent {...p} {...tooltipProps} />} />',
    'const Base = () => <span style={{ color: chartCssVars.textStrong }}>x</span>\nconst Tip = Base\n<Tooltip content={Tip} />',
    '<Tooltip content={({ label }) => <p>{String(label)}: is it? yes</p>} />',
    // WR-04: neutral inline content: react / package components, parameters and locals,
    // JS globals, and ternary branches that render nothing.
    "import { Fragment } from 'react'\n<Tooltip content={(p) => <Fragment><p>x</p></Fragment>} />",
    '<Tooltip content={(p) => <React.Fragment><p>{p.label}</p></React.Fragment>} />',
    "import * as React from 'react'\n<Tooltip content={(p) => <React.Fragment><p>x</p></React.Fragment>} />",
    'import { TrendingUp } from \'lucide-react\'\n<Tooltip content={(p) => <div><TrendingUp className="size-3" />{p.label}</div>} />',
    "import { TrendingUp } from 'lucide-react'\nfunction Tip(p) { return <div><TrendingUp />{p.label}</div> }\n<Tooltip content={<Tip />} />",
    "import { clsx } from 'clsx'\n<Tooltip content={({ label }) => <p className={clsx('a', label && 'b')}>{label}</p>} />",
    '<Tooltip content={({ payload, formatter }) => <p>{formatter(payload)}</p>} />',
    '<Tooltip content={(p: TipProps) => <p>{p.render(p.value)}</p>} />',
    '<Tooltip content={(p) => { const fmt = (v) => v.toFixed(1); return <p>{fmt(p.value)}</p> }} />',
    '<Tooltip content={(p) => { const [first] = p.payload; const { label: l } = p; return <p>{String(first.value)} {l}</p> }} />',
    '<Tooltip content={(p) => <p>{encodeURIComponent(p.label)}</p>} />',
    '<Tooltip content={(p) => <p>{new Map(p.payload).size}</p>} />',
    "<Tooltip content={(p) => <p>{new Intl.NumberFormat('en-US').format(Number(p.value))}</p>} />",
    '<Tooltip content={(p) => <p>{Math.round(p.value)} {Date.now()} {parseFloat(p.label)}</p>} />',
    'function Tip() { return <p>x</p> }\n<Tooltip content={on ? <Tip /> : null} />',
    "import { ChartTooltipContent } from '@/components/ui/chart'\n<Tooltip content={on ? <ChartTooltipContent /> : undefined} />",
    '<Tooltip content={(on ? null : <p>x</p>)} />',
    // WR-03: neutral components a tooltip's components render, and data consts it reads.
    'function Row() { return <i style={{ color: chartCssVars.textStrong }} /> }\nfunction SeriesTip(p) { return <div><Row {...p} /></div> }\n<Tooltip content={<SeriesTip />} />',
    'const TipA = () => <span>x</span>\nconst tips = { a: TipA }\n<Tooltip content={tips[kind]} />',
    "import { ChartTooltipContent } from '@/components/ui/chart'\nconst custom = () => <span>x</span>\n<Tooltip content={custom ?? <ChartTooltipContent />} />",
    "const config = { revenue: { label: 'Revenue', color: chartCssVars.chart1 } }\n<Tooltip content={({ payload }) => <p>{config[payload[0].dataKey].label}</p>} />",
    'function L1() { return <div><L2 /></div> }\nfunction L2() { return <div><L3 /></div> }\nfunction L3() { return <div><L4 /></div> }\nfunction L4() { return <span style={{ color: chartCssVars.textStrong }}>x</span> }\n<Tooltip content={<L1 />} />',
    'const Base = () => <span>x</span>\nconst A1 = Base\nconst A2 = A1\nconst A3 = A2\nconst A4 = A3\n<Tooltip content={A4} />',
  ])('passes %s', (clean) => {
    expect(textScan(clean)).toEqual([])
  })

  // An axis spreading axisStyles has no stroke attribute to read: the spread's stroke is
  // the one checked, so it is pinned here (and nothing in it paints the tick text).
  it('axisStyles strokes the axis with the axis text token', () => {
    expect(axisStyles.stroke).toBe(chartCssVars.axis)
    expect(Object.keys(axisStyles).sort()).toEqual(['axisLine', 'fontSize', 'stroke', 'tickLine'])
  })

  it('names what it could not resolve', () => {
    expect(textScan('<Tooltip content={(p) => <p>{formatRow(p)}</p>} />')).toEqual([
      expect.stringMatching(/^tooltip-content-unresolved\(formatRow: declare each in this file/),
    ])
  })

  it('follows a content component through its import', () => {
    const src =
      "import { ChartTooltipContent } from '@/components/ui/chart'\n<ChartTooltip content={<ChartTooltipContent />} />"
    expect(textScan(src, 'src/app/projects/revenue-kpi/_components/Seeded.tsx')).toEqual([])
    // The element itself, then the component it renders.
    expect(contentSource('{<ChartTooltipContent />}', src, 'src/seeded.tsx')).toMatch(
      /^<ChartTooltipContent \/>\nfunction ChartTooltipContent\b/
    )
  })

  it('follows a namespace import to the member a content reference names', () => {
    const src =
      "import * as ui from '@/components/ui/chart'\n<Tooltip content={ui.ChartTooltipContent} />"
    expect(contentSource('{ui.ChartTooltipContent}', src, 'src/seeded.tsx')).toMatch(
      /^function ChartTooltipContent\b/
    )
  })
})
