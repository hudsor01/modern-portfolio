// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { chartCssVars, chartTints, segmentColors } from '@/lib/charts'
import { contrast, oklchToSrgb, readGlobalsCss, srgbMix, tokenSpec, type RGB } from './color-math'
import { jsxAttributes, openingTags, rel, stripComments, walk } from './source-scan'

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
  'Label',
  'LabelList',
  'PolarAngleAxis',
  'PolarRadiusAxis',
]
/** Axes whose tick text Recharts fills with the axis `stroke` (unless `tick` sets a fill). */
const STROKE_TICK_AXES = new Set(['XAxis', 'YAxis', 'PolarAngleAxis', 'PolarRadiusAxis'])
const POLAR_AXES = ['PolarAngleAxis', 'PolarRadiusAxis']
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

/** Source of a top-level `function Name` / `const Name =` declaration, up to the next one. */
function declaration(src: string, name: string): string | null {
  const start = new RegExp(
    `^(?:export\\s+)?(?:function\\s+${name}\\b|const\\s+${name}\\b)`,
    'm'
  ).exec(src)
  if (!start) return null
  const rest = src.slice(start.index + start[0].length)
  const next = /^(?:export\s+)?(?:async\s+)?(?:function|const|let|class|type|interface)\s/m.exec(
    rest
  )
  return start[0] + (next ? rest.slice(0, next.index) : rest)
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

/**
 * Source of a reference path (`Name`, `renderTip`, `tips.revenue`, `ns.Member`) as `file`
 * sees it: a top-level declaration in the file, else through its `@/` or relative import
 * (named, or a namespace import for a member path). A declaration that is only an alias
 * (`const Tip = OtherTip`) is followed once, and both are returned. null when not found.
 */
function referenceSource(
  path: string,
  src: string,
  file: string,
  followAlias = true
): string | null {
  const [root, member] = path.split('.') as [string, string | undefined]
  let found: { body: string; src: string; file: string } | null = null
  const local = declaration(src, root)
  if (local) found = { body: local, src, file }
  const named = local
    ? undefined
    : new RegExp(
        `import\\s*\\{[^}]*\\b${root.replace('$', '\\$')}\\b[^}]*\\}\\s*from\\s*['"]([^'"]+)['"]`
      ).exec(src)?.[1]
  if (named) {
    const target = importedModule(named, file)
    const body = target ? declaration(target.src, root) : null
    if (target && body) found = { body, ...target }
  }
  const namespace =
    local || named
      ? undefined
      : new RegExp(
          `import\\s*\\*\\s*as\\s+${root.replace('$', '\\$')}\\s+from\\s*['"]([^'"]+)['"]`
        ).exec(src)?.[1]
  if (namespace && member) {
    const target = importedModule(namespace, file)
    const body = target ? declaration(target.src, member) : null
    if (target && body) found = { body, ...target }
  }
  if (!found) return null
  const alias = ALIAS.exec(found.body.trimStart())?.[1]
  if (!alias || !followAlias) return found.body
  const target = referenceSource(alias, found.src, found.file, false)
  return target === null ? null : `${found.body}\n${target}`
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
/** Keywords that a `(` can follow; they are not calls. */
const KEYWORDS = new Set([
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
 * `{tips.revenue}`, `{ui.Tip}`) must resolve through `referenceSource`; each branch of a
 * top-level ternary is read the same way; anything else (an element, an inline function,
 * intrinsic markup) is its own source plus the source of every component it renders
 * (`<Name …/>`) and every function it calls, each of which must resolve, except: the
 * function's own parameters and locals (their code is part of it), components and
 * functions from an installed package (`Fragment` from react, a lucide-react icon),
 * JS globals called as functions (`encodeURIComponent`, `new Map()`), and
 * ChartTooltipContent / DefaultTooltipContent, whose markup is neutral. `null`,
 * `undefined` and `false` (a ternary branch with no tooltip) render nothing. null when
 * anything it renders cannot be found.
 */
function contentSource(
  value: string,
  src: string,
  file: string,
  missing: string[] = []
): string | null {
  return expressionSource(value.replace(/^\{\s*|\s*\}$/g, ''), src, file, missing)
}

/** As contentSource; every name it could not resolve is pushed onto `missing`. */
function expressionSource(
  expr: string,
  src: string,
  file: string,
  missing: string[]
): string | null {
  let e = expr.trim()
  while (e.startsWith('(') && closingBracket(e, 0) === e.length - 1) e = e.slice(1, -1).trim()
  if (EMPTY_CONTENT.test(e)) return ''
  const branches = ternaryBranches(e)
  if (branches) {
    const sides = branches.map((b) => expressionSource(b, src, file, missing))
    return sides.some((b) => b === null) ? null : sides.join('\n')
  }
  if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(e)) {
    const body = referenceSource(e, src, file)
    if (body === null) missing.push(e)
    return body
  }
  const code = e.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, '""')
  const bound = boundNames(code)
  const tags = [...code.matchAll(/<([A-Z][\w$]*(?:\.[A-Za-z_$][\w$]*)?)(?=[\s/>])/g)].map(
    (m) => m[1]!
  )
  const calls = [...code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g)]
    .map((m) => m[1]!)
    .filter((n) => !KEYWORDS.has(n))
  const bodies = [e]
  for (const name of new Set([...tags, ...calls])) {
    const root = name.split('.')[0]!
    // A parameter or local of the inline function is part of `e`, already scanned.
    if (bound.has(root)) continue
    const body = referenceSource(name, src, file)
    if (body !== null) {
      bodies.push(body)
      continue
    }
    if (NEUTRAL_CONTENT.has(name.split('.').pop()!)) continue
    // Installed packages (react's Fragment, lucide-react icons); `React.*` is react's.
    if (fromPackage(src, root) || (root === 'React' && name !== root)) continue
    // A JS global called as a function (`encodeURIComponent`, `new Map(…)`, `Intl.…`).
    if (!tags.includes(name) && root in globalThis) continue
    missing.push(name)
    return null
  }
  return bodies.join('\n')
}

function textScan(raw: string, file = 'src/seeded.tsx'): string[] {
  const src = stripComments(raw)
  const out: string[] = []
  const hit = (rule: string, tag: string) => out.push(`${rule}: ${brief(tag)}`)

  for (const tag of openingTags(src, 'Legend')) {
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
          `tooltip-content-unresolved(${names}: declare it in this file or import it from @/, a relative module or an installed package)`,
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
      }
    }
  }
  // Without a stroke a polar axis keeps Recharts' default #ccc, which becomes the tick
  // text fill (1.6:1); its tick must then carry a neutral fill, or be off.
  for (const name of POLAR_AXES) {
    for (const tag of openingTags(src, name)) {
      const attrs = jsxAttributes(tag)
      if (attrs.has('stroke') || attrs.get('tick') === '{false}') continue
      if (!neutralTextPaint(attrs.get('tick') ?? '')) hit('polar-tick-fill', tag)
    }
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
    ['tooltip-props', '<Tooltip formatter={f} />'],
    [
      'legend-wrapper-color',
      '<Legend wrapperStyle={{ color: chartCssVars.text }} {...legendProps} />',
    ],
    ['axis-stroke', '<XAxis stroke={chartCssVars.revenue} />'],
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
  ])('flags %s', (rule, seeded) => {
    expect(textScan(seeded).some((h) => h.startsWith(rule))).toBe(true)
  })

  it.each([
    '<Legend {...legendProps} />',
    '<Tooltip {...tooltipProps} cursor={{ fill: chartCssVars.primary }} />',
    "import { ChartTooltipContent } from '@/components/ui/chart'\n<Tooltip content={<ChartTooltipContent />} />",
    "import { ChartTooltipContent } from '@/components/ui/chart'\n<ChartTooltip content={<ChartTooltipContent />} />",
    '<XAxis stroke={chartCssVars.axis} />',
    "<YAxis label={{ value: 'x', fill: chartCssVars.text }} />",
    '<text fill={chartCssVars.text}>',
    '<Pie label={neutralPieLabel((p) => p.name)} />',
    '<Pie label={false} />',
    '<Pie label={{ fill: chartCssVars.text }} />',
    '<PolarAngleAxis dataKey="category" tick={{ fontSize: 12, fill: chartCssVars.axis }} />',
    '<PolarRadiusAxis stroke={chartCssVars.axis} />',
    '<PolarRadiusAxis tick={false} />',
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
  ])('passes %s', (clean) => {
    expect(textScan(clean)).toEqual([])
  })

  it('names what it could not resolve', () => {
    expect(textScan('<Tooltip content={(p) => <p>{formatRow(p)}</p>} />')).toEqual([
      expect.stringMatching(/^tooltip-content-unresolved\(formatRow: declare it in this file/),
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
