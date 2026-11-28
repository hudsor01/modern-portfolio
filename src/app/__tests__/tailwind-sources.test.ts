// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { compile } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

/**
 * Tailwind scans production source only. Its automatic detection read every
 * non-ignored file in the repository (tests, e2e specs, scripts, configs), and each
 * class-shaped string there (guard fixtures, palette and chart-hex seeds, test
 * selectors) shipped as an unused rule: 34 of them before globals.css declared
 * `source(none)`, `@source '../'` and `@source not '../**\/__tests__'`.
 *
 * The check reads what Tailwind itself resolves: `compile()` returns the `root` and
 * `sources` that @tailwindcss/postcss hands to its scanner (root `none` adds nothing,
 * so the scanner sees exactly `sources`).
 */

/**
 * Scan sentinel. A real arbitrary utility, written literally on purpose: this file sits
 * under __tests__, so if Tailwind ever scans it again (a config edit, or a Tailwind
 * release that treats the exclusion differently) the build ships `order: 987`, which
 * e2e/transitions.spec.ts asserts is absent from the served CSS.
 */
const TEST_SCAN_SENTINEL = 'order-[987]'

const ROOT = process.cwd()
const SRC = join(ROOT, 'src')
const GLOBALS = join(SRC, 'app', 'globals.css')

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return cssFiles(full)
    return name.endsWith('.css') ? [full] : []
  })
}

async function resolvedSources(css: string, base = dirname(GLOBALS)) {
  const compiler = await compile(css, {
    base,
    loadStylesheet: async (id, from) => {
      const path =
        id === 'tailwindcss' ? join(ROOT, 'node_modules/tailwindcss/index.css') : resolve(from, id)
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
    },
  })
  return {
    root: compiler.root,
    sources: compiler.sources.map((s) => ({
      path: resolve(s.base, s.pattern),
      negated: s.negated,
    })),
  }
}

/** Problems with a resolved scan: anything scanned outside src, or tests not excluded. */
function sourceProblems({ root, sources }: Awaited<ReturnType<typeof resolvedSources>>) {
  const problems: string[] = []
  if (root !== 'none') problems.push(`root is ${JSON.stringify(root)}, not none (auto-detection)`)
  const included = sources.filter((s) => !s.negated).map((s) => s.path)
  const excluded = sources.filter((s) => s.negated).map((s) => s.path)
  if (included.length !== 1 || included[0] !== SRC)
    problems.push(`scans ${JSON.stringify(included)}, not exactly src`)
  if (!excluded.includes(join(SRC, '**', '__tests__')))
    problems.push('does not exclude src/**/__tests__')
  return problems
}

const IMPORT = "@import 'tailwindcss'"

describe('Tailwind sources', () => {
  it('rejects automatic detection of the whole repository', async () => {
    expect(sourceProblems(await resolvedSources(`${IMPORT};`))).toEqual([
      'root is null, not none (auto-detection)',
      'scans [], not exactly src',
      'does not exclude src/**/__tests__',
    ])
  })

  it('rejects a scan that keeps the tests or reaches past src', async () => {
    const noExclusion = `${IMPORT} source(none);\n@source '../';`
    expect(sourceProblems(await resolvedSources(noExclusion))).toEqual([
      'does not exclude src/**/__tests__',
    ])
    const repo = `${IMPORT} source(none);\n@source '../../';\n@source not '../**/__tests__';`
    expect(sourceProblems(await resolvedSources(repo))).toEqual([
      `scans ${JSON.stringify([ROOT])}, not exactly src`,
    ])
  })

  it('accepts src without its tests', async () => {
    const good = `${IMPORT} source(none);\n@source '../';\n@source not '../**/__tests__';`
    expect(sourceProblems(await resolvedSources(good))).toEqual([])
  })

  it('keeps the literal scan sentinel in this file, at the value the e2e check expects', () => {
    expect(TEST_SCAN_SENTINEL).toBe('order-[987]')
    const self = readFileSync(join(SRC, 'app', '__tests__', 'tailwind-sources.test.ts'), 'utf8')
    expect(self).toContain(`'${TEST_SCAN_SENTINEL}'`)
  })

  it('has globals.css as the only Tailwind entry under src', () => {
    const entries = cssFiles(SRC).filter((file) => {
      const css = readFileSync(file, 'utf8')
      return /@import\s+['"]tailwindcss['"]|@tailwind\b|@source\b/.test(css)
    })
    expect(entries).toEqual([GLOBALS])
  })

  it('holds for globals.css', async () => {
    expect(sourceProblems(await resolvedSources(readFileSync(GLOBALS, 'utf8')))).toEqual([])
  })
})
