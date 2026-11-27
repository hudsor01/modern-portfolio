// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  COLOR_FUNCTION,
  HEX_ALPHA,
  HEX_LITERAL,
  jsxAttributes,
  matchesIn,
  openingTags,
  paintLiterals,
  rel,
  stripComments,
  walk,
} from './source-scan'

/**
 * G1/G2: chart code carries no literal colours. Colours are `chartCssVars` /
 * `seriesColors` tokens; alpha comes from `fillOpacity` or `color-mix`, never from
 * hex+alpha concatenation; a string on a paint key names only tokens; stroke-less
 * helper `Area`s that only exist to paint a fill are hidden from the legend and the
 * tooltip (`legendType="none"`), except the listed range bands.
 */
const CHART_ROOTS = [
  'src/app/projects',
  'src/components/charts',
  'src/components/projects',
  'src/components/ui/chart.tsx',
  'src/components/ui/chart-container.tsx',
  'src/lib/charts.ts',
]

/** Exact matches a file may keep, each with the reason it is not a painted colour. */
const ALLOW = new Map<string, { allowed: string[]; reason: string }>([
  [
    'src/components/ui/chart.tsx',
    {
      allowed: ['#ccc', '#fff'],
      reason:
        "Tailwind arbitrary selectors that match Recharts' own default attribute values (ReferenceLine/grid #ccc, Pie/dot #fff) to restyle them with tokens; they are selectors, not colours applied.",
    },
  ],
])

/**
 * Stored-data defaults, not rendered chart/OG/email colours, so outside every scan root:
 * - src/app/api/seed/route.ts: '#3B82F6' / '#10B981' tag colours written as DB seed rows.
 * - src/lib/schemas.ts: the hex validator for a tag colour and its '#6B7280' default,
 *   which is stored with the row.
 */
const OUT_OF_SCOPE = ['src/app/api/seed/route.ts', 'src/lib/schemas.ts']

/**
 * Stroke-less Areas that are a series' own legend entry rather than a hidden helper:
 * `file|name` -> reason.
 */
const RANGE_BANDS = new Map<string, string>([
  [
    'src/app/projects/customer-lifetime-value/_components/CLVTrendChart.tsx|Confidence Interval',
    'WR-10 range Area ([low, high]); its legend entry is the band swatch (owner-accepted IN-05) and its tooltip row shows low – high.',
  ],
  [
    'src/app/projects/revenue-operations-center/_components/ForecastAccuracyChart.tsx|Confidence Interval',
    'WR-10 range Area ([low, high]); its legend entry is the band swatch (owner-accepted IN-05) and its tooltip row shows low – high.',
  ],
])

const STROKELESS = new Set(['"none"', "{'none'}", '{"none"}', '{`none`}'])

const OLD_API = /\b(?:baseChartColors|chartColors)\b/g
const BLANK_NAME = /\bname=(?:""|''|\{''\}|\{""\})/g

/** `rule: match` strings for every violation in `src`. */
function scan(path: string, raw: string): string[] {
  const src = stripComments(raw)
  const out: string[] = []
  const allowed = ALLOW.get(path)?.allowed ?? []
  for (const m of matchesIn(src, HEX_LITERAL)) {
    if (!allowed.includes(m)) out.push(`hex: ${m}`)
  }
  const simple: [string, RegExp][] = [
    ['color-function', COLOR_FUNCTION],
    ['hex-alpha', HEX_ALPHA],
    ['old-api', OLD_API],
    ['blank-name', BLANK_NAME],
  ]
  for (const [rule, re] of simple) {
    for (const m of matchesIn(src, re)) out.push(`${rule}: ${m}`)
  }
  out.push(...paintLiterals(src))
  for (const tag of openingTags(src, 'Area')) {
    const attrs = jsxAttributes(tag)
    const brief = tag.replace(/\s+/g, ' ').slice(0, 80)
    const strokeless =
      STROKELESS.has(attrs.get('stroke') ?? '') || attrs.get('strokeWidth') === '{0}'
    const band = RANGE_BANDS.has(`${path}|${attrs.get('name')?.slice(1, -1)}`)
    if (band) {
      if (attrs.get('legendType') !== '"rect"') out.push(`range-band-legend: ${brief}`)
    } else if (strokeless && attrs.get('legendType') !== '"none"') {
      out.push(`helper-area-legend: ${brief}`)
    }
    if (attrs.get('legendType') === '"none"' && attrs.get('tooltipType') !== '"none"') {
      out.push(`helper-area-tooltip: ${brief}`)
    }
  }
  return out
}

describe('no literal colours in chart code', () => {
  it('chart roots are clean', () => {
    const offenders: string[] = []
    for (const root of CHART_ROOTS) {
      for (const file of walk(root)) {
        for (const hit of scan(rel(file), readFileSync(file, 'utf8'))) {
          offenders.push(`${rel(file)}: ${hit}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('every range band exists, is stroke-less and has a reason', () => {
    for (const [key, reason] of RANGE_BANDS) {
      const [file, name] = key.split('|') as [string, string]
      const tags = openingTags(stripComments(readFileSync(file, 'utf8')), 'Area').filter(
        (t) => jsxAttributes(t).get('name') === `"${name}"`
      )
      expect(tags, key).toHaveLength(1)
      expect(STROKELESS.has(jsxAttributes(tags[0]!).get('stroke') ?? ''), key).toBe(true)
      expect(reason.length).toBeGreaterThan(20)
    }
  })

  it('the allow-list has one entry, with a reason', () => {
    expect([...ALLOW.keys()]).toEqual(['src/components/ui/chart.tsx'])
    for (const { allowed, reason } of ALLOW.values()) {
      expect(allowed.length).toBeGreaterThan(0)
      expect(reason.length).toBeGreaterThan(20)
    }
  })

  it('stored-data defaults exist and sit outside every chart root', () => {
    for (const file of OUT_OF_SCOPE) {
      expect(existsSync(file)).toBe(true)
      expect(CHART_ROOTS.some((root) => file === root || file.startsWith(`${root}/`))).toBe(false)
    }
  })
})

describe('the rules match what they are meant to catch', () => {
  it.each([
    ['hex', `<path fill="#abc123" />`],
    ['hex', `const s = { border: '1px solid #ccc' }`],
    ['hex', `const s = { background: '#abcdef url(x)' }`],
    ['hex', `const g = 'linear-gradient(#abcdef 50%, var(--color-card))'`],
    ['hex', `const g = \`\${a} #fff\``],
    ['hex-alpha', `const c = \`\${seriesColors.primary}33\``],
    ['hex-alpha', `const c = \`linear-gradient(\${c}33, \${d})\``],
    ['hex-alpha', `const c = seriesColors.primary + '33'`],
    ['paint-literal', `<path stroke="transparent" />`],
    ['paint-literal', `<path fill="white" />`],
    ['paint-literal', `<path fill="red" />`],
    ['paint-literal', `<path stroke="gray" />`],
    ['paint-literal', 'const t = <path fill={`white`} />'],
    ['paint-literal', `<path fill={'tomato'} />`],
    ['paint-literal', `const s = { backgroundColor: 'black' }`],
    ['paint-literal', `const s = { borderColor: 'white' }`],
    ['paint-literal', `const s = { borderTopColor: "navy" }`],
    ['paint-literal', `const s = { color: 'text-secondary' }`],
    ['paint-literal', `const s = { background: 'linear-gradient(red, var(--color-card))' }`],
    ['named-colour', `const s = { border: '1px solid white' }`],
    ['named-colour', `const s = { boxShadow: '0 0 4px black' }`],
    ['blank-name', `<Line name="" dataKey="x" />`],
    ['old-api', `import { chartColors } from '@/lib/charts'`],
    ['color-function', `const c = 'rgba(0, 0, 0, 0.1)'`],
    ['helper-area-legend', `<Area dataKey="x" stroke="none" fill="url(#g)" />`],
    [
      'helper-area-legend',
      `<Area dataKey="x" stroke="none" legendType="line" tooltipType="none" />`,
    ],
    ['helper-area-legend', `<Area dataKey="x" stroke={'none'} fill="url(#g)" />`],
    ['helper-area-legend', `<Area dataKey="x" strokeWidth={0} fill="url(#g)" />`],
    ['helper-area-tooltip', `<Area legendType="none" />`],
  ])('flags %s', (rule, seeded) => {
    expect(scan('src/seeded.tsx', seeded).some((h) => h.startsWith(`${rule}:`))).toBe(true)
  })

  it.each([
    `<path fill={chartCssVars.primary} />`,
    `<Area fillOpacity={0.12} />`,
    `<Area dataKey="x" stroke="none" legendType="none" tooltipType="none" />`,
    `<div className="bg-white/5 stroke-transparent" />`,
    `<Line name="Revenue" />`,
    `<path fill="url(#revenueGradient)" />`,
    `<path fill="none" stroke="currentColor" />`,
    `<path fill="var(--color-chart-1)" />`,
    `const s = { background: 'color-mix(in oklch, var(--color-chart-1) 20%, transparent)' }`,
    `const s = { backgroundImage: 'linear-gradient(to right, var(--color-card), transparent 80%)' }`,
    `const s = { color: \`\${seriesColors.a}\` }`,
    `const s = { border: '1px solid var(--color-border)', outline: 'none' }`,
    `<a href="#main-content" />`,
    `const s = '&#123;'`,
  ])('passes %s', (clean) => {
    expect(scan('src/seeded.tsx', clean)).toEqual([])
  })

  it('accepts a listed range band only as its own legend entry', () => {
    const file = 'src/app/projects/customer-lifetime-value/_components/CLVTrendChart.tsx'
    const band = `<Area stroke="none" name="Confidence Interval" legendType="rect" />`
    expect(scan(file, band)).toEqual([])
    expect(scan(file, band.replace('rect', 'line'))[0]).toMatch(/^range-band-legend:/)
    expect(scan('src/other.tsx', band)[0]).toMatch(/^helper-area-legend:/)
  })

  it('allows only the listed chart.tsx selectors', () => {
    expect(
      scan('src/components/ui/chart.tsx', `"[&_a[stroke='#ccc']]:x [&_b[stroke='#fff']]:y"`)
    ).toEqual([])
    expect(scan('src/components/ui/chart.tsx', `"[&_a[stroke='#abc']]:x"`)).toHaveLength(1)
    expect(scan('src/other.tsx', `"[&_a[stroke='#ccc']]:x"`)).toHaveLength(1)
  })
})
