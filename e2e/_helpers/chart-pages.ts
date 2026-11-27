import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Chart pages and tab URLs, discovered from source so a new chart or tab is
 * covered without editing the spec. Read as text: no app code is imported.
 * Not a spec: Playwright only collects `*.spec.ts`.
 */
const PROJECTS_DIR = join(process.cwd(), 'src/app/projects')

const TABS_TUPLE = /const tabs = \[([^\]]*)\] as const/

function componentFiles(slug: string): string[] {
  const dir = join(PROJECTS_DIR, slug, '_components')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.tsx'))
    .map((d) => join(dir, d.name))
}

function tabsFor(slug: string): string[] {
  for (const file of componentFiles(slug)) {
    if (!file.endsWith('PageContent.tsx')) continue
    const match = TABS_TUPLE.exec(readFileSync(file, 'utf8'))
    if (!match?.[1]) continue
    return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1] as string)
  }
  return []
}

export const CHART_PAGES: Array<{ slug: string; urls: string[] }> = readdirSync(PROJECTS_DIR, {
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
    return {
      slug,
      urls: tabs.length > 0 ? tabs.map((t) => `/projects/${slug}?tab=${t}`) : [`/projects/${slug}`],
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
