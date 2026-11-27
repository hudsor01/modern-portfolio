// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  COLOR_FUNCTION,
  HEX_LITERAL,
  matchesIn,
  openingTags,
  rel,
  stripComments,
  walk,
} from './source-scan'

/**
 * G1/G2: chart code carries no literal colours. Colours are `chartCssVars` /
 * `seriesColors` tokens; alpha comes from `fillOpacity` or `color-mix`, never from
 * hex+alpha concatenation; helper `Area`s that only exist to paint a fill are hidden
 * from the legend and the tooltip.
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

const HEX_ALPHA = /\$\{[^}]*\}[0-9a-fA-F]{2}(?=['"`])|\+\s*['"][0-9a-fA-F]{2}['"]/g
const NAMED_PAINT =
  /\b(?:fill|stroke|stopColor)=\{?\s*['"](?:white|black|transparent)['"]|\b(?:fill|stroke|stopColor|color|backgroundColor)\s*:\s*['"](?:white|black|transparent)['"]/g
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
    ['named-paint', NAMED_PAINT],
    ['old-api', OLD_API],
    ['blank-name', BLANK_NAME],
  ]
  for (const [rule, re] of simple) {
    for (const m of matchesIn(src, re)) out.push(`${rule}: ${m}`)
  }
  for (const tag of openingTags(src, 'Area')) {
    if (tag.includes('stroke="none"') && !tag.includes('legendType=')) {
      out.push(`helper-area-legend: ${tag.replace(/\s+/g, ' ').slice(0, 80)}`)
    }
    if (tag.includes('legendType="none"') && !tag.includes('tooltipType="none"')) {
      out.push(`helper-area-tooltip: ${tag.replace(/\s+/g, ' ').slice(0, 80)}`)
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
    ['hex-alpha', `const c = \`\${seriesColors.primary}33\``],
    ['hex-alpha', `const c = seriesColors.primary + '33'`],
    ['named-paint', `<path stroke="transparent" />`],
    ['named-paint', `<path fill="white" />`],
    ['named-paint', `const s = { backgroundColor: 'black' }`],
    ['blank-name', `<Line name="" dataKey="x" />`],
    ['old-api', `import { chartColors } from '@/lib/charts'`],
    ['color-function', `const c = 'rgba(0, 0, 0, 0.1)'`],
    ['helper-area-legend', `<Area dataKey="x" stroke="none" fill="url(#g)" />`],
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
  ])('passes %s', (clean) => {
    expect(scan('src/seeded.tsx', clean)).toEqual([])
  })

  it('allows only the listed chart.tsx selectors', () => {
    expect(
      scan('src/components/ui/chart.tsx', `"[&_a[stroke='#ccc']]:x [&_b[stroke='#fff']]:y"`)
    ).toEqual([])
    expect(scan('src/components/ui/chart.tsx', `"[&_a[stroke='#abc']]:x"`)).toHaveLength(1)
    expect(scan('src/other.tsx', `"[&_a[stroke='#ccc']]:x"`)).toHaveLength(1)
  })
})
