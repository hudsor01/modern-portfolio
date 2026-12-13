// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The ISR case-study routes are listed by hand in scripts/check-isr-expire.mjs, the
 * growth test and two e2e specs. This discovers them from disk (a page that is
 * `force-static` with a numeric `revalidate`) and fails when any list is missing one.
 */
const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

function pages(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name)
    if (e.isDirectory()) {
      if (e.name === '__tests__' || e.name === 'node_modules') continue
      out.push(...pages(full))
    } else if (e.name === 'page.tsx') out.push(full)
  }
  return out
}

function discoveredIsrRoutes(): string[] {
  const appDir = join(ROOT, 'src/app')
  return pages(appDir)
    .filter((file) => {
      const src = readFileSync(file, 'utf8')
      return (
        /^export const dynamic = 'force-static'$/m.test(src) &&
        /^export const revalidate = \d+$/m.test(src)
      )
    })
    .map((file) => `/${relative(appDir, join(file, '..')).split(sep).join('/')}`)
    .sort()
}

function requiredRoutesInScript(): string[] {
  const m = /const REQUIRED_ISR_ROUTES = \[([^\]]*)\]/.exec(read('scripts/check-isr-expire.mjs'))
  if (!m) throw new Error('REQUIRED_ISR_ROUTES not found in scripts/check-isr-expire.mjs')
  return [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1] ?? '').sort()
}

describe('ISR routes have one discovered source of truth', () => {
  const discovered = discoveredIsrRoutes()

  it('finds the case-study pages on disk', () => {
    expect(discovered.length).toBeGreaterThanOrEqual(3)
    expect(discovered).toContain('/projects/revenue-kpi')
  })

  it('scripts/check-isr-expire.mjs REQUIRED_ISR_ROUTES equals the discovered set', () => {
    expect(requiredRoutesInScript()).toEqual(discovered)
  })

  it.each(discovered)('growth.test.ts lists %s', (route) => {
    const slug = route.split('/').at(-1) ?? ''
    expect(read('src/lib/data-service/__tests__/growth.test.ts')).toContain(`'${slug}'`)
  })

  it.each(['e2e/security-headers.spec.ts', 'e2e/lcp-candidate.spec.ts'])(
    '%s covers every discovered route',
    (spec) => {
      const text = read(spec)
      for (const route of discovered) expect(text).toContain(`'${route}'`)
    }
  )
})
