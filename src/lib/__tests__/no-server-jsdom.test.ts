// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * No module the server can load imports jsdom.
 *
 * #272 sanitized blog bodies on the server with DOMPurify over a jsdom window. On
 * Vercel every /blog/[slug] render then failed with ERR_REQUIRE_ESM: jsdom 31
 * requires html-encoding-sniffer, which requires the ESM-only @exodus/bytes, and
 * the function runtime would not load it (pinning engines.node to 24.x did not
 * help). It was reverted in #273. Locally `next build` and `node server.js` work,
 * so only this guard catches a repeat before a deploy.
 *
 * Walks the static import graph from every non-test module under src/app and
 * src/lib plus the server entry points (src/proxy.ts, instrumentation.ts, the
 * Sentry server/edge configs), following `@/` and relative imports through the
 * whole tree, and fails on any reachable module that imports `jsdom` (or
 * `isomorphic-dompurify`, which bundles it). `'use client'` modules are walked
 * too: the server renders them as well. Test files are never roots, and jsdom
 * stays a devDependency (the Vitest environment).
 */

const ROOT = process.cwd()
const FORBIDDEN = /^(?:jsdom|isomorphic-dompurify)(?:\/|$)/
const SCANNED = /\.(?:ts|tsx|js|mjs|cjs)$/
const SERVER_ENTRIES = [
  'src/proxy.ts',
  'instrumentation.ts',
  'sentry.server.config.ts',
  'sentry.edge.config.ts',
]
const RESOLVE_SUFFIXES = [
  '',
  '.ts',
  '.tsx',
  '.d.ts',
  '.js',
  '.mjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
]

interface Fs {
  read(path: string): string
  isFile(path: string): boolean
}

const diskFs: Fs = {
  read: (path) => readFileSync(join(ROOT, path), 'utf8'),
  isFile: (path) => existsSync(join(ROOT, path)) && statSync(join(ROOT, path)).isFile(),
}

const isTest = (path: string) => /(?:^|\/)__tests__\//.test(path) || /\.test\.tsx?$/.test(path)

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = `${dir}/${name}`
    if (statSync(join(ROOT, path)).isDirectory())
      return name === '__tests__' ? [] : sourceFiles(path)
    return /\.tsx?$/.test(name) && !isTest(path) ? [path] : []
  })
}

/**
 * Module specifiers a source loads: static import/export-from (multi-line too),
 * side-effect imports, dynamic import() and require(). A statement must start a
 * line (after whitespace) or follow a `;`, so a commented-out `// import … 'x'`
 * is not one. A dynamic import or require named inside a comment is reported:
 * a false positive fails loudly, a false negative would not.
 */
function specifiersOf(source: string): string[] {
  const out: string[] = []
  const statement =
    /(?:^|[\n;])[ \t]*(?:import|export)\s+(?:type\s+)?(?:[\w$*\s{},]*?\s*from\s*)?['"]([^'"\n]+)['"]/g
  for (const m of source.matchAll(statement)) out.push(m[1] as string)
  for (const m of source.matchAll(/\b(?:import|require)\(\s*['"]([^'"\n]+)['"]\s*\)/g)) {
    out.push(m[1] as string)
  }
  return out
}

/** Repo-relative path of a local specifier, or null for a package. Throws if it does not resolve. */
function resolveLocal(from: string, specifier: string, fs: Fs): string | null {
  let base: string
  if (specifier.startsWith('@/')) base = `src/${specifier.slice(2)}`
  else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    base = relative(ROOT, join(ROOT, dirname(from), specifier))
  } else return null
  for (const suffix of RESOLVE_SUFFIXES) if (fs.isFile(base + suffix)) return base + suffix
  throw new Error(`${from}: cannot resolve '${specifier}'`)
}

/** Every reachable module that imports a forbidden package, with the chain that reaches it. */
function forbiddenImports(roots: readonly string[], fs: Fs): string[] {
  const parent = new Map<string, string | null>(roots.map((root) => [root, null]))
  const queue = [...roots]
  const hits: string[] = []
  const chain = (path: string): string => {
    const up = parent.get(path)
    return up ? `${chain(up)} -> ${path}` : path
  }
  while (queue.length > 0) {
    const file = queue.shift() as string
    if (!SCANNED.test(file)) continue
    for (const specifier of specifiersOf(fs.read(file))) {
      if (FORBIDDEN.test(specifier)) {
        hits.push(`${chain(file)} imports '${specifier}'`)
        continue
      }
      const next = resolveLocal(file, specifier, fs)
      if (next && !parent.has(next)) {
        parent.set(next, file)
        queue.push(next)
      }
    }
  }
  return hits
}

function memoryFs(files: Record<string, string>): Fs {
  return {
    read: (path) => {
      const source = files[path]
      if (source === undefined) throw new Error(`no file ${path}`)
      return source
    },
    isFile: (path) => path in files,
  }
}

describe('detectors', () => {
  it('finds every form of import, including multi-line, side-effect, dynamic and require', () => {
    const source = [
      "import {\n  JSDOM,\n  type DOMWindow,\n} from 'jsdom'",
      'import "jsdom/lib/jsdom/living"',
      "export { JSDOM as Dom } from 'jsdom'",
      "import type { X } from './types'",
      "const a = 1; import b from '@/lib/b'",
      "const lazy = await import('isomorphic-dompurify')",
      "const req = require( 'jsdom' )",
    ].join('\n')
    expect(specifiersOf(source)).toEqual([
      'jsdom',
      'jsdom/lib/jsdom/living',
      'jsdom',
      './types',
      '@/lib/b',
      'isomorphic-dompurify',
      'jsdom',
    ])
  })

  it('ignores commented-out imports and mere mentions', () => {
    const source = [
      "// import { JSDOM } from 'jsdom'",
      " * import { JSDOM } from 'jsdom'",
      "const note = 'jsdom keeps id=timeline'",
      "/* from 'jsdom' */",
    ].join('\n')
    expect(specifiersOf(source)).toEqual([])
  })

  it('matches jsdom and isomorphic-dompurify only, subpaths included', () => {
    for (const s of ['jsdom', 'jsdom/lib/api.js', 'isomorphic-dompurify']) {
      expect(FORBIDDEN.test(s), s).toBe(true)
    }
    for (const s of ['dompurify', 'jsdom-global', 'my-jsdom', '@/lib/jsdom']) {
      expect(FORBIDDEN.test(s), s).toBe(false)
    }
  })

  it('follows @/ and relative imports to a transitive jsdom import and names the chain', () => {
    const fs = memoryFs({
      'src/app/page.tsx': "import { a } from '@/lib/a'\nimport './style.css'",
      'src/app/style.css': '',
      'src/lib/a.ts': "export { b as a } from '../components/b'",
      'src/components/b/index.tsx':
        "'use client'\nimport { JSDOM } from 'jsdom'\nexport const b = 1",
    })
    expect(forbiddenImports(['src/app/page.tsx'], fs)).toEqual([
      "src/app/page.tsx -> src/lib/a.ts -> src/components/b/index.tsx imports 'jsdom'",
    ])
  })

  it('passes a graph with no jsdom import and fails one with an unresolvable local import', () => {
    const clean = memoryFs({
      'src/app/page.tsx': "import DOMPurify from 'dompurify'\nimport { a } from '@/lib/a'",
      'src/lib/a.ts': 'export const a = 1',
    })
    expect(forbiddenImports(['src/app/page.tsx'], clean)).toEqual([])
    const broken = memoryFs({ 'src/app/page.tsx': "import { a } from '@/lib/missing'" })
    expect(() => forbiddenImports(['src/app/page.tsx'], broken)).toThrow(/cannot resolve/)
  })
})

describe('server code never imports jsdom', () => {
  it('no module reachable from src/app, src/lib or a server entry imports jsdom', () => {
    const roots = [...sourceFiles('src/app'), ...sourceFiles('src/lib'), ...SERVER_ENTRIES]
    expect(roots.length).toBeGreaterThan(200)
    for (const entry of SERVER_ENTRIES) expect(diskFs.isFile(entry), entry).toBe(true)
    expect(forbiddenImports(roots, diskFs)).toEqual([])
  })

  it('jsdom is a devDependency only', () => {
    const pkg = JSON.parse(diskFs.read('package.json')) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    expect(pkg.dependencies?.jsdom).toBeUndefined()
    expect(pkg.dependencies?.['isomorphic-dompurify']).toBeUndefined()
    expect(pkg.devDependencies?.jsdom).toBeDefined()
  })
})
