// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { chartCssVars, segmentColors } from '@/lib/charts'
import { readGlobalsCss, tokenSpec } from './color-math'
import { jsxAttributes, openingTags, rel, stripComments, walk } from './source-scan'

/**
 * Series paints are told apart by colour. Several chartCssVars keys are aliases of one
 * colour (success = secondary = chart2, …), so two different key names can still draw
 * two series in the same colour. This guard resolves every series paint to its token's
 * oklch value, with its opacity as part of the paint, and requires the paints that are
 * drawn together to be pairwise distinct:
 * - colour maps (`seriesColors`, `CHANNEL_PAINTS`, …) and colour arrays (`BAR_COLORS`,
 *   `SLICE_PAINTS`, data rows carrying `color`/`fill`);
 * - the series of one chart (Line/Radar stroke, Bar/Scatter fill, Area stroke or fill);
 * - literal Cell fills inside one Pie/Bar/Scatter;
 * - the segmentColors groups that are drawn together.
 * chart-1 and chart-5 (both navy) are never neighbours in an ordered array, and for a
 * pie the last slice is also the first slice's neighbour.
 */

const css = readGlobalsCss()
const ROOTS = ['src/app/projects', 'src/components/charts']

const VAR = /^var\((--color-[a-z0-9-]+)\)$/
const NAVY = new Set([tokenSpec(css, '--color-chart-1'), tokenSpec(css, '--color-chart-5')])
const PAINT_KEYS = new Set(['color', 'fill'])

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

/** Index of the bracket that closes the one at `start`, skipping quoted strings. */
function closing(src: string, start: number): number {
  const open = src[start]!
  const close = open === '{' ? '}' : open === '[' ? ']' : ')'
  let depth = 0
  let quote: string | null = null
  for (let i = start; i < src.length; i++) {
    const ch = src[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === open) depth++
    else if (ch === close && --depth === 0) return i
  }
  return src.length - 1
}

/** Top-level comma-separated parts of a literal body (brackets and strings respected). */
function parts(body: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote: string | null = null
  let last = 0
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if ('{[('.includes(ch)) depth++
    else if ('}])'.includes(ch)) depth--
    else if (ch === ',' && depth === 0) {
      out.push(body.slice(last, i).trim())
      last = i + 1
    }
  }
  out.push(body.slice(last).trim())
  return out.filter(Boolean)
}

/** `key: value` pairs of an object literal `{ … }` (quoted keys unquoted). */
function properties(literal: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const part of parts(literal.slice(1, -1))) {
    const m = /^(?:'([^']*)'|"([^"]*)"|([\w$]+))\s*:\s*([\s\S]+)$/.exec(part)
    if (m) out.set((m[1] ?? m[2] ?? m[3])!, m[4]!.trim())
  }
  return out
}

/** Every `const NAME = { … }` / `const NAME: T = [ … ]` literal in `src`. */
function constLiterals(src: string): Map<string, string> {
  const out = new Map<string, string>()
  const decl = /\bconst\s+([\w$]+)\s*(?::[^=]+)?=\s*(?=[[{])/g
  for (let m = decl.exec(src); m; m = decl.exec(src)) {
    const start = m.index + m[0].length
    out.set(m[1]!, src.slice(start, closing(src, start) + 1))
  }
  return out
}

interface Paint {
  /** oklch spec of the token, or the raw expression when it is not a token. */
  spec: string
  opacity: number
  label: string
}

type Lookup = (name: string) => string | undefined

/** Resolves a paint expression to its token spec (null when it is not a static token). */
function resolveSpec(expr: string, local: Lookup, depth = 0): string | null {
  const e = expr
    .trim()
    .replace(/^\{\s*|\s*\}$/g, '')
    .replace(/\s+as\s+[\w.[\]]+$/, '')
  const literal = /^['"`](var\(--color-[a-z0-9-]+\))['"`]$/.exec(e)?.[1]
  const fromVar = (v: string | undefined) => {
    const name = v ? VAR.exec(v)?.[1] : undefined
    return name ? tokenSpec(css, name) : null
  }
  if (literal) return fromVar(literal)
  const member = /^([\w$]+)(?:\.([\w$]+)|\[\s*(?:'([^']*)'|"([^"]*)")\s*\])$/.exec(e)
  if (!member) return null
  const [, obj, dotKey, singleKey, doubleKey] = member
  const key = (dotKey ?? singleKey ?? doubleKey)!
  if (obj === 'chartCssVars') return fromVar(chartCssVars[key as keyof typeof chartCssVars])
  if (obj === 'segmentColors') return fromVar(segmentColors[key as keyof typeof segmentColors])
  const target = local(obj!)
  if (!target || depth > 4 || !target.startsWith('{')) return null
  const value = properties(target).get(key)
  return value ? resolveSpec(value, local, depth + 1) : null
}

/** A collection entry: a bare paint, or an object whose `color`/`fill` is one. */
function entryPaint(entry: string, local: Lookup, label: string): Paint | null {
  if (entry.startsWith('{')) {
    const props = properties(entry)
    const key = [...props.keys()].find((k) => PAINT_KEYS.has(k))
    if (!key) return null
    const spec = resolveSpec(props.get(key)!, local)
    if (!spec) return null
    const opacity = Number(props.get('fillOpacity') ?? props.get('opacity') ?? 1)
    return { spec, opacity, label }
  }
  const spec = resolveSpec(entry, local)
  return spec ? { spec, opacity: 1, label } : null
}

interface Collection {
  name: string
  paints: Paint[]
  /** Ordered (array) collections are also checked for chart-1 / chart-5 neighbours. */
  ordered: boolean
  /** Pie collections: the last entry also touches the first. */
  circular: boolean
}

/** Colour maps and colour arrays: literals whose every entry resolves to a paint. */
function collections(src: string): Collection[] {
  const literals = constLiterals(src)
  const local: Lookup = (name) => literals.get(name)
  const out: Collection[] = []
  const isPie = /<Pie\b/.test(src)
  for (const [name, literal] of literals) {
    const ordered = literal.startsWith('[')
    const entries = ordered
      ? parts(literal.slice(1, -1)).map((e, i) => [String(i), e] as const)
      : [...properties(literal)]
    if (entries.length < 2) continue
    const paints = entries.map(([key, e]) => entryPaint(e, local, `${name}.${key}`))
    if (paints.some((p) => p === null)) continue
    out.push({ name, paints: paints as Paint[], ordered, circular: ordered && isPie })
  }
  return out
}

/** Series of each chart root, and the literal Cell fills of each Pie/Bar/Scatter. */
function drawnTogether(src: string): Collection[] {
  const literals = constLiterals(src)
  const local: Lookup = (name) => literals.get(name)
  const out: Collection[] = []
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
  for (const root of roots) {
    for (const [i, scope] of scopes(root).entries()) {
      const paints: Paint[] = []
      for (const [tag, paintOf] of Object.entries(SERIES_PAINT)) {
        for (const t of openingTags(scope, tag)) {
          const attrs = jsxAttributes(t)
          if (attrs.get('legendType') === '"none"') continue
          const expr = paintOf(attrs)
          const spec = expr ? resolveSpec(expr, local) : null
          if (!spec) continue
          const opacity = Number(
            /^\{([\d.]+)\}$/.exec(
              attrs.get(
                strokeless(attrs) || tag === 'Bar' || tag === 'Scatter'
                  ? 'fillOpacity'
                  : 'strokeOpacity'
              ) ?? ''
            )?.[1] ?? 1
          )
          paints.push({
            spec,
            opacity,
            label: `${tag} ${attrs.get('name') ?? attrs.get('dataKey') ?? ''}`,
          })
        }
      }
      if (paints.length > 1) {
        out.push({ name: `<${root}> #${i + 1} series`, paints, ordered: false, circular: false })
      }
    }
  }
  for (const parent of ['Pie', 'Bar', 'Scatter']) {
    for (const [i, scope] of scopes(parent).entries()) {
      const paints = openingTags(scope, 'Cell')
        .map((t) => {
          const attrs = jsxAttributes(t)
          const spec = resolveSpec(attrs.get('fill') ?? '', local)
          const opacity = Number(/^\{([\d.]+)\}$/.exec(attrs.get('fillOpacity') ?? '')?.[1] ?? 1)
          return spec ? { spec, opacity, label: `Cell ${attrs.get('fill')}` } : null
        })
        .filter((p): p is Paint => p !== null)
      if (paints.length > 1) {
        out.push({
          name: `<${parent}> #${i + 1} cells`,
          paints,
          ordered: true,
          circular: parent === 'Pie',
        })
      }
    }
  }
  return out
}

const key = (p: Paint) => `${p.spec}@${p.opacity}`

/** `name: a = b` for every repeated paint and every chart-1/chart-5 neighbour pair. */
function violations(c: Collection): string[] {
  const out: string[] = []
  const seen = new Map<string, string>()
  for (const p of c.paints) {
    const prior = seen.get(key(p))
    if (prior) out.push(`${c.name}: ${prior} = ${p.label} (${key(p)})`)
    else seen.set(key(p), p.label)
  }
  if (c.ordered) {
    const n = c.paints.length
    const pairs = n > 2 && c.circular ? n : n - 1
    for (let i = 0; i < pairs; i++) {
      const [a, b] = [c.paints[i]!, c.paints[(i + 1) % n]!]
      if (a.spec !== b.spec && NAVY.has(a.spec) && NAVY.has(b.spec)) {
        out.push(`${c.name}: chart-1/chart-5 neighbours ${a.label} | ${b.label}`)
      }
    }
  }
  return out
}

function scan(src: string): string[] {
  const clean = stripComments(src)
  return [...collections(clean), ...drawnTogether(clean)].flatMap(violations)
}

describe('series paints drawn together are distinct', () => {
  it('chart source is clean', () => {
    const offenders: string[] = []
    let checked = 0
    for (const root of ROOTS) {
      for (const file of walk(root)) {
        const src = stripComments(readFileSync(file, 'utf8'))
        checked += collections(src).length + drawnTogether(src).length
        for (const hit of scan(src)) offenders.push(`${rel(file)}: ${hit}`)
      }
    }
    expect(checked).toBeGreaterThan(30)
    expect(offenders).toEqual([])
  })

  it('segmentColors groups partition the keys and are distinct within a group', () => {
    const grouped = Object.values(SEGMENT_GROUPS).flat()
    expect([...grouped].sort()).toEqual(Object.keys(segmentColors).sort())
    for (const [group, names] of Object.entries(SEGMENT_GROUPS)) {
      const c: Collection = {
        name: `segmentColors.${group}`,
        paints: names.map((n) => ({
          spec: tokenSpec(css, VAR.exec(segmentColors[n])![1]!),
          opacity: 1,
          label: n,
        })),
        ordered: false,
        circular: false,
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
      'const C = [chartCssVars.chart2, chartCssVars.chart1, chartCssVars.chart5]',
    ],
    [
      'pie wraparound',
      'const C = [chartCssVars.chart1, chartCssVars.chart2, chartCssVars.chart5]\n<Pie>{d.map((_, i) => <Cell fill={C[i]} />)}</Pie>',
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
      'bar array ends are not neighbours',
      'const C = [chartCssVars.chart1, chartCssVars.chart2, chartCssVars.chart5]',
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
  ])('passes %s', (_name, clean) => {
    expect(scan(clean)).toEqual([])
  })
})
