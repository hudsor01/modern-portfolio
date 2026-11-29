// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { chartCssVars, chartTints, segmentColors } from '@/lib/charts'
import {
  deltaEOk,
  type HueMethod,
  linearMix,
  MIN_DELTA_E,
  oklabMix,
  oklchMix,
  oklchToSrgb,
  over,
  readGlobalsCss,
  srgbMix,
  type RGB,
  tokenSpec,
} from './color-math'
import {
  closing,
  jsxAttributes,
  openingTags,
  parts,
  properties,
  rel,
  stripComments,
  walk,
} from './source-scan'

/**
 * Series paints are told apart by colour. Several chartCssVars keys are aliases of one
 * colour (success = secondary = chart2, …), so two different key names can still draw
 * two series in the same colour. This guard resolves every series paint to its token's
 * oklch value, or a color-mix() of two tokens (chartTints, a same-file const, a template
 * of palette members) computed as browsers mix in srgb, srgb-linear, xyz, oklab or
 * oklch, and any fillOpacity/strokeOpacity, composites it over --color-card, and requires
 * the paints drawn together to be at least MIN_DELTA_E apart in OKLab:
 * - colour maps (`seriesColors`, `CHANNEL_PAINTS`, …) and colour arrays (`BAR_COLORS`,
 *   `SLICE_PAINTS`, data rows carrying `color`/`fill`);
 * - the series of one chart (Line/Radar stroke, Bar/Scatter fill, Area stroke or fill),
 *   and, when the chart has a Recharts Legend, their legend icons too: the icon takes
 *   the series colour without its fill/strokeOpacity, so an opacity-only tint repeats
 *   its token there (a chartTints mix does not);
 * - literal Cell fills inside one Pie/Bar/Scatter;
 * - the segmentColors groups that are drawn together.
 * No set may hold both chart-1 and chart-5 (aliases included): both are navy and too
 * close to tell apart in one chart. Lists in a conditional initializer
 * (`cond ? [ … ] : []`) are read too. A colour list entry, series or Cell whose paint
 * the guard cannot resolve fails rather than being skipped, unless it is a data row's own
 * paint (a member of a callback parameter, `entry.color`) or an indexed same-file list
 * (`COLORS[i]`, `segmentColors[s]`); those are compared where they are declared. An
 * opacity must be a numeric literal, a same-file numeric const (`const ALPHA = 0.6`), or
 * a ternary of those (`hover ? 1 : 0.6`, compared at its worst case); any other opacity
 * on a paint the guard compares (`fillOpacity: 0.6 * k`, `fillOpacity={entry.fillOpacity}`)
 * fails as unresolved, and a distance that is not a number fails too. Only paints that
 * are compared need a readable opacity (or paint): a chart with one series is not, while
 * a Cell inside a `.map(` draws one paint per item and is.
 */

const css = readGlobalsCss()
const ROOTS = ['src/app/projects', 'src/components/charts']

const VAR = /^var\((--color-[a-z0-9-]+)\)$/
/** A color-mix() of two tokens, each optionally weighted (`p% var(…)` or `var(…) p%`). */
const MIX_OPERAND = String.raw`(?:(\d+(?:\.\d+)?)% )?var\((--color-[a-z0-9-]+)\)(?: (\d+(?:\.\d+)?)%)?`
const MIX = new RegExp(
  String.raw`^color-mix\(in ([a-z0-9-]+)(?: (shorter|longer|increasing|decreasing) hue)?, ${MIX_OPERAND}, ${MIX_OPERAND}\)$`
)
const CHART_1 = tokenSpec(css, '--color-chart-1')
const CHART_5 = tokenSpec(css, '--color-chart-5')
const CARD_SPEC = tokenSpec(css, '--color-card')
const CARD: RGB = oklchToSrgb(CARD_SPEC)
const PAINT_KEYS = new Set(['color', 'fill'])

/**
 * Legend entries whose icon may repeat another series' colour, by file and series name.
 * Owner-accepted (IN-05): the confidence band is chart-1 at fillOpacity 0.12 behind its
 * chart-1 line; the legend icon drops the opacity, and the label tells them apart.
 */
const LEGEND_SAME_SWATCH = new Map<string, { name: string; spec: string; fillOpacity: number }>([
  [
    'src/app/projects/customer-lifetime-value/_components/CLVTrendChart.tsx',
    { name: 'Confidence Interval', spec: CHART_1, fillOpacity: 0.12 },
  ],
  [
    'src/app/projects/revenue-operations-center/_components/ForecastAccuracyChart.tsx',
    { name: 'Confidence Interval', spec: CHART_1, fillOpacity: 0.12 },
  ],
])

/** segmentColors keys by the chart that draws them together. */
const SEGMENT_GROUPS: Record<string, readonly (keyof typeof segmentColors)[]> = {
  customer: ['Champions', 'Loyal', 'Potential', 'At Risk', "Can't Lose"],
  channel: ['Certified Partners', 'Legacy Partners', 'Direct Sales', 'Inactive Partners'],
  generic: ['high', 'medium', 'low'],
}

const SERIES_PAINT: Record<string, (attrs: Map<string, string>) => string | undefined> = {
  Line: (a) => a.get('stroke'),
  Radar: (a) => a.get('stroke'),
  Bar: (a) => a.get('fill'),
  Scatter: (a) => a.get('fill'),
  Area: (a) => (strokeless(a) ? a.get('fill') : a.get('stroke')),
}
const CHART_ROOT = /^(?:Lazy)?(?:Area|Bar|Line|Composed|Radar|RadialBar|Scatter|Funnel)Chart$/

function strokeless(attrs: Map<string, string>): boolean {
  const stroke = attrs.get('stroke')
  return (
    stroke === '"none"' ||
    stroke === "{'none'}" ||
    stroke === '{"none"}' ||
    attrs.get('strokeWidth') === '{0}'
  )
}

/** A character after which a line break does not end an initializer. */
const CONTINUES_AFTER = new Set([...'=?:(,&|+-*/%<>[{!'])
/** A character a continued initializer line may start with. */
const CONTINUES_BEFORE = new Set([...'?:.&|+-*/%<>=,)]}'])

/**
 * `{ … }` / `[ … ]` literals in a const initializer that starts at `start` and is not
 * itself a literal: the branches of a top-level ternary or `??` / `||` / `&&`
 * (`cond ? [ … ] : []`). Literals nested inside calls or arrow bodies are not branches.
 */
function branchLiterals(src: string, start: number): string[] {
  const out: string[] = []
  let depth = 0
  let quote: string | null = null
  let last = ''
  for (let i = start; i < src.length; i++) {
    const ch = src[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch
      last = ch
      continue
    }
    if ('([{'.includes(ch)) depth++
    else if (')]}'.includes(ch)) {
      if (--depth < 0) break
    } else if (depth === 0 && ch === ';') break
    else if (depth === 0 && ch === '\n') {
      const next = /\S/.exec(src.slice(i))?.[0] ?? ''
      if (!CONTINUES_AFTER.has(last) && !CONTINUES_BEFORE.has(next)) break
      continue
    } else if (depth === 0 && (ch === '?' || ch === ':' || ch === '&' || ch === '|')) {
      if (ch === '?' && src[i + 1] === '.') continue
      const at = i + 1 + (/^[?&|]/.test(src.slice(i + 1)) ? 1 : 0)
      const lit = /^\s*/.exec(src.slice(at))![0].length + at
      if (src[lit] === '[' || src[lit] === '{') {
        const end = closing(src, lit)
        out.push(src.slice(lit, end + 1))
        i = end
        last = src[end]!
        continue
      }
    }
    if (!/\s/.test(ch)) last = ch
  }
  return out
}

/**
 * Every `const NAME = { … }` / `const NAME: T = [ … ]` literal in `src`, plus the
 * literal branches of a conditional initializer (`NAME`, then `NAME#2`, …).
 */
function constLiterals(src: string): Map<string, string> {
  const out = new Map<string, string>()
  const decl = /\bconst\s+([\w$]+)\s*(?::[^=]+)?=(?!=)\s*/g
  for (let m = decl.exec(src); m; m = decl.exec(src)) {
    const start = m.index + m[0].length
    if (src[start] === '[' || src[start] === '{') {
      out.set(m[1]!, src.slice(start, closing(src, start) + 1))
      continue
    }
    for (const [i, literal] of branchLiterals(src, start).entries()) {
      out.set(i === 0 ? m[1]! : `${m[1]}#${i + 1}`, literal)
    }
  }
  return out
}

interface Paint extends Colour {
  /**
   * Every fill/strokeOpacity it can be drawn at (one value, or both sides of a
   * `cond ? a : b`); pairs are compared at their worst case. Recharts' legend icon drops it.
   */
  alphas: readonly number[]
  label: string
}

/**
 * A resolved colour: a token, or a color-mix() of two tokens (chartTints are a token mixed
 * with the card), as browsers compute it.
 */
interface Colour {
  /** oklch spec of the token, or of a mix's larger share (for the chart-1/chart-5 rule). */
  spec: string
  /** Share of `spec` in the colour (1 for a plain token, < 1 for any mix). */
  mix: number
  /** Gamma-encoded sRGB the colour displays as (before any alpha). */
  rgb: RGB
  /** Alpha of the colour itself: a mix whose percentages sum below 100% is translucent. */
  alpha: number
}

type Lookup = (name: string) => string | undefined

const NUMBER = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/

/** Same-file numeric constants: `const ALPHA = 0.6` (a `: number` annotation and `as const` allowed). */
function numericConsts(src: string): Map<string, number> {
  const out = new Map<string, number>()
  const decl =
    /\bconst\s+([\w$]+)\s*(?::\s*number\s*)?=\s*(-?(?:\d+(?:\.\d*)?|\.\d+))(?:\s+as\s+const)?\s*(?=[;\n]|$)/g
  for (const m of src.matchAll(decl)) out.set(m[1]!, Number(m[2]))
  return out
}

/** Same-file string consts: `const TINT = '…'` (a type annotation and `as const` allowed). */
function stringConsts(src: string): Map<string, string> {
  const out = new Map<string, string>()
  const decl =
    /\b(?:const|let)\s+([\w$]+)\s*(?::[^=\n]+)?=\s*('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)(?:\s+as\s+const)?\s*(?=[;\n]|$)/g
  for (const m of src.matchAll(decl)) out.set(m[1]!, m[2]!)
  return out
}

/** Same-file `{ … }` / `[ … ]` literals and string consts, by name. */
function lookupOf(src: string, literals: ReadonlyMap<string, string>): Lookup {
  const strings = stringConsts(src)
  return (name) => literals.get(name) ?? strings.get(name)
}

/**
 * `[then, else]` of a top-level `cond ? a : b` (the else side may itself be one), or null.
 * Brackets and strings are skipped; `?.` and `??` are not the operator.
 */
function ternary(expr: string): [string, string] | null {
  let depth = 0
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
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if ('([{'.includes(ch)) depth++
    else if (')]}'.includes(ch)) depth--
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

/** `expr` without one pair of parentheses that wraps all of it. */
function unparen(expr: string): string {
  const e = expr.trim()
  return e.startsWith('(') && closing(e, 0) === e.length - 1 ? unparen(e.slice(1, -1)) : e
}

/**
 * Every value an opacity as written can take (`0.6`, `{0.6}`, `"0.6"`, `{ALPHA}`,
 * `{hover ? 1 : ALPHA}`): [1] when absent; a numeric literal or same-file numeric const;
 * both sides of a ternary of those (a hover highlight), so the caller compares the worst
 * case. null when any part is anything else, so the caller reports it instead of
 * comparing the paint as if it were opaque.
 */
function opacityValues(
  raw: string | undefined,
  nums: ReadonlyMap<string, number>
): number[] | null {
  if (raw === undefined) return [1]
  const e = unparen(
    raw
      .trim()
      .replace(/^\{\s*|\s*\}$/g, '')
      .replace(/^(['"`])(.*)\1$/, '$2')
  )
  const branches = ternary(e)
  if (branches) {
    const [a, b] = branches.map((side) => opacityValues(side, nums))
    return a && b ? [...new Set([...a, ...b])] : null
  }
  const value = NUMBER.test(e) ? Number(e) : nums.get(e)
  return value !== undefined && Number.isFinite(value) ? [value] : null
}

/** Every product of an own opacity and an element opacity (null when either is unreadable). */
function alphasOf(own: number[] | null, element: number[] | null): number[] | null {
  if (own === null || element === null) return null
  return [...new Set(own.flatMap((o) => element.map((e) => o * e)))]
}

/** Interpolates two token specs in a color-mix() space as browsers do (null: not modelled). */
function mixIn(
  space: string,
  hue: HueMethod | undefined,
  a: string,
  b: string,
  p: number
): RGB | null {
  if (hue && space !== 'oklch') return null
  if (space === 'srgb') return srgbMix(a, b, p)
  if (/^(?:srgb-linear|xyz|xyz-d50|xyz-d65)$/.test(space)) return linearMix(a, b, p)
  if (space === 'oklab') return oklabMix(a, b, p)
  if (space === 'oklch') return oklchMix(a, b, p, hue)
  return null
}

/**
 * A `var(--color-…)` token, or a color-mix() of two of them in srgb, srgb-linear, xyz
 * (any white point), oklab or oklch (any hue method). Percentages are normalised as CSS
 * does: one omitted is 100% minus the other, both omitted are 50% each, and a sum below
 * 100% makes the result translucent. null for anything else (another space, a non-token
 * operand), so the caller reports the paint instead of skipping it.
 */
function fromCss(value: string | undefined): Colour | null {
  if (!value) return null
  const v = value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
  const token = VAR.exec(v)?.[1]
  if (token) {
    const spec = tokenSpec(css, token)
    return { spec, mix: 1, rgb: oklchToSrgb(spec), alpha: 1 }
  }
  const m = MIX.exec(v.replace(/^color-mix\(in [A-Za-z0-9-]+/i, (h) => h.toLowerCase()))
  if (!m) return null
  const [, space, hue, preA, tokenA, postA, preB, tokenB, postB] = m
  if ((preA && postA) || (preB && postB)) return null
  const given = [preA ?? postA, preB ?? postB].map((x) => (x === undefined ? null : Number(x)))
  const [pa, pb] =
    given[0] === null && given[1] === null
      ? [50, 50]
      : [given[0] ?? 100 - given[1]!, given[1] ?? 100 - given[0]!]
  const sum = pa + pb
  if (!(pa >= 0 && pb >= 0 && pa <= 100 && pb <= 100 && sum > 0)) return null
  const [specA, specB] = [tokenSpec(css, tokenA!), tokenSpec(css, tokenB!)]
  const share = pa / sum
  const rgb = mixIn(space!, hue as HueMethod | undefined, specA, specB, share)
  if (!rgb) return null
  return {
    spec: share >= 0.5 ? specA : specB,
    mix: specA === specB ? 1 : Math.max(share, 1 - share),
    rgb,
    alpha: Math.min(1, sum / 100),
  }
}

/** The palette value a `chartCssVars.key` / `chartTints.key` / `segmentColors[…]` names. */
function paletteValue(obj: string, key: string): string | undefined {
  if (obj === 'chartCssVars') return chartCssVars[key as keyof typeof chartCssVars]
  if (obj === 'chartTints') return chartTints[key as keyof typeof chartTints]
  if (obj === 'segmentColors') return segmentColors[key as keyof typeof segmentColors]
  return undefined
}

/** `obj.key` / `obj['key']` / `obj["key"]` as `[obj, key]`, else null. */
function memberOf(expr: string): [string, string] | null {
  const m = /^([\w$]+)(?:\.([\w$]+)|\[\s*(?:'([^']*)'|"([^"]*)")\s*\])$/.exec(expr.trim())
  return m ? [m[1]!, (m[2] ?? m[3] ?? m[4])!] : null
}

/**
 * Resolves a paint expression to its colour (null when it is not a static token colour):
 * a token or token color-mix() string, also as a template whose interpolations are
 * palette members (`${chartCssVars.chart1}`); a palette member; a member of a same-file
 * map; or a same-file string const (`stroke={TINT}`).
 */
function resolveColour(expr: string, local: Lookup, depth = 0): Colour | null {
  if (depth > 4) return null
  const e = expr
    .trim()
    .replace(/^\{\s*|\s*\}$/g, '')
    .replace(/\s+as\s+[\w.[\]]+$/, '')
  const quoted = /^(['"`])([\s\S]*)\1$/.exec(e)
  if (quoted) {
    let text = quoted[2]!
    if (quoted[1] === '`') {
      let unknown = false
      text = text.replace(/\$\{([^{}]*)\}/g, (_, inner: string) => {
        const ref = memberOf(inner)
        const value = ref ? paletteValue(ref[0], ref[1]) : undefined
        if (value === undefined) unknown = true
        return value ?? ''
      })
      if (unknown) return null
    }
    return fromCss(text)
  }
  if (/^[A-Za-z_$][\w$]*$/.test(e)) {
    const target = local(e)
    return target && /^['"`]/.test(target) ? resolveColour(target, local, depth + 1) : null
  }
  const member = memberOf(e)
  if (!member) return null
  const [obj, key] = member
  const palette = paletteValue(obj, key)
  if (palette !== undefined || /^(?:chartCssVars|chartTints|segmentColors)$/.test(obj)) {
    return fromCss(palette)
  }
  const target = local(obj)
  if (!target?.startsWith('{')) return null
  const value = properties(target).get(key)
  return value ? resolveColour(value, local, depth + 1) : null
}

/** A paint at `alphas`, each scaled by the colour's own alpha. */
function paintOf(colour: Colour, alphas: readonly number[], label: string): Paint {
  return { ...colour, alphas: alphas.map((a) => a * colour.alpha), label }
}

/**
 * A collection entry: a bare paint, or an object whose `color`/`fill` is one. `none`
 * when the entry carries no paint; `unresolved` when it carries one the guard cannot
 * follow (an object paint key, or a bare entry in a list whose other entries are paints);
 * `unresolved-opacity` when its paint resolves but its fillOpacity or opacity does not
 * (both are read and multiplied, as for a series).
 */
type Entry = Paint | 'none' | 'unresolved' | 'unresolved-opacity'

function entryPaint(
  entry: string,
  local: Lookup,
  label: string,
  nums: ReadonlyMap<string, number> = new Map()
): Entry {
  if (entry.startsWith('{')) {
    const props = properties(entry)
    const key = [...props.keys()].find((k) => PAINT_KEYS.has(k))
    if (!key) return 'none'
    const colour = resolveColour(props.get(key)!, local)
    if (!colour) return 'unresolved'
    // The entry is drawn at its fillOpacity times its element opacity, as a series is.
    const alphas = alphasOf(
      opacityValues(props.get('fillOpacity'), nums),
      opacityValues(props.get('opacity'), nums)
    )
    if (alphas === null) return 'unresolved-opacity'
    return paintOf(colour, alphas, label)
  }
  const colour = resolveColour(entry, local)
  return colour ? paintOf(colour, [1], label) : 'none'
}

/**
 * Keys of a style object (one shape's paint and geometry). An object literal whose keys
 * are all style keys is a single paint or style, not a map of series.
 */
const STYLE_KEYS = new Set([
  'fill',
  'stroke',
  'color',
  'fillOpacity',
  'strokeOpacity',
  'opacity',
  'strokeWidth',
  'strokeDasharray',
  'r',
  'fontSize',
  'fontFamily',
  'fontWeight',
  'textAnchor',
  'backgroundColor',
  'border',
  'borderRadius',
  'boxShadow',
  'backdropFilter',
  'padding',
])

interface Collection {
  name: string
  paints: Paint[]
  /** The series of a chart with a Recharts Legend: legend icons are compared too. */
  legend?: boolean
}

/**
 * Colour maps and colour arrays, and `unresolved: NAME.KEY` for every entry of one that
 * carries a paint the guard cannot resolve: a list is never skipped for being partly
 * unresolvable.
 */
function collections(src: string): { found: Collection[]; unresolved: string[] } {
  const literals = constLiterals(src)
  const local = lookupOf(src, literals)
  const nums = numericConsts(src)
  const found: Collection[] = []
  const unresolved: string[] = []
  for (const [name, literal] of literals) {
    const isArray = literal.startsWith('[')
    const props = isArray ? null : properties(literal)
    if (props && props.size > 0 && [...props.keys()].every((k) => STYLE_KEYS.has(k))) continue
    const entries = props
      ? [...props]
      : parts(literal.slice(1, -1)).map((e, i) => [String(i), e] as const)
    if (entries.length < 2) continue
    const results = entries.map(
      ([key, e]) => [`${name}.${key}`, entryPaint(e, local, `${name}.${key}`, nums)] as const
    )
    const paints = results.flatMap(([, r]) => (typeof r === 'object' ? [r] : []))
    const carriesPaint =
      paints.length > 0 || results.some(([, r]) => r === 'unresolved' || r === 'unresolved-opacity')
    if (!carriesPaint) continue
    for (const [label, r] of results) {
      if (r === 'unresolved-opacity') unresolved.push(`unresolved opacity in ${label}`)
      else if (r === 'unresolved' || (r === 'none' && paints.length > 0)) {
        unresolved.push(`unresolved paint in ${label}`)
      }
    }
    if (paints.length > 1) found.push({ name, paints })
  }
  return { found, unresolved }
}

/**
 * Names bound as function or arrow parameters anywhere in `src`, destructured ones
 * included (`(entry, index) =>`, `([segment, color]) =>`, `function F({ fill })`).
 */
function parameterNames(src: string): Set<string> {
  const out = new Set<string>()
  const lists: string[] = []
  for (const m of src.matchAll(/(?<![\w$])([A-Za-z_$][\w$]*)\s*=>/g)) out.add(m[1]!)
  for (const m of src.matchAll(/\)\s*(?::[^=;{}]+)?=>|\bfunction\b[^(]*\(/g)) {
    if (m[0].startsWith('function')) {
      const open = m.index + m[0].length - 1
      lists.push(src.slice(open, closing(src, open) + 1))
      continue
    }
    // Walk back from the `)` to its `(`.
    let depth = 0
    for (let j = m.index; j >= 0; j--) {
      if (src[j] === ')') depth++
      else if (src[j] === '(' && --depth === 0) {
        lists.push(src.slice(j, m.index + 1))
        break
      }
    }
  }
  for (const list of lists) {
    for (const id of list.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)(?!\s*:(?!:))/g)) out.add(id[1]!)
  }
  return out
}

/** A paint drawn in one scope, or why the guard could not read it. */
type Drawn = { paint: Paint } | { problem: string }

/** Index ranges of every `.map(…)` call in `src` (the callback draws once per item). */
function mapRanges(src: string): [number, number][] {
  return [...src.matchAll(/\.map\s*\(/g)].map((m) => {
    const open = m.index + m[0].length - 1
    return [open, closing(src, open)] as [number, number]
  })
}

/**
 * Series of each chart root, and the literal Cell fills of each Pie/Bar/Scatter, plus
 * `unresolved opacity in …` for a compared paint whose opacity the guard cannot read. A
 * scope's paints are compared, and its unreadable opacities reported, only when it draws
 * more than one paint: two or more series or Cells, or a Cell inside a `.map(` (one per
 * item). A lone series with a hover opacity is never compared, so it is not reported.
 */
function drawnTogether(src: string): { found: Collection[]; unresolved: string[] } {
  const literals = constLiterals(src)
  const local = lookupOf(src, literals)
  const params = parameterNames(src)
  /**
   * Why a series or Cell paint the guard cannot resolve is not compared, or null when it
   * must be reported: a member of a callback parameter is a data row's own paint
   * (`entry.color`, `([segment, color]) => … fill={color}`), and an indexed same-file list
   * or map (`COLORS[i % COLORS.length]`, `segmentColors[s]`), or one mapped from a
   * same-file list (`const COLORS = data.map((d) => d.color)`), draws that list's
   * entries; each is compared where it is declared (collections, SEGMENT_GROUPS).
   */
  const comparedElsewhere = (expr: string): boolean => {
    const e = expr.trim().replace(/^\{\s*|\s*\}$/g, '')
    const root = /^([A-Za-z_$][\w$]*)/.exec(e)?.[1]
    if (!root) return false
    if (params.has(root) && local(root) === undefined) return true
    if (!/^[A-Za-z_$][\w$]*\s*\[/.test(e)) return false
    const mappedFrom = new RegExp(
      `\\bconst\\s+${root.replace(/\$/g, '\\$')}\\s*=\\s*([A-Za-z_$][\\w$]*)\\s*\\.map\\(`
    ).exec(src)?.[1]
    return (
      literals.has(root) || root === 'segmentColors' || (!!mappedFrom && literals.has(mappedFrom))
    )
  }
  const nums = numericConsts(src)
  const out: Collection[] = []
  const unresolved: string[] = []
  /**
   * The alphas a series or Cell is drawn at: its fill/strokeOpacity times its element
   * opacity. null when either is present but not a value the guard reads.
   */
  const alphaOf = (attrs: Map<string, string>, key: string): number[] | null =>
    alphasOf(opacityValues(attrs.get(key), nums), opacityValues(attrs.get('opacity'), nums))
  const roots = new Set<string>()
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    if (!/^(?:recharts|@\/components\/charts\/lazy-charts)$/.test(m[2]!)) continue
    for (const spec of m[1]!.split(',')) {
      const [imported, alias] = spec.split(/\s+as\s+/).map((s) => s.trim())
      if (imported && CHART_ROOT.test(imported)) roots.add(alias || imported)
    }
  }
  const scopes = (tag: string) => {
    const found: string[] = []
    const open = new RegExp(`<${tag}(?=[\\s/>])`, 'g')
    for (let m = open.exec(src); m; m = open.exec(src)) {
      const end = src.indexOf(`</${tag}>`, m.index)
      found.push(src.slice(m.index, end === -1 ? undefined : end))
    }
    return found
  }
  /** Compares a scope's paints, and reports its problems, when it draws more than one. */
  const settle = (name: string, drawn: Drawn[], many: boolean, legend?: boolean) => {
    if (drawn.length < 2 && !many) return
    const paints: Paint[] = []
    for (const d of drawn) {
      if ('paint' in d) paints.push(d.paint)
      else unresolved.push(d.problem)
    }
    if (paints.length > 1) out.push({ name, paints, ...(legend === undefined ? {} : { legend }) })
  }
  for (const root of roots) {
    for (const [i, scope] of scopes(root).entries()) {
      const drawn: Drawn[] = []
      for (const [tag, seriesPaint] of Object.entries(SERIES_PAINT)) {
        for (const t of openingTags(scope, tag)) {
          const attrs = jsxAttributes(t)
          if (attrs.get('legendType') === '"none"') continue
          const expr = seriesPaint(attrs)
          if (!expr) continue
          const name = (attrs.get('name') ?? attrs.get('dataKey') ?? '').replace(/^["{]|["}]$/g, '')
          const label = `${tag} ${name}`.trim()
          const colour = resolveColour(expr, local)
          if (!colour) {
            if (!comparedElsewhere(expr)) {
              drawn.push({ problem: `unresolved paint in <${root}> #${i + 1} ${label} ${expr}` })
            }
            continue
          }
          const key =
            strokeless(attrs) || tag === 'Bar' || tag === 'Scatter'
              ? 'fillOpacity'
              : 'strokeOpacity'
          const alphas = alphaOf(attrs, key)
          drawn.push(
            alphas === null
              ? { problem: `unresolved opacity in <${root}> #${i + 1} ${label}` }
              : { paint: paintOf(colour, alphas, label) }
          )
        }
      }
      // A Recharts Legend in the chart, or Recharts' legend markup drawn beside it
      // (DefaultLegendContent): either way the legend icons show the series paints.
      const legend =
        openingTags(scope, 'Legend').length > 0 ||
        openingTags(src, 'DefaultLegendContent').length > 0
      settle(`<${root}> #${i + 1} series`, drawn, false, legend)
    }
  }
  for (const parent of ['Pie', 'Bar', 'Scatter']) {
    for (const [i, scope] of scopes(parent).entries()) {
      const maps = mapRanges(scope)
      let mapped = false
      let from = 0
      const drawn: Drawn[] = []
      for (const t of openingTags(scope, 'Cell')) {
        const at = scope.indexOf(t, from)
        from = at + t.length
        if (maps.some(([a, b]) => at > a && at < b)) mapped = true
        const attrs = jsxAttributes(t)
        const fill = attrs.get('fill')
        if (fill === undefined) continue
        const label = `Cell ${fill}`
        const colour = resolveColour(fill, local)
        if (!colour) {
          if (!comparedElsewhere(fill)) {
            drawn.push({ problem: `unresolved paint in <${parent}> #${i + 1} ${label}` })
          }
          continue
        }
        const alphas = alphaOf(attrs, 'fillOpacity')
        drawn.push(
          alphas === null
            ? { problem: `unresolved opacity in <${parent}> #${i + 1} ${label}` }
            : { paint: paintOf(colour, alphas, label) }
        )
      }
      settle(`<${parent}> #${i + 1} cells`, drawn, mapped)
    }
  }
  return { found: out, unresolved }
}

/**
 * The colour a paint shows over the card: at `alpha` on the plot, or as a legend icon,
 * which drops the fill/strokeOpacity but keeps the colour's own alpha.
 */
function composite(p: Paint, legend: boolean, alpha = 1): RGB {
  const shown = legend ? p.alpha : alpha
  return over(p.rgb, CARD, Math.min(1, Math.max(0, shown)))
}

/** True when `p` is the file's listed legend exemption (series name and exact paint). */
function legendExempt(file: string, p: Paint): boolean {
  const entry = LEGEND_SAME_SWATCH.get(file)
  return (
    !!entry &&
    p.label.endsWith(` ${entry.name}`) &&
    p.spec === entry.spec &&
    p.mix === 1 &&
    p.alphas.length === 1 &&
    p.alphas[0] === entry.fillOpacity
  )
}

/**
 * `name: …` for chart-1 drawn with chart-5, and for every pair of paints (and, for a
 * chart with a Legend, legend icons) closer than MIN_DELTA_E over the card. A pair whose
 * paints can each take several alphas is measured at its closest combination. A distance
 * that is not a number (a NaN alpha) is a violation, not a pass.
 */
function violations(c: Collection, file = 'src/seeded.tsx'): string[] {
  const out: string[] = []
  const navy1 = c.paints.find((p) => p.spec === CHART_1)
  const navy5 = c.paints.find((p) => p.spec === CHART_5)
  if (navy1 && navy5) out.push(`${c.name}: chart-1 with chart-5 ${navy1.label} | ${navy5.label}`)
  /** The smallest distance over every alpha pair (NaN when any is NaN). */
  const close = (a: Paint, b: Paint, legend: boolean) => {
    let min = Number.POSITIVE_INFINITY
    for (const x of a.alphas) {
      for (const y of b.alphas) {
        const d = deltaEOk(composite(a, legend, x), composite(b, legend, y))
        if (Number.isNaN(d)) return d
        min = Math.min(min, d)
      }
    }
    return min
  }
  for (let i = 0; i < c.paints.length; i++) {
    for (let j = i + 1; j < c.paints.length; j++) {
      const [a, b] = [c.paints[i]!, c.paints[j]!]
      const plot = close(a, b, false)
      if (!(plot >= MIN_DELTA_E)) {
        out.push(`${c.name}: ${a.label} ~ ${b.label} (OKLab ΔE ${plot.toFixed(3)})`)
      }
      if (!c.legend || legendExempt(file, a) || legendExempt(file, b)) continue
      const icon = close(a, b, true)
      if (!(icon >= MIN_DELTA_E)) {
        out.push(`${c.name}: legend ${a.label} ~ ${b.label} (OKLab ΔE ${icon.toFixed(3)})`)
      }
    }
  }
  return out
}

function scan(src: string, file?: string): string[] {
  const clean = stripComments(src)
  const lists = collections(clean)
  const drawn = drawnTogether(clean)
  return [
    ...lists.unresolved,
    ...drawn.unresolved,
    ...[...lists.found, ...drawn.found].flatMap((c) => violations(c, file)),
  ]
}

describe('series paints drawn together are distinct', () => {
  it('chart source is clean', () => {
    const offenders: string[] = []
    let checked = 0
    for (const root of ROOTS) {
      for (const file of walk(root)) {
        const src = stripComments(readFileSync(file, 'utf8'))
        checked += collections(src).found.length + drawnTogether(src).found.length
        for (const hit of scan(src, rel(file))) offenders.push(`${rel(file)}: ${hit}`)
      }
    }
    expect(checked).toBeGreaterThan(30)
    expect(offenders).toEqual([])
  })

  it('every legend exemption matches a series in its file', () => {
    for (const [file, { name, fillOpacity }] of LEGEND_SAME_SWATCH) {
      const series = drawnTogether(stripComments(readFileSync(file, 'utf8'))).found.flatMap((c) =>
        c.legend ? c.paints : []
      )
      expect(
        series.some((p) => legendExempt(file, p)),
        `${file}: no legend series "${name}" painted chart-1 at fillOpacity ${fillOpacity}`
      ).toBe(true)
    }
  })

  it('segmentColors groups partition the keys and are distinct within a group', () => {
    const grouped = Object.values(SEGMENT_GROUPS).flat()
    expect([...grouped].sort()).toEqual(Object.keys(segmentColors).sort())
    for (const [group, names] of Object.entries(SEGMENT_GROUPS)) {
      const c: Collection = {
        name: `segmentColors.${group}`,
        paints: names.map((n) => paintOf(fromCss(segmentColors[n])!, [1], n)),
      }
      expect(violations(c)).toEqual([])
    }
  })
})

describe('the series-paint guard catches what it is meant to', () => {
  it.each([
    ['alias map', 'const seriesColors = { a: chartCssVars.success, b: chartCssVars.secondary }'],
    ['array', 'const COLORS = [chartCssVars.primary, chartCssVars.chart1, chartCssVars.chart3]'],
    [
      'data rows',
      "const data = [{ name: 'a', color: 'var(--color-success)' }, { name: 'b', color: chartCssVars.chart2 }]",
    ],
    [
      'paint objects',
      'const P = { a: { fill: chartCssVars.chart2, fillOpacity: 0.7 }, b: { fill: chartCssVars.secondary, fillOpacity: 0.7 } }',
    ],
    [
      'segmentColors refs',
      "const s = { a: segmentColors.Champions, b: segmentColors['Certified Partners'] }",
    ],
    [
      'quoted keys',
      `const s = { "Can't Lose": segmentColors["Can't Lose"], low: segmentColors.low }`,
    ],
    [
      'inline series',
      "import { LazyLineChart as LineChart } from '@/components/charts/lazy-charts'\n<LineChart><Line stroke={chartCssVars.success} /><Line stroke={chartCssVars.chart2} /></LineChart>",
    ],
    [
      'series via local map',
      'import { LineChart } from \'recharts\'\nconst c = { a: chartCssVars.positive, b: chartCssVars.transactions }\n<LineChart><Line stroke={c.a} /><Area stroke="none" fill={chartCssVars.chart1} /></LineChart>',
    ],
    [
      'literal cells',
      '<Pie data={d}><Cell fill={chartCssVars.primary} /><Cell fill={chartCssVars.neutral} /></Pie>',
    ],
    [
      'chart-1 next to chart-5',
      "const C = [chartCssVars.chart2, chartCssVars.chart1, 'var(--color-chart-5)']",
    ],
    [
      'chart-1 and chart-5 at opposite ends',
      "const C = [chartCssVars.chart1, chartCssVars.chart2, 'var(--color-chart-5)']",
    ],
    [
      'chart-1 and chart-5 in one map, via a chart-1 alias',
      "const seriesColors = { a: chartCssVars.revenue, b: chartCssVars.chart3, c: 'var(--color-chart-5)' }",
    ],
    [
      'chart-1 and chart-5 as series of one plot',
      'import { LineChart } from \'recharts\'\n<LineChart><Line stroke={chartCssVars.primary} /><Line stroke={chartCssVars.chart2} /><Line stroke="var(--color-chart-5)" /></LineChart>',
    ],
    [
      'a tint too close to its token',
      'const P = [{ fill: chartCssVars.chart3, fillOpacity: 1 }, { fill: chartCssVars.chart3, fillOpacity: 0.9 }]',
    ],
    [
      'a chartTints mix next to the opacity tint it resembles',
      '<Pie data={d}><Cell fill={chartTints.chart1} /><Cell fill={chartCssVars.chart1} fillOpacity={0.6} /></Pie>',
    ],
    [
      'an opacity tint whose legend icon repeats its token',
      "import { LineChart } from 'recharts'\n<LineChart><Legend {...legendProps} /><Line stroke={chartCssVars.chart2} /><Line stroke={chartCssVars.chart2} strokeOpacity={0.6} /></LineChart>",
    ],
    [
      'a range band in a legend outside the listed charts',
      'import { LineChart } from \'recharts\'\n<LineChart><Legend {...legendProps} /><Area stroke="none" fill={chartCssVars.chart1} fillOpacity={0.12} name="Confidence Interval" /><Line stroke={chartCssVars.chart1} /></LineChart>',
    ],
    [
      'rows built in a ternary',
      'const rows = flag ? [{ color: chartCssVars.chart2 }, { color: chartCssVars.success }] : []',
    ],
    [
      'rows behind ??',
      'const rows = data ?? [{ fill: chartCssVars.chart1 }, { fill: chartCssVars.primary }]',
    ],
    ['a partly unresolvable map', "const seriesColors = { a: chartCssVars.chart1, b: pick('b') }"],
    [
      'rows with an unresolvable paint',
      "const rows = [{ name: 'a', color: chartCssVars.chart1 }, { name: 'b', color: entry.color }]",
    ],
    [
      'an unresolvable branch',
      'const rows = flag\n  ? [{ color: chartCssVars.chart1 }, { color: shade(1) }]\n  : []',
    ],
    [
      'a list opacity the guard cannot read',
      'const P = [{ fill: chartCssVars.chart3, fillOpacity: 1 }, { fill: chartCssVars.chart3, fillOpacity: ALPHA }]',
    ],
    [
      'a computed list opacity',
      'const P = [{ fill: chartCssVars.chart3, fillOpacity: 1 }, { fill: chartCssVars.chart3, fillOpacity: 0.6 * k }]',
    ],
    [
      'a list opacity const too close to its token',
      'const ALPHA = 0.9\nconst P = [{ fill: chartCssVars.chart3, fillOpacity: 1 }, { fill: chartCssVars.chart3, fillOpacity: ALPHA }]',
    ],
    [
      'an Area fillOpacity the guard cannot read',
      'import { LineChart } from \'recharts\'\n<LineChart><Area stroke="none" fill={chartCssVars.chart3} fillOpacity={ALPHA} /><Line stroke={chartCssVars.chart1} /></LineChart>',
    ],
    [
      'a Line strokeOpacity the guard cannot read',
      "import { LineChart } from 'recharts'\n<LineChart><Line stroke={chartCssVars.chart3} strokeOpacity={ALPHA} /><Line stroke={chartCssVars.chart1} /></LineChart>",
    ],
    [
      'a series element opacity the guard cannot read',
      "import { BarChart } from 'recharts'\n<BarChart><Bar fill={chartCssVars.chart3} opacity={fade} /><Bar fill={chartCssVars.chart1} /></BarChart>",
    ],
    [
      'a Cell fillOpacity read from the data',
      '<Pie data={d}><Cell fill={chartCssVars.chart3} /><Cell fill={chartCssVars.chart1} fillOpacity={entry.fillOpacity} /></Pie>',
    ],
    // WR-01: a list entry's opacity is multiplied into its fillOpacity, and must resolve.
    [
      'a list entry whose element opacity makes it a near-duplicate tint',
      'const P = [{ fill: chartTints.chart1 }, { fill: chartCssVars.chart1, fillOpacity: 1, opacity: 0.6 }]',
    ],
    [
      'a list entry whose element opacity the guard cannot read',
      'const P = [{ fill: chartTints.chart1 }, { fill: chartCssVars.chart1, fillOpacity: 1, opacity: ALPHA }]',
    ],
    // WR-05: a hover-style ternary is compared at its worst case, and a mapped Cell draws
    // one paint per item, so its unreadable opacity is reported.
    [
      'a hover opacity whose dimmed side is too close to its token',
      "import { LineChart } from 'recharts'\n<LineChart><Line stroke={chartCssVars.chart3} /><Line stroke={chartCssVars.chart3} strokeOpacity={dim ? 0.95 : 0.5} /></LineChart>",
    ],
    [
      'a mapped Cell whose opacity the guard cannot read',
      '<Pie data={d}>{d.map((e, i) => <Cell key={i} fill={chartCssVars.chart1} fillOpacity={e.fillOpacity} />)}</Pie>',
    ],
    [
      'a series opacity const too close to its token',
      "import { LineChart } from 'recharts'\nconst ALPHA = 0.9\n<LineChart><Line stroke={chartCssVars.chart3} /><Line stroke={chartCssVars.chart3} strokeOpacity={ALPHA} /></LineChart>",
    ],
    // WR-02: paints held in consts, templates and two-token mixes are resolved and compared;
    // a series or Cell paint the guard cannot read fails instead of being skipped.
    [
      'a tint const too close to its token',
      "import { LineChart } from 'recharts'\nconst TINT = 'color-mix(in srgb, var(--color-chart-1) 95%, var(--color-card))'\n<LineChart><Line stroke={chartCssVars.chart1} /><Line stroke={TINT} /></LineChart>",
    ],
    [
      'a two-token oklab mix too close to one of its tokens',
      '<Pie data={d}><Cell fill={chartCssVars.chart2} /><Cell fill="color-mix(in oklab, var(--color-chart-2) 95%, var(--color-chart-4))" /></Pie>',
    ],
    [
      'a template mix of a palette token too close to that token',
      `import { LineChart } from 'recharts'\n<LineChart><Line stroke={chartCssVars.chart1} /><Line stroke={\`color-mix(in srgb, \${chartCssVars.chart1} 95%, var(--color-card))\`} /></LineChart>`,
    ],
    [
      'a list entry held in a tint const',
      "const TINT = 'color-mix(in srgb,var(--color-chart-2) 95%,var(--color-card))'\nconst P = [chartCssVars.chart2, TINT]",
    ],
    [
      'a translucent mix (percentages under 100%) too close to its token',
      'import { BarChart } from \'recharts\'\n<BarChart><Bar fill={chartCssVars.chart3} /><Bar fill="color-mix(in srgb, var(--color-chart-3) 48%, var(--color-chart-3) 48%)" /></BarChart>',
    ],
    [
      'a series paint returned by a helper',
      "import { LineChart } from 'recharts'\n<LineChart><Line stroke={chartCssVars.chart1} /><Line stroke={pickColour(2)} /></LineChart>",
    ],
    [
      'a series paint imported from another module',
      "import { LineChart } from 'recharts'\nimport { TINT } from './tints'\n<LineChart><Line stroke={chartCssVars.chart1} /><Line stroke={TINT} /></LineChart>",
    ],
    [
      'a mix in a space the guard does not model',
      'import { LineChart } from \'recharts\'\n<LineChart><Line stroke={chartCssVars.chart1} /><Line stroke="color-mix(in hsl, var(--color-chart-1) 60%, var(--color-chart-2))" /></LineChart>',
    ],
    [
      'a Cell paint the guard cannot read',
      '<Pie data={d}><Cell fill={chartCssVars.chart1} /><Cell fill={shade(2)} /></Pie>',
    ],
    [
      'one paint at two opacities beside a DefaultLegendContent legend',
      "import { RadarChart, DefaultLegendContent } from 'recharts'\n<RadarChart><Radar stroke={chartCssVars.chart1} /><Radar stroke={chartCssVars.chart1} strokeOpacity={0.4} /></RadarChart>\n<DefaultLegendContent {...legendProps} payload={payload} />",
    ],
  ])('flags %s', (_name, seeded) => {
    expect(scan(seeded)).not.toEqual([])
  })

  it.each([
    ['distinct map', 'const seriesColors = { a: chartCssVars.chart1, b: chartCssVars.chart2 }'],
    [
      'tint of a token',
      'const P = [{ fill: chartCssVars.chart2, fillOpacity: 1 }, { fill: chartCssVars.chart2, fillOpacity: 0.7 }]',
    ],
    [
      'a chartTints mix in a legend next to its token',
      "import { LineChart } from 'recharts'\n<LineChart><Legend {...legendProps} /><Line stroke={chartCssVars.chart1} /><Line stroke={chartTints.chart1} /></LineChart>",
    ],
    [
      'helper Area hidden from the legend',
      'import { LineChart } from \'recharts\'\n<LineChart><Area stroke="none" fill={chartCssVars.chart1} legendType="none" /><Line stroke={chartCssVars.chart1} /></LineChart>',
    ],
    [
      'range band tint next to its line',
      'import { LineChart } from \'recharts\'\n<LineChart><Area stroke="none" fill={chartCssVars.chart1} fillOpacity={0.12} /><Line stroke={chartCssVars.chart1} /></LineChart>',
    ],
    ['non-paint config', "const margins = { top: 10, left: 'auto' }"],
    ['one style object', 'const dot = { fill: chartCssVars.chart1, strokeWidth: 2, r: 4 }'],
    ['one paint object', 'const FALLBACK = { fill: chartCssVars.chart4, fillOpacity: 1 }'],
    ['a ternary of non-paint literals', 'const m = wide ? { top: 10 } : { top: 4 }'],
    [
      'a distinct ternary list',
      'const rows = flag\n  ? [{ color: chartCssVars.chart1 }, { color: chartCssVars.chart2 }]\n  : []\nconst other = 1',
    ],
    [
      'a tint opacity read from a same-file const',
      'const ALPHA: number = 0.7\nconst P = [{ fill: chartCssVars.chart2, fillOpacity: 1 }, { fill: chartCssVars.chart2, fillOpacity: ALPHA }]',
    ],
    [
      'a range band opacity read from a same-file const',
      'import { LineChart } from \'recharts\'\nconst BAND = 0.12 as const\n<LineChart><Area stroke="none" fill={chartCssVars.chart1} fillOpacity={BAND} /><Line stroke={chartCssVars.chart1} /></LineChart>',
    ],
    [
      'an opacity on a Cell whose paint comes from the data',
      '<Pie data={d}>{d.map((entry) => <Cell key={entry.name} fill={entry.color} fillOpacity={entry.fillOpacity} />)}<Cell fill={chartCssVars.chart1} /></Pie>',
    ],
    // WR-05: a lone series is never compared, so its hover opacity need not resolve.
    [
      'a lone series with a hover opacity',
      "import { BarChart } from 'recharts'\n<BarChart><Bar fill={chartCssVars.chart1} fillOpacity={hover ? 1 : 0.6} /></BarChart>",
    ],
    [
      'a lone series with an opacity read from state',
      "import { BarChart } from 'recharts'\n<BarChart><Bar fill={chartCssVars.chart1} fillOpacity={state.opacity} /></BarChart>",
    ],
    [
      'a series dimmed on hover, distinct from its neighbour at every alpha',
      "import { LineChart } from 'recharts'\n<LineChart><Line stroke={chartCssVars.chart1} strokeOpacity={dim ? 0.6 : 1} /><Line stroke={chartCssVars.chart2} /></LineChart>",
    ],
    [
      'a mapped Cell with a hover opacity',
      '<Pie data={d}>{d.map((e, i) => <Cell key={i} fill={chartCssVars.chart1} fillOpacity={i === active ? 1 : 0.5} />)}</Pie>',
    ],
    // WR-02: resolved consts and mixes that are distinct, and data paints compared where
    // their rows are declared.
    [
      'a distinct tint const',
      "import { LineChart } from 'recharts'\nconst TINT = 'color-mix(in srgb, var(--color-chart-1) 60%, var(--color-card))'\n<LineChart><Line stroke={chartCssVars.chart2} /><Line stroke={TINT} /></LineChart>",
    ],
    [
      'a distinct two-token oklch mix',
      'import { LineChart } from \'recharts\'\n<LineChart><Line stroke={chartCssVars.chart1} /><Line stroke="color-mix(in oklch, var(--color-chart-1) 50%, var(--color-chart-3))" /><Line stroke={chartCssVars.chart2} /></LineChart>',
    ],
    [
      'Scatter paints from a destructured map callback',
      "import { ScatterChart } from 'recharts'\nconst C = { a: chartCssVars.chart1, b: chartCssVars.chart2 }\n<ScatterChart>{Object.entries(C).map(([segment, color]) => <Scatter key={segment} fill={color} />)}</ScatterChart>",
    ],
    [
      'Cell paints indexed from a list mapped off same-file rows',
      'const data = [{ color: chartCssVars.chart1 }, { color: chartCssVars.chart2 }]\nconst COLORS = data.map((d) => d.color)\n<Pie data={data}>{data.map((_, index) => <Cell key={index} fill={COLORS[index % COLORS.length]} />)}</Pie>',
    ],
  ])('passes %s', (_name, clean) => {
    expect(scan(clean)).toEqual([])
  })

  it('reports the opacity it cannot read, and fails a NaN distance', () => {
    expect(
      scan(
        'const P = [{ fill: chartCssVars.chart3, fillOpacity: 1 }, { fill: chartCssVars.chart3, fillOpacity: ALPHA }]'
      )
    ).toEqual(['unresolved opacity in P.1'])
    expect(
      scan(
        'const P = [{ fill: chartTints.chart1 }, { fill: chartCssVars.chart1, fillOpacity: 1, opacity: ALPHA }]'
      )
    ).toEqual(['unresolved opacity in P.1'])
    expect(
      scan(
        "import { LineChart } from 'recharts'\n<LineChart><Line stroke={chartCssVars.chart3} strokeOpacity={ALPHA} /><Line stroke={chartCssVars.chart1} /></LineChart>"
      )
    ).toEqual(['unresolved opacity in <LineChart> #1 Line'])
    // The reviewer's repro: chart-3 against chart-3 at a NaN alpha used to compare as
    // `NaN < MIN_DELTA_E` (false) and pass.
    const chart3 = fromCss(chartCssVars.chart3)!
    const c: Collection = {
      name: 'seeded',
      paints: [paintOf(chart3, [1], 'a'), paintOf(chart3, [Number.NaN], 'b')],
    }
    expect(violations(c)).toEqual(['seeded: a ~ b (OKLab ΔE NaN)'])
  })

  it('models a chartTints mix the way browsers compute it', () => {
    // Chromium, Firefox and WebKit resolve chartTints.chart1 to
    // color(srgb 0.3497 0.5357 0.6758): the out-of-gamut chart-1 is mixed unclipped.
    const rgb = srgbMix(CHART_1, CARD_SPEC, 0.6)
    expect(rgb.map((v) => Math.round(v * 255))).toEqual([89, 137, 172])
    expect(fromCss(chartTints.chart1)).toEqual({ spec: CHART_1, mix: 0.6, rgb, alpha: 1 })
  })

  it('models every color-mix space it reads the way browsers compute it', () => {
    // Chromium, Firefox and WebKit, measured with page.setContent and a 1x1 canvas.
    const rgb = (value: string) =>
      fromCss(value)!.rgb.map((v) => Math.round(v * 255)) as [number, number, number]
    expect(rgb('color-mix(in oklab, var(--color-chart-2) 95%, var(--color-chart-4))')).toEqual([
      47, 100, 52,
    ])
    expect(rgb('color-mix(in oklch, var(--color-chart-1) 50%, var(--color-chart-3))')).toEqual([
      122, 56, 114,
    ])
    expect(
      rgb('color-mix(in oklch longer hue, var(--color-chart-1) 50%, var(--color-chart-3))')
    ).toEqual([0, 103, 50])
    for (const space of ['srgb-linear', 'xyz', 'xyz-d65', 'xyz-d50']) {
      expect(rgb(`color-mix(in ${space}, var(--color-chart-1) 60%, var(--color-card))`)).toEqual([
        167, 174, 189,
      ])
    }
    const translucent = fromCss(
      'color-mix(in srgb, var(--color-chart-1) 40%, var(--color-chart-2) 40%)'
    )
    expect(translucent?.alpha).toBeCloseTo(0.8)
    expect(translucent?.spec).toBe(CHART_1)
    expect(fromCss('color-mix(in hsl, var(--color-chart-1) 50%, var(--color-chart-3))')).toBeNull()
  })

  it('sees the deal-funnel stage bars built in a ternary', () => {
    const src = stripComments(
      readFileSync('src/app/projects/deal-funnel/_components/DealFunnelPageContent.tsx', 'utf8')
    )
    const stages = collections(src).found.find((c) => c.name === 'stageConversions')
    expect(stages?.paints).toHaveLength(4)
  })

  it('exempts only the listed range band, at its listed paint', () => {
    const file = 'src/app/projects/customer-lifetime-value/_components/CLVTrendChart.tsx'
    const band = (opacity: string) =>
      `import { LineChart } from 'recharts'\n<LineChart><Legend {...legendProps} /><Area stroke="none" fill={chartCssVars.chart1} fillOpacity={${opacity}} name="Confidence Interval" /><Line stroke={chartCssVars.chart1} /></LineChart>`
    expect(scan(band('0.12'), file)).toEqual([])
    expect(scan(band('0.2'), file)).not.toEqual([])
  })
})
