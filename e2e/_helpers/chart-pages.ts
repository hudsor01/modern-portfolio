import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { openingTags, stripComments } from '../../src/lib/__tests__/source-scan'

/**
 * Chart pages and tab URLs, discovered from source so a new chart or tab is
 * covered without editing the spec. Read as text: no app code is imported.
 * Not a spec: Playwright only collects `*.spec.ts`.
 *
 * Each URL carries what its source says it renders, so the spec can wait for exactly
 * that and fail when it does not appear: `charts` counts the Recharts chart roots
 * reachable from the route's page.tsx through relative imports (other tabs' files are
 * not followed), and `labelledPies` counts the `<Pie label …>` among them.
 */
const PROJECTS_DIR = join(process.cwd(), 'src/app/projects')

const TABS_TUPLE = /const tabs = \[([^\]]*)\] as const/
const CHART_MODULE = /^(?:recharts|@\/components\/charts\/lazy-charts)$/
const CHART_ROOT =
  /^(?:Lazy)?(?:Area|Bar|Line|Pie|Composed|Radar|RadialBar|Scatter|Funnel|Sankey|Treemap|Sunburst)Chart$/

export interface ChartUrl {
  url: string
  /** Recharts chart roots the URL renders (each one is a `.recharts-wrapper`). */
  charts: number
  /** Pies with data labels among them (each one renders `.recharts-pie-label-text`). */
  labelledPies: number
  /** `caption=` props in those files (each one renders a `[data-slot="chart-caption"]`). */
  captions: number
}

const source = (file: string) => stripComments(readFileSync(file, 'utf8'))

function componentFiles(slug: string): string[] {
  const dir = join(PROJECTS_DIR, slug, '_components')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.tsx'))
    .map((d) => join(dir, d.name))
}

/** The `const tabs = [...] as const` tuple of a slug's *PageContent.tsx, in order; [] without tabs. */
export function tabsFor(slug: string): string[] {
  for (const file of componentFiles(slug)) {
    if (!file.endsWith('PageContent.tsx')) continue
    const match = TABS_TUPLE.exec(readFileSync(file, 'utf8'))
    if (!match?.[1]) continue
    return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1] as string)
  }
  return []
}

/** `top-performers` -> `<slug>/_components/TopPerformersTab.tsx`; throws if it is missing. */
export function tabFile(slug: string, tab: string): string {
  const pascal = tab.replace(/(^|-)([a-z])/g, (_, _dash, c: string) => c.toUpperCase())
  const file = join(PROJECTS_DIR, slug, '_components', `${pascal}Tab.tsx`)
  if (!existsSync(file)) throw new Error(`tab "${tab}" of ${slug} has no ${pascal}Tab.tsx`)
  return file
}

/** Relative imports (static and `import()`) of `file` that resolve inside the slug dir. */
function localImports(file: string, slugDir: string): string[] {
  const out: string[] = []
  for (const m of source(file).matchAll(/(?:from|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const base = resolve(dirname(file), m[1] as string)
    const hit = [`${base}.tsx`, `${base}.ts`, join(base, 'index.tsx'), join(base, 'index.ts')].find(
      (f) => existsSync(f) && statSync(f).isFile(),
    )
    if (hit?.startsWith(slugDir)) out.push(hit)
  }
  return out
}

/** Local names of the chart roots `src` imports from recharts or lazy-charts. */
function chartRootNames(src: string): string[] {
  const names: string[] = []
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    if (!CHART_MODULE.test(m[2] as string)) continue
    for (const spec of (m[1] as string).split(',')) {
      const [imported, local] = spec
        .replace(/^\s*type\s+/, '')
        .split(/\s+as\s+/)
        .map((s) => s.trim())
      if (imported && CHART_ROOT.test(imported)) names.push(local || imported)
    }
  }
  return names
}

/** A `<Pie>` draws data labels unless it has no `label` prop or `label={false}`. */
function isLabelledPie(tag: string): boolean {
  return /\blabel(?=[\s=/>])/.test(tag) && !/\blabel=\{false\}/.test(tag)
}

function rendered(slug: string, skip: Set<string>): Omit<ChartUrl, 'url'> {
  const slugDir = join(PROJECTS_DIR, slug)
  const seen = new Set<string>()
  const queue = [join(slugDir, 'page.tsx')]
  while (queue.length > 0) {
    const file = queue.pop() as string
    if (seen.has(file) || skip.has(file)) continue
    seen.add(file)
    queue.push(...localImports(file, slugDir))
  }
  let charts = 0
  let labelledPies = 0
  let captions = 0
  for (const file of seen) {
    const src = source(file)
    for (const name of chartRootNames(src)) charts += openingTags(src, name).length
    labelledPies += openingTags(src, 'Pie').filter(isLabelledPie).length
    captions += [...src.matchAll(/\scaption=/g)].length
  }
  return { charts, labelledPies, captions }
}

export const CHART_PAGES: Array<{ slug: string; urls: ChartUrl[] }> = readdirSync(PROJECTS_DIR, {
  withFileTypes: true,
})
  .filter((d) => d.isDirectory() && d.name !== '[slug]' && d.name !== 'data')
  .map((d) => d.name)
  .filter((slug) =>
    componentFiles(slug).some((f) => /from ['"]recharts['"]/.test(readFileSync(f, 'utf8'))),
  )
  .sort()
  .map((slug) => {
    const tabs = tabsFor(slug)
    if (tabs.length === 0) return { slug, urls: [{ url: `/projects/${slug}`, ...rendered(slug, new Set()) }] }
    const files = new Map(tabs.map((t) => [t, tabFile(slug, t)]))
    return {
      slug,
      urls: tabs.map((t) => ({
        url: `/projects/${slug}?tab=${t}`,
        ...rendered(slug, new Set([...files].filter(([other]) => other !== t).map(([, f]) => f))),
      })),
    }
  })

if (CHART_PAGES.length < 10) {
  throw new Error(`chart page discovery found ${CHART_PAGES.length} slugs, expected at least 10`)
}

/** Unique `--color-*` custom properties referenced by src/lib/charts.ts. */
export const CHART_TOKEN_VARS: string[] = [
  ...new Set(
    [
      ...readFileSync(join(process.cwd(), 'src/lib/charts.ts'), 'utf8').matchAll(
        /var\((--color-[a-z0-9-]+)\)/g,
      ),
    ].map((m) => m[1] as string),
  ),
]

/** The chartTints values in src/lib/charts.ts (token mixes with the card), as written. */
export const CHART_TINTS: string[] = [
  ...new Set(
    [
      ...readFileSync(join(process.cwd(), 'src/lib/charts.ts'), 'utf8').matchAll(
        /'(color-mix\(in srgb, var\(--color-[a-z0-9-]+\) \d+%, var\(--color-card\)\))'/g,
      ),
    ].map((m) => m[1] as string),
  ),
]
{
  const charts = readFileSync(join(process.cwd(), 'src/lib/charts.ts'), 'utf8')
  const block = /export const chartTints = \{([^}]*)\}/.exec(charts)?.[1] ?? ''
  const entries = block.split('\n').filter((line) => /^\s*\w+:/.test(line)).length
  if (entries === 0 || entries !== CHART_TINTS.length) {
    throw new Error('chartTints changed shape: update CHART_TINTS in e2e/_helpers/chart-pages.ts')
  }
}

/**
 * ChartSkeleton (src/components/charts/chart-skeleton.tsx), the loading box every lazy
 * chart chunk shows until it mounts. Checked against the source so the selector cannot
 * drift from the component.
 */
export const CHART_SKELETON = 'div[aria-hidden="true"].animate-pulse.bg-muted.rounded-lg'
{
  const skeleton = readFileSync(
    join(process.cwd(), 'src/components/charts/chart-skeleton.tsx'),
    'utf8',
  )
  const body = skeleton.slice(skeleton.indexOf('export function ChartSkeleton'))
  if (!/aria-hidden="true"/.test(body) || !/'animate-pulse bg-muted rounded-lg'/.test(body)) {
    throw new Error('ChartSkeleton markup changed: update CHART_SKELETON in e2e/_helpers/chart-pages.ts')
  }
}
