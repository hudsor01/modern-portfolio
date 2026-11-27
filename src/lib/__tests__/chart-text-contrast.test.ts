// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { chartCssVars, chartTints, segmentColors } from '@/lib/charts'
import { contrast, oklchToSrgb, over, readGlobalsCss, tokenSpec, type RGB } from './color-math'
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
  'chart5',
  'revenue',
  'transactions',
  'commissions',
  'cac',
  'ltv',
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
  const card = oklchToSrgb(tokenSpec(css, '--color-card'))
  return over(oklchToSrgb(tokenSpec(css, tint[1]!)), card, Number(tint[2]) / 100)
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

/** Comment-stripped source of an `@/` or relative module imported by `file`, or null. */
function importedSource(spec: string, file: string): string | null {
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
  return target ? stripComments(readFileSync(target, 'utf8')) : null
}

/**
 * The source a `content=` tooltip renders. A reference is resolved: a component element
 * (`{<Name … />}`), or any identifier or member expression (`{Name}`, `{renderTip}`,
 * `{tips.revenue}`), looked up in the file, then through its `@/` or relative import
 * (named, or a namespace import for a member expression). null when the reference cannot
 * be found. Anything else (an inline function, intrinsic markup) is its own source.
 */
function contentSource(value: string, src: string, file: string): string | null {
  const element = /^\{\s*<([A-Z][\w$]*)(?=[\s/>])/.exec(value)?.[1]
  const reference = /^\{\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\}$/.exec(value)?.[1]
  const path = element ?? reference
  if (!path) return value
  const [root, member] = path.split('.') as [string, string | undefined]
  const local = declaration(src, root)
  if (local) return local
  const named = new RegExp(
    `import\\s*\\{[^}]*\\b${root}\\b[^}]*\\}\\s*from\\s*['"]([^'"]+)['"]`
  ).exec(src)?.[1]
  if (named) {
    const target = importedSource(named, file)
    return target ? declaration(target, root) : null
  }
  const namespace = new RegExp(
    `import\\s*\\*\\s*as\\s+${root.replace('$', '\\$')}\\s+from\\s*['"]([^'"]+)['"]`
  ).exec(src)?.[1]
  if (namespace && member) {
    const target = importedSource(namespace, file)
    return target ? declaration(target, member) : null
  }
  return null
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
      const body = contentSource(value, src, file)
      if (body === null) {
        hit('tooltip-content-unresolved', tag)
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
  ])('passes %s', (clean) => {
    expect(textScan(clean)).toEqual([])
  })

  it('follows a content component through its import', () => {
    const src =
      "import { ChartTooltipContent } from '@/components/ui/chart'\n<ChartTooltip content={<ChartTooltipContent />} />"
    expect(textScan(src, 'src/app/projects/revenue-kpi/_components/Seeded.tsx')).toEqual([])
    expect(contentSource('{<ChartTooltipContent />}', src, 'src/seeded.tsx')).toMatch(
      /^function ChartTooltipContent\b/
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
