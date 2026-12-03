// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { rel, stripComments, walk } from '@/lib/__tests__/source-scan'

/**
 * Guard for DUP-06 (D-02, PITFALLS #1): no component sits between a chart and its Recharts
 * children. Shared chart code is config objects (`axisStyles`, `horizontalGridProps`,
 * `chartConfig.margins`) spread onto the literal Recharts element, or plain functions
 * (`seriesTooltipFormatter`); never a component whose body renders an axis, grid, series,
 * tooltip or legend without also rendering the chart root around it. Recharts 3 registers
 * its children through context, so a wrapper still draws, which is why only a static rule
 * catches one. The four lazy-charts helpers predate v1.6 and are pinned as the exceptions.
 */
const CHILDREN = new Set([
  'XAxis',
  'YAxis',
  'ZAxis',
  'CartesianGrid',
  'PolarGrid',
  'PolarAngleAxis',
  'PolarRadiusAxis',
  'Tooltip',
  'Legend',
  'Line',
  'Bar',
  'Area',
  'Scatter',
  'Pie',
  'Radar',
  'RadialBar',
  'Funnel',
  'Cell',
  'ReferenceLine',
  'ReferenceArea',
  'ReferenceDot',
  'Brush',
  'ErrorBar',
  'LabelList',
  'Customized',
])

const ALLOWED = new Map<string, string[]>([
  [
    'src/components/charts/lazy-charts.tsx',
    ['ChartGrid', 'ChartXAxis', 'ChartYAxis', 'StandardTooltip'],
  ],
])

/** Local tag names that render a Recharts child: named imports (aliases included) and `NS.Name`. */
function childTags(src: string): string[] {
  const tags: string[] = []
  for (const m of src.matchAll(
    /import\s+(?!type\b)((?:(?!\bfrom\b)[^;])*?)\s+from\s+['"]recharts['"]/g
  )) {
    const clause = m[1]!
    const ns = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause)?.[1]
    if (ns) for (const c of CHILDREN) tags.push(`${ns}.${c}`)
    const named = /\{([^}]*)\}/.exec(clause)?.[1] ?? ''
    for (const part of named.split(',')) {
      const [imported, local] = part
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)
      if (imported && CHILDREN.has(imported)) tags.push(local ?? imported)
    }
  }
  return tags
}

const esc = (s: string) => s.replace(/[.$]/g, (c) => `\\${c}`)

/**
 * PascalCase declarations (top-level or nested in another component) whose body renders a
 * Recharts child but no chart root. Source is biome-formatted, so a declaration's body is
 * its line through the line before the next one indented no deeper that does not just
 * close a bracket.
 */
function wrappers(raw: string): string[] {
  const src = stripComments(raw)
  const tags = childTags(src)
  if (tags.length === 0) return []
  const child = new RegExp(`<(?:${tags.map(esc).join('|')})(?=[\\s/>])`)
  const root = /<(?:[\w$]+\.)?(?:[A-Z][\w$]*Chart|ResponsiveContainer)(?=[\s/>])/
  const lines = src.split('\n')
  const indent = (line: string) => line.length - line.trimStart().length
  const out: string[] = []
  lines.forEach((line, i) => {
    const m =
      /^(\s*)(?:export\s+)?(?:default\s+)?(?:function|const|let|class)\s+([A-Z][\w$]*)/.exec(line)
    if (!m) return
    let end = i + 1
    while (
      end < lines.length &&
      (!lines[end]!.trim() ||
        indent(lines[end]!) > m[1]!.length ||
        /^[)}\]]/.test(lines[end]!.trim()))
    )
      end++
    const body = lines.slice(i, end).join('\n')
    if (child.test(body) && !root.test(body)) out.push(m[2]!)
  })
  return out
}

const files = ['src/app', 'src/components'].flatMap((root) =>
  walk(root).filter((f) => f.endsWith('.tsx'))
)

describe('no wrapper component between a chart and its Recharts children', () => {
  it('reads every chart module', () => {
    const charts = files.filter((f) => childTags(readFileSync(f, 'utf8')).length > 0)
    expect(charts.length).toBeGreaterThanOrEqual(30)
  })

  it('only the pinned lazy-charts helpers wrap a Recharts child', () => {
    const found = new Map<string, string[]>()
    for (const f of files) {
      const w = wrappers(readFileSync(f, 'utf8'))
      if (w.length) found.set(rel(f), w)
    }
    expect(Object.fromEntries(found)).toEqual(Object.fromEntries(ALLOWED))
  })

  it('flags a wrapper and leaves charts, aliases and render functions alone', () => {
    const imp = "import { Bar, XAxis as X, Tooltip } from 'recharts'\n"
    expect(wrappers(`${imp}function Axis() { return <X dataKey="m" /> }`)).toEqual(['Axis'])
    expect(wrappers(`${imp}const Tip = memo(() => <Tooltip {...tooltipProps} />)`)).toEqual(['Tip'])
    expect(
      wrappers("import * as R from 'recharts'\nfunction G() { return <R.CartesianGrid /> }")
    ).toEqual(['G'])
    expect(
      wrappers(
        `${imp}const C = memo(function C() { return <ResponsiveContainer><BarChart><Bar dataKey="a" /></BarChart></ResponsiveContainer> })`
      )
    ).toEqual([])
    expect(
      wrappers(`${imp}function bars(keys) { return keys.map((k) => <Bar key={k} dataKey={k} />) }`)
    ).toEqual([])
    expect(
      wrappers("import type { TooltipProps } from 'recharts'\nfunction Tip() { return <div /> }")
    ).toEqual([])
  })

  it('reads a wrapper declared inside the chart component', () => {
    const imp = "import { Bar, XAxis } from 'recharts'\n"
    const chart = [
      'const C = memo(function C() {',
      '  const Axis = () =>',
      '    <XAxis dataKey="m" {...axisStyles} />',
      '',
      '  return (',
      '    <ResponsiveContainer>',
      '      <BarChart>',
      '        <Axis />',
      '        <Bar dataKey="a" />',
      '      </BarChart>',
      '    </ResponsiveContainer>',
      '  )',
      '})',
      "C.displayName = 'C'",
    ].join('\n')
    expect(wrappers(`${imp}${chart}`)).toEqual(['Axis'])
    expect(wrappers(`${imp}${chart.replace('<Axis />', '<XAxis dataKey="m" />')}`)).toEqual([
      'Axis',
    ])
    const plain = chart.replace(/ {2}const Axis = \(\) =>\n {4}<XAxis[^\n]*\n\n/, '')
    expect(wrappers(`${imp}${plain.replace('<Axis />', '<XAxis dataKey="m" />')}`)).toEqual([])
  })
})
