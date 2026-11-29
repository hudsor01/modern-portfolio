// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { stripComments } from '../../../lib/__tests__/source-scan'

/**
 * Guard for UI-09: every project chart card heads with `ChartHeader`. A
 * `typography-h*` utility on an h2-h4 inside src/app/projects means a card
 * header drifted back to the old 12px-uppercase style. There is no allowlist:
 * since 24-04 every project heading is a bare element, look-h*, or ChartHeader.
 */
const ROOT = process.cwd()
const PROJECTS = join(ROOT, 'src/app/projects')

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === '__tests__') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (p.endsWith('.tsx')) out.push(p)
  }
  return out
}

/**
 * An h2-h4 opening tag whose attributes mention `typography-h*` anywhere: plain
 * strings, `cn(...)`, template literals, and tags spread over several lines
 * (`[^>]` matches newlines).
 */
const HEADING_TYPOGRAPHY = /<h[2-4]\b[^>]*typography-h[1-6]/

describe('HEADING_TYPOGRAPHY detector', () => {
  const bad = [
    '<h3 className="typography-h4 mb-2">',
    '<h3\n  className="mb-2 typography-h4"\n>',
    '<h2 className={cn(\'mb-2\', "typography-h3")}>',
    '<h4 className={`mb-2 typography-h5`}>',
  ]
  const good = ['<h3 className="text-lg font-semibold">', '<p className="typography-h3">']
  for (const src of bad)
    it(`flags ${JSON.stringify(src)}`, () => expect(HEADING_TYPOGRAPHY.test(src)).toBe(true))
  for (const src of good)
    it(`allows ${JSON.stringify(src)}`, () => expect(HEADING_TYPOGRAPHY.test(src)).toBe(false))
})

describe('project chart header style', () => {
  const rels = walk(PROJECTS).map((f) => relative(ROOT, f))

  it('has no typography-h* heading in src/app/projects', () => {
    const offenders = rels.filter((rel) =>
      HEADING_TYPOGRAPHY.test(readFileSync(join(ROOT, rel), 'utf8'))
    )
    expect(offenders).toEqual([])
  })

  it('every recharts file in a project page is headed by ChartHeader', () => {
    // A chart file passes if it renders a wrapper itself, or if every file that
    // imports it (static or `dynamic(() => import(...))`) does. ChartWrapper is
    // ChartContainer under another name (lazy-charts.tsx), and ChartContainer
    // renders ChartHeader.
    const lazyCharts = readFileSync(join(ROOT, 'src/components/charts/lazy-charts.tsx'), 'utf8')
    expect(lazyCharts).toContain(
      "import { ChartContainer as ChartCard } from '@/components/ui/chart-container'"
    )
    expect(lazyCharts).toMatch(/export function ChartWrapper[\s\S]*<ChartCard\b/)
    const container = readFileSync(join(ROOT, 'src/components/ui/chart-container.tsx'), 'utf8')
    expect(container).toMatch(/<ChartHeader\b/)

    const WRAPS = /<(ChartHeader|ChartContainer|ChartWrapper)\b/
    const sources = new Map(rels.map((rel) => [rel, readFileSync(join(ROOT, rel), 'utf8')]))
    const importersOf = (rel: string) => {
      const base = rel.replace(/^.*\//, '').replace(/\.tsx$/, '')
      const dir = rel.replace(/\/[^/]+$/, '')
      return rels.filter((other) => {
        if (other === rel || !other.startsWith(`${dir}/`)) return false
        return new RegExp(`(from\\s+|import\\(\\s*)['"]\\./${base}['"]`).test(
          sources.get(other) ?? ''
        )
      })
    }
    const charts = rels.filter((rel) => /from ['"]recharts['"]/.test(sources.get(rel) ?? ''))
    expect(charts.length).toBeGreaterThan(20)
    const unheaded = charts.filter((rel) => {
      if (WRAPS.test(sources.get(rel) ?? '')) return false
      const importers = importersOf(rel)
      return importers.length === 0 || !importers.every((i) => WRAPS.test(sources.get(i) ?? ''))
    })
    expect(unheaded).toEqual([])
  })

  it('revenue-kpi charts do not use CardTitle', () => {
    const offenders = rels
      .filter((rel) => rel.includes('revenue-kpi/_components/'))
      .filter((rel) => readFileSync(join(ROOT, rel), 'utf8').includes('CardTitle'))
    expect(offenders).toEqual([])
  })

  it('every ROC tab panel sits in a Card (ChartContainer renders one)', () => {
    const dir = 'src/app/projects/revenue-operations-center/_components'
    const checked = readdirSync(join(ROOT, dir))
      .filter((n) => n.endsWith('Tab.tsx'))
      .map((n) => ({ n, src: readFileSync(join(ROOT, dir, n), 'utf8') }))
      .filter(({ src }) => /<(ChartHeader|ChartContainer)\b/.test(src))
    expect(checked.map(({ n }) => n).sort()).toEqual([
      'ForecastingTab.tsx',
      'OperationsTab.tsx',
      'OverviewTab.tsx',
      'PipelineTab.tsx',
    ])
    const offenders = checked.filter(({ src }) => !panelsInCard(src)).map(({ n }) => n)
    expect(offenders).toEqual([])
  })
})

const CARD_IMPORT = /from\s+['"]@\/components\/ui\/card['"]/
const CONTAINER_IMPORT =
  /import\s*\{[^}]*\bChartContainer\b[^}]*\}\s*from\s+['"]@\/components\/ui\/chart-container['"]/

/** Index just past the `>` that ends the JSX tag starting at `from` (braces and quotes respected). */
function tagEnd(src: string, from: number): number {
  let depth = 0
  let quote: string | null = null
  for (let i = from; i < src.length; i++) {
    const ch = src[i] as string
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
  return src.length
}

/**
 * Every `<ChartHeader` and every `<…Chart` element sits between a Card opening tag
 * (`<Card`, or `<ChartContainer`, whose root is a Card) and its matching close (a
 * stack scan; a self-closing container opens nothing), and the file imports each
 * container it uses. A stack, not a count, so an unrelated Card elsewhere in the file
 * cannot offset a bare panel.
 */
function panelsInCard(source: string): boolean {
  const src = stripComments(source)
  if (/<Card[\s/>]/.test(src) && !CARD_IMPORT.test(source)) return false
  if (/<ChartContainer[\s/>]/.test(src) && !CONTAINER_IMPORT.test(source)) return false
  const TAG = /<(\/?)(Card|ChartContainer|ChartHeader|[A-Z]\w*Chart)(?=[\s/>])/g
  const stack: string[] = []
  let panels = 0
  for (let m = TAG.exec(src); m; m = TAG.exec(src)) {
    const [, slash, name] = m as unknown as [string, string, string]
    const container = name === 'Card' || name === 'ChartContainer'
    if (!container) {
      if (slash) continue
      panels += 1
      if (stack.length === 0) return false
      TAG.lastIndex = tagEnd(src, m.index)
      continue
    }
    if (slash) {
      if (stack.pop() !== name) return false
      continue
    }
    const end = tagEnd(src, m.index)
    if (src[end - 2] !== '/') stack.push(name)
    TAG.lastIndex = end
  }
  return panels > 0 && stack.length === 0
}

describe('panelsInCard detector', () => {
  const CARD = "import { Card } from '@/components/ui/card'\n"
  const CC = "import { ChartContainer } from '@/components/ui/chart-container'\n"
  it('flags a bare div panel', () => {
    expect(panelsInCard('<div className="p-8"><ChartHeader title="x" /></div>')).toBe(false)
  })
  it('accepts a Card panel with the import', () => {
    expect(panelsInCard(`${CARD}<Card padding="lg"><ChartHeader title="x" /></Card>`)).toBe(true)
  })
  it('accepts a ChartContainer panel with the import', () => {
    const src = `${CC}<ChartContainer title="x" caption="c" padding="lg" size="md"><RevenueOverviewChart /></ChartContainer>`
    expect(panelsInCard(src)).toBe(true)
  })
  it('flags a chart beside, not inside, a ChartContainer', () => {
    const src = `${CC}<div><ChartContainer title="x"><AChart /></ChartContainer><BChart /></div>`
    expect(panelsInCard(src)).toBe(false)
    const before = `${CC}<div><BChart /><ChartContainer title="x"><AChart /></ChartContainer></div>`
    expect(panelsInCard(before)).toBe(false)
  })
  it('flags a ChartContainer without its import, and a file with no panel', () => {
    expect(panelsInCard('<ChartContainer title="x"><AChart /></ChartContainer>')).toBe(false)
    expect(panelsInCard(`${CC}<div><p>no panel</p></div>`)).toBe(false)
  })
  it('flags a ChartHeader beside, not inside, an unrelated Card', () => {
    const sibling = `${CARD}<div><Card padding="lg"><p>kpi</p></Card><div className="p-8"><ChartHeader title="x" /></div></div>`
    expect(panelsInCard(sibling)).toBe(false)
    const before = `${CARD}<div><ChartHeader title="x" /><Card><p>kpi</p></Card></div>`
    expect(panelsInCard(before)).toBe(false)
  })
  it('flags a panel after a self-closing Card or ChartContainer, and a missing import', () => {
    expect(panelsInCard(`${CARD}<Card /><ChartHeader title="x" />`)).toBe(false)
    expect(panelsInCard(`${CC}<ChartContainer title="x" /><AChart />`)).toBe(false)
    expect(panelsInCard('<Card><ChartHeader title="x" /></Card>')).toBe(false)
  })
  it('flags mismatched container tags', () => {
    expect(
      panelsInCard(`${CARD}${CC}<Card><ChartContainer><AChart /></Card></ChartContainer>`)
    ).toBe(false)
  })
  it('accepts nested Cards and attributes holding > or braces', () => {
    const src = `${CARD}<Card className={cn('a', x > 1 && 'b')} onClick={() => {}}><Card><p /></Card><ChartHeader title="x" /></Card><Card><ChartHeader title="y" /></Card>`
    expect(panelsInCard(src)).toBe(true)
  })
})
