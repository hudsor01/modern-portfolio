// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { chartCssVars, segmentColors } from '@/lib/charts'
import { contrast, oklchToSrgb, readGlobalsCss, tokenSpec, type RGB } from './color-math'
import { openingTags, rel, stripComments, walk } from './source-scan'

/**
 * G3: chart text stays legible. Part A holds every chart token to a contrast floor
 * (text 4.5:1, data-conveying graphics 3:1, WCAG 1.4.3 / 1.4.11). Part B scans chart
 * source so a series colour cannot reach a text position (Recharts derives axis tick
 * text from `stroke`, legend text from the entry colour, tooltip item text from the
 * series colour, and Pie string labels from the slice colour).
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

function rgbOf(value: string): RGB {
  const name = /^var\((--color-[a-z0-9-]+)\)$/.exec(value)?.[1]
  if (!name) throw new Error(`not a colour token: ${value}`)
  return oklchToSrgb(tokenSpec(css, name))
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

  it('every segmentColors value is a graphic token value', () => {
    const graphic = new Set(GRAPHIC.map((k) => chartCssVars[k]))
    for (const [name, value] of Object.entries(segmentColors)) {
      expect(graphic.has(value), name).toBe(true)
    }
  })

  it('funnel fills carry white text at 4.5:1', () => {
    const white: RGB = [1, 1, 1]
    const fills = ['primary', 'secondary', 'destructive', 'chart4', 'chart5'] as const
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
]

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

function textScan(raw: string): string[] {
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
  for (const name of TEXT_TAGS) {
    for (const raw of openingTags(src, name)) {
      const tag = withoutCursor(raw)
      for (const m of tag.matchAll(/\b(?:fill|color)\s*[=:]\s*\{?\s*("[^"]*"|'[^']*'|[^,}\s]+)/g)) {
        if (!TEXT_OK.test(m[1]!)) hit(`text-colour(${m[1]})`, raw)
      }
      if (name === 'XAxis' || name === 'YAxis') {
        for (const m of tag.matchAll(/\bstroke=(\{[^}]*\}|"[^"]*")/g)) {
          if (m[1] !== '{chartCssVars.axis}') hit(`axis-stroke(${m[1]})`, raw)
        }
      }
    }
  }
  for (const tag of openingTags(src, 'Pie')) {
    if (!/\blabel=/.test(tag)) continue
    if (/\blabel=\{false\}/.test(tag)) continue
    if (tag.includes('neutralPieLabel(')) continue
    const fill = /\blabel=\{\{[^}]*\bfill:\s*([^,}\s]+)/.exec(tag)?.[1]
    if (fill && TEXT_OK.test(fill)) continue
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
        for (const hit of textScan(readFileSync(file, 'utf8'))) {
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
  ])('flags %s', (rule, seeded) => {
    expect(textScan(seeded).some((h) => h.startsWith(rule))).toBe(true)
  })

  it.each([
    '<Legend {...legendProps} />',
    '<Tooltip {...tooltipProps} cursor={{ fill: chartCssVars.primary }} />',
    '<Tooltip content={<ChartTooltipContent />} />',
    '<ChartTooltip content={<ChartTooltipContent />} />',
    '<XAxis stroke={chartCssVars.axis} />',
    "<YAxis label={{ value: 'x', fill: chartCssVars.text }} />",
    '<text fill={chartCssVars.text}>',
    '<Pie label={neutralPieLabel((p) => p.name)} />',
    '<Pie label={false} />',
    '<Pie label={{ fill: chartCssVars.text }} />',
  ])('passes %s', (clean) => {
    expect(textScan(clean)).toEqual([])
  })
})
