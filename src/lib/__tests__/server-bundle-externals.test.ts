// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  aliasProblems,
  KNOWN_ALIASES,
  listAliases,
  MUST_BE_BUNDLED,
} from '../../../scripts/check-server-runtime.mjs'

/**
 * The blog sanitizer's packages stay bundled into the server chunks.
 *
 * Vercel's function runtime cannot require() an ES module (#272: an external
 * jsdom took down every /blog/[slug]). sanitize-html requires htmlparser2, which
 * is ESM-only, and parse5 is ESM-only: they work only because Turbopack bundles
 * them. A package becomes external when it is in `serverExternalPackages` or in
 * Next's own default list, so both are pinned here. After a build,
 * scripts/check-server-runtime.mjs (CI build job) checks the real output: only
 * known aliases under .next/node_modules, and every page loads under
 * `node --no-experimental-require-module`.
 */

const ROOT = process.cwd()

function nextDefaultExternals(): string[] {
  const jsonc = readFileSync(
    join(ROOT, 'node_modules/next/dist/lib/server-external-packages.jsonc'),
    'utf8'
  )
  return [...jsonc.matchAll(/^\s*"([^"]+)",?\s*$/gm)].map((m) => m[1] as string)
}

describe('sanitizer packages are never server externals', () => {
  it('Next.js does not externalize them by default (re-check on every next bump)', () => {
    const defaults = nextDefaultExternals()
    expect(defaults).toContain('jsdom') // the parse is real: #272's package is on the list
    for (const pkg of MUST_BE_BUNDLED) expect(defaults, pkg).not.toContain(pkg)
  })

  it('next.config.js does not add them to serverExternalPackages', () => {
    const config = readFileSync(join(ROOT, 'next.config.js'), 'utf8')
    if (!config.includes('serverExternalPackages')) return
    // Present: it must be a literal array this test can read, without them.
    const match = config.match(/serverExternalPackages\s*:\s*\[([^\]]*)\]/)
    expect(match, 'serverExternalPackages must be a literal array').not.toBeNull()
    const listed = [...(match?.[1] ?? '').matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1])
    for (const pkg of MUST_BE_BUNDLED) expect(listed, pkg).not.toContain(pkg)
  })

  it('every ESM-only package the sanitizers load is in MUST_BE_BUNDLED', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }
    expect(pkg.dependencies['sanitize-html']).toBeDefined()
    expect(pkg.dependencies.parse5).toBeDefined()
    const esmOnly = esmOnlyClosure(['sanitize-html', 'parse5'])
    expect(esmOnly).toContain('htmlparser2') // non-vacuous: the reason this exists
    expect(esmOnly).toContain('parse5')
    for (const name of esmOnly) expect(MUST_BE_BUNDLED, name).toContain(name)
  })
})

interface Manifest {
  type?: string
  exports?: unknown
  dependencies?: Record<string, string>
}

/** Whether `require()` of the package needs require(esm): ESM with no `require` export. */
function isEsmOnly(manifest: Manifest): boolean {
  if (manifest.type !== 'module') return false
  return !JSON.stringify(manifest.exports ?? {}).includes('"require"')
}

/**
 * The ESM-only packages among `roots` and their runtime dependencies, resolved
 * as Node does from each package's own directory (nested copies included).
 */
function esmOnlyClosure(roots: readonly string[]): string[] {
  const seen = new Set<string>()
  const found = new Set<string>()
  const visit = (name: string, fromDir: string) => {
    let dir = fromDir
    let manifestPath = ''
    for (;;) {
      const candidate = join(dir, 'node_modules', name, 'package.json')
      if (existsSync(candidate)) {
        manifestPath = candidate
        break
      }
      const parent = dirname(dir)
      if (parent === dir) throw new Error(`cannot resolve ${name} from ${fromDir}`)
      dir = parent
    }
    if (seen.has(manifestPath)) return
    seen.add(manifestPath)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest
    if (isEsmOnly(manifest)) found.add(name)
    for (const dep of Object.keys(manifest.dependencies ?? {})) visit(dep, dirname(manifestPath))
  }
  for (const root of roots) visit(root, ROOT)
  return [...found].sort()
}

describe('check-server-runtime alias rules', () => {
  it('accepts exactly the known externals', () => {
    expect(KNOWN_ALIASES.map((k) => k.pattern.source)).toHaveLength(3)
    expect(
      aliasProblems([
        '@sentry/server-runtime-injection-e7acc8d92084955d',
        'postcss-9745a0d11e3197ae',
        'prettier-3c69a91af3bc4731',
      ])
    ).toEqual([])
  })

  it("fails #272's jsdom alias, any unknown alias and a bundled package gone external", () => {
    expect(aliasProblems(['jsdom-4cccfac9827ebcfe'])).toEqual([
      'jsdom-4cccfac9827ebcfe: unknown server external (review, then add it to KNOWN_ALIASES)',
    ])
    expect(aliasProblems(['left-pad-0123456789abcdef'])).toHaveLength(1)
    for (const pkg of MUST_BE_BUNDLED) {
      expect(aliasProblems([`${pkg}-0123456789abcdef`]), pkg).toEqual([
        `${pkg}-0123456789abcdef: ${pkg} must be bundled into the server chunks, never external`,
      ])
    }
  })

  it('lists scoped and unscoped aliases from a .next/node_modules directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aliases-'))
    try {
      mkdirSync(join(dir, '@sentry', 'server-runtime-injection-abc12345'), { recursive: true })
      mkdirSync(join(dir, 'postcss-abc12345'))
      expect(listAliases(dir).sort()).toEqual([
        '@sentry/server-runtime-injection-abc12345',
        'postcss-abc12345',
      ])
      expect(listAliases(join(dir, 'missing'))).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
