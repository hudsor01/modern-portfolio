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

  it('every ROC tab that renders ChartHeader wraps it in Card', () => {
    const dir = 'src/app/projects/revenue-operations-center/_components'
    const checked = readdirSync(join(ROOT, dir))
      .filter((n) => n.endsWith('Tab.tsx'))
      .map((n) => ({ n, src: readFileSync(join(ROOT, dir, n), 'utf8') }))
      .filter(({ src }) => src.includes('<ChartHeader'))
    expect(checked.length).toBeGreaterThanOrEqual(4)
    const offenders = checked.filter(({ src }) => !wrapsChartHeaderInCard(src)).map(({ n }) => n)
    expect(offenders).toEqual([])
  })
})

const CARD_IMPORT = /from\s+['"]@\/components\/ui\/card['"]/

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
 * Every `<ChartHeader` sits between a `<Card` opening tag and its matching `</Card>`
 * (a stack scan; a self-closing `<Card />` opens nothing), and the file imports Card.
 * Counting tags let an unrelated Card elsewhere in the file offset a bare ChartHeader.
 */
function wrapsChartHeaderInCard(source: string): boolean {
  if (!CARD_IMPORT.test(source)) return false
  const src = stripComments(source)
  const TAG = /<(\/?)(Card|ChartHeader)(?=[\s/>])/g
  let open = 0
  let headers = 0
  for (let m = TAG.exec(src); m; m = TAG.exec(src)) {
    const [, slash, name] = m
    if (name === 'ChartHeader') {
      if (slash) continue
      headers += 1
      if (open === 0) return false
      continue
    }
    if (slash) {
      if (open === 0) return false
      open -= 1
      continue
    }
    const end = tagEnd(src, m.index)
    if (src[end - 2] !== '/') open += 1
    TAG.lastIndex = end
  }
  return headers > 0 && open === 0
}

describe('wrapsChartHeaderInCard detector', () => {
  it('flags a bare div panel', () => {
    expect(wrapsChartHeaderInCard('<div className="p-8"><ChartHeader title="x" /></div>')).toBe(
      false
    )
  })
  it('accepts a Card panel with the import', () => {
    const src = `import { Card } from '@/components/ui/card'\n<Card padding="lg"><ChartHeader title="x" /></Card>`
    expect(wrapsChartHeaderInCard(src)).toBe(true)
  })
  const IMPORT = "import { Card } from '@/components/ui/card'\n"
  it('flags a ChartHeader beside, not inside, an unrelated Card', () => {
    const sibling = `${IMPORT}<div><Card padding="lg"><p>kpi</p></Card><div className="p-8"><ChartHeader title="x" /></div></div>`
    expect(wrapsChartHeaderInCard(sibling)).toBe(false)
    const before = `${IMPORT}<div><ChartHeader title="x" /><Card><p>kpi</p></Card></div>`
    expect(wrapsChartHeaderInCard(before)).toBe(false)
  })
  it('flags a ChartHeader after a self-closing Card, and a missing import', () => {
    expect(wrapsChartHeaderInCard(`${IMPORT}<Card /><ChartHeader title="x" />`)).toBe(false)
    expect(wrapsChartHeaderInCard('<Card><ChartHeader title="x" /></Card>')).toBe(false)
  })
  it('accepts nested Cards and attributes holding > or braces', () => {
    const src = `${IMPORT}<Card className={cn('a', x > 1 && 'b')} onClick={() => {}}><Card><p /></Card><ChartHeader title="x" /></Card><Card><ChartHeader title="y" /></Card>`
    expect(wrapsChartHeaderInCard(src)).toBe(true)
  })
})
