// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  COLOR_FUNCTION,
  colourStrings,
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
 * hex+alpha concatenation; a string on a paint key, and any CSS in a string that builds a
 * colour (a color-mix() or a gradient) wherever it is held, passes one shared rule: a
 * `var(--color-…)` token or a color-mix() of two of them in any interpolation space
 * (palette interpolations such as `${chartCssVars.chart1}` read as tokens); a named
 * colour used as a colour (in a paint expression, reached from one through a const, or
 * in a colour map/list) is flagged; stroke-less
 * helper `Area`s that only exist to paint a fill are hidden from the legend and the
 * tooltip (`legendType="none"`), except the listed range bands.
 */
/**
 * Copy and data outside the chart roots. They hold prose and labels that are also CSS
 * colour words ('gold', 'silver', "white paper"), so the named-colour rule is run over
 * them to prove it reads colour positions only.
 */
const COPY_ROOTS = ['src/data', 'src/lib/data-service', 'src/types']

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
  out.push(...colourStrings(raw))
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
  // A Pie without a stroke paints Recharts' default `stroke="#fff"` onto every slice edge:
  // a hex literal in the SVG that only some charts cover with a CSS override.
  for (const tag of openingTags(src, 'Pie')) {
    if (!jsxAttributes(tag).has('stroke')) {
      out.push(`pie-default-stroke: ${tag.replace(/\s+/g, ' ').slice(0, 80)}`)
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

  it('the colour-string rules flag no prose or labels in project copy and data', () => {
    let files = 0
    const offenders: string[] = []
    for (const root of [...COPY_ROOTS, 'src/app/projects']) {
      for (const file of walk(root)) {
        files++
        for (const hit of colourStrings(readFileSync(file, 'utf8'))) {
          offenders.push(`${rel(file)}: ${hit}`)
        }
      }
    }
    expect(files).toBeGreaterThan(100)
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
    // WR-02: colour strings held off the paint keys (the reviewer's repros first).
    [
      'colour-string',
      `const TINT = 'color-mix(in srgb, var(--color-chart-1) 60%, white)'\n<Line stroke={TINT} />`,
    ],
    ['named-colour', `const C = { a: 'tomato', b: 'navy' }\n<Line stroke={C.a} />`],
    ['named-colour', `const COLORS = { a: 'Tomato', b: 'navy' }`],
    ['named-colour', `const C = [chartCssVars.chart1, 'White']`],
    ['named-colour', `const C = { revenue: chartCssVars.chart1, cost: 'red' } as const`],
    ['named-colour', `const T = 'tomato'\n<Line stroke={T} />`],
    ['named-colour', `const C = ['Red', 'Blue']\n<Cell fill={C[i % C.length]} />`],
    ['named-colour', `const C = { a: { b: 'Navy' } }\n<Bar fill={C.a.b} />`],
    ['named-colour', `<Bar fill={active ? 'tomato' : chartCssVars.chart1} />`],
    ['named-colour', `const s = { stroke: dim ? 'Navy' : chartCssVars.chart1 }`],
    ['named-colour', `const t = <rect fill={\`\${on ? "red" : "none"}\`} />`],
    [
      'colour-string',
      `const s = { background: 'color-mix(in oklch, var(--color-chart-1) 20%, transparent)' }`,
    ],
    [
      'colour-string',
      `const s = { backgroundImage: 'linear-gradient(to right, var(--color-card), transparent 80%)' }`,
    ],
    ['colour-string', `const g = 'linear-gradient(var(--color-chart-1), var(--color-card))'`],
    // WR-06: one rule for both: anything but a token or a two-token mix fails, on a paint
    // key or off it, wherever CSS (not prose) is written.
    [
      'paint-literal',
      `const s = { fill: 'color-mix(in srgb, var(--color-chart-1) 20%, transparent)' }`,
    ],
    [
      'paint-literal',
      `const s = { fill: 'linear-gradient(var(--color-chart-1), var(--color-card))' }`,
    ],
    ['paint-literal', `const s = { fill: \`color-mix(in srgb, \${c} 60%, var(--color-card))\` }`],
    [
      'colour-string',
      `const s = { border: '1px solid color-mix(in srgb, var(--color-chart-1) 50%, white)' }`,
    ],
    [
      'colour-string',
      `const s = { boxShadow: '0 0 4px color-mix(in oklab, var(--color-chart-1), red)' }`,
    ],
    [
      'colour-string',
      `const t = 'color-mix(in srgb, var(--color-chart-1) 60%, var(--colour-card))'`,
    ],
    ['colour-string', `const t = \`color-mix(in srgb, \${c} 60%, var(--color-card))\``],
    ['colour-string', `<div className="bg-[color-mix(in_srgb,var(--color-chart-1)_60%,white)]" />`],
    ['helper-area-legend', `<Area dataKey="x" stroke="none" fill="url(#g)" />`],
    [
      'helper-area-legend',
      `<Area dataKey="x" stroke="none" legendType="line" tooltipType="none" />`,
    ],
    ['helper-area-legend', `<Area dataKey="x" stroke={'none'} fill="url(#g)" />`],
    ['helper-area-legend', `<Area dataKey="x" strokeWidth={0} fill="url(#g)" />`],
    ['helper-area-tooltip', `<Area legendType="none" />`],
    ['pie-default-stroke', `<Pie data={d} dataKey="v" />`],
    ['pie-default-stroke', `<Pie data={d} dataKey="v" fill={chartCssVars.chart1} />`],
    // IN-02: letter case never decides; colour words reached through a callback, a `let`
    // or a helper are read; a list named for colours is a colour list.
    ['named-colour', `const PALETTE = ['Gold', 'Silver']`],
    ['named-colour', `const barFills = { won: 'Green', lost: 'Red' }`],
    [
      'named-colour',
      `const C = ['Red', 'Blue']\nconst el = C.map((c) => <Cell key={c} fill={c} />)`,
    ],
    [
      'named-colour',
      `const C = { a: 'Red', b: 'Blue' }\nconst el = Object.entries(C).map(([k, c]) => <Cell key={k} fill={c} />)`,
    ],
    [
      'named-colour',
      `const C = [{ tone: 'Red' }, { tone: 'Blue' }]\nconst el = C.map(({ tone: t }) => <Cell fill={t} />)`,
    ],
    ['named-colour', `let T = 'tomato'\n<Line stroke={T} />`],
    [
      'named-colour',
      `const pick = (i) => (i ? 'tomato' : chartCssVars.chart1)\n<Line stroke={pick(1)} />`,
    ],
    [
      'named-colour',
      `function pick(i) {\n  return i ? 'Tomato' : chartCssVars.chart1\n}\n<Line stroke={pick(1)} />`,
    ],
    ['named-colour', `const s = { border: '1px solid White' }`],
    ['colour-string', `const t = 'Color-Mix(in SRGB, var(--color-chart-1) 60%, White)'`],
    [
      'colour-string',
      `const t = 'color-mix(in srgb, var(--Color-Chart-1) 60%, var(--color-card))'`,
    ],
    ['colour-string', `const g = 'Linear-Gradient(var(--color-chart-1), var(--color-card))'`],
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
    `const s = { color: \`\${seriesColors.a}\` }`,
    `const TINT = 'color-mix(in srgb, var(--color-chart-1) 60%, var(--color-card))'\n<Line stroke={TINT} />`,
    `const s = { background: 'color-mix(in oklab, var(--color-chart-1), var(--color-chart-2) 30%)' }`,
    `const tiers = [{ name: 'gold', multiplier: 1.8 }, { name: 'silver', multiplier: 1.3 }]`,
    `const row = { name: 'Gold', color: chartCssVars.chart3 }`,
    `const TIERS = ['Gold', 'Silver']`,
    // IN-02: the same words in any case are labels unless they are used as a colour.
    `const TIERS = ['gold', 'silver'] as const`,
    `const TONE = { won: 'green', lost: 'red' }\n<Badge variant={TONE[s]} />`,
    `const TIERS = ['Gold', 'Silver']\nconst el = TIERS.map((t) => <p key={t}>{t}</p>)`,
    `const C = { a: chartCssVars.chart1 }\nconst T = ['Red']\nconst el = T.map((t) => <Cell key={t} name={t} fill={C.a} />)`,
    `const t = 'Color-Mix(in SRGB, var(--color-chart-1) 60%, var(--color-card))'`,
    `const copy = { title: 'Red flags in the funnel', body: 'white paper', tone: 'Tan' }`,
    `<p>Gold and Silver partners read the white paper.</p>`,
    `const kind = 'navy'\n<Badge variant={kind} />`,
    `const id = 'revenueGradient'\n<Area fill={gradientUrl(id)} />`,
    `<Bar fill={active ? chartCssVars.chart1 : 'none'} />`,
    `<Pie data={d} dataKey="v" stroke={chartCssVars.card} />`,
    `<Pie data={d} dataKey="v" stroke="none" />`,
    `const s = { border: '1px solid var(--color-border)', outline: 'none' }`,
    // WR-06: token-only mixes in every form the shared rule accepts.
    `const s = { fill: \`color-mix(in srgb, \${chartCssVars.chart1} 60%, var(--color-card))\` }`,
    `const t = \`color-mix(in oklab, \${chartTints.chart1}, \${seriesColors.revenue} 30%)\``,
    `const T = 'color-mix(in srgb,var(--color-chart-1) 60%,var(--color-card))'`,
    `const T = 'color-mix( in srgb ,  var(--color-chart-1)   60% ,var(--color-card) )'`,
    `const t = 'color-mix(in hsl, var(--color-chart-1) 60%, var(--color-card))'`,
    ...[
      'srgb-linear',
      'display-p3',
      'a98-rgb',
      'prophoto-rgb',
      'rec2020',
      'lab',
      'xyz',
      'xyz-d50',
      'xyz-d65',
      'hwb',
      'lch',
      'oklch longer hue',
      'hsl increasing hue',
    ].map(
      (space) => `const T = 'color-mix(in ${space}, var(--color-chart-1) 60%, var(--color-card))'`
    ),
    `const s = { stroke: 'color-mix(in oklch, 30% var(--color-chart-1), var(--color-chart-2))' }`,
    `<div className="bg-[color-mix(in_srgb,var(--color-chart-1)_60%,var(--color-card))]" />`,
    `const copy = { body: 'Revenue followed a linear-gradient(ish) climb' }`,
    `const copy = 'We used a color-mix() call to tint the bars'`,
    `<p>Each tint is a color-mix(in srgb, red, blue) of the token and the card.</p>`,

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
