// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Client code never reaches the db layer (BUNDLE-03).
 *
 * Until v1.6, `src/lib/schemas.ts` imported `postStatus`/`contentType` from
 * `@/db/schema` for its Zod enums. `contact-form.tsx` and `use-contact-form.ts`
 * (client) import `schemas.ts`, so /contact shipped a ~271 KB raw Drizzle chunk to
 * every visitor. The enum values now live in the dependency-free `src/db/enums.ts`.
 *
 * Walks the import graph from every `'use client'` module under src (the directive
 * must be the first statement; comments may precede it) plus
 * `instrumentation-client.ts`, one breadth-first walk per root so each client entry
 * prints its own chain. It follows static imports, `export … from`, dynamic
 * `import()` and `require()`, resolving `@/` and relative specifiers. Type-only
 * imports (`import type`, `export type`, brace lists where every name is `type`)
 * are skipped: the compiler erases them. A `'use server'` module is a boundary: the
 * client receives only an action reference, so its imports (email-service, Drizzle,
 * Resend) are never followed. Another client module is not followed either: it is a
 * root of its own. Fails on any specifier that reaches `src/db/*` (except
 * `src/db/enums.ts`), `@/lib/db`, `drizzle-orm`, `@neondatabase/*`, `resend` or
 * `server-only`, printing the chain. `scripts/check-client-bundle.mjs` checks what
 * the bundler actually emitted.
 */

const ROOT = process.cwd()
const SCANNED = /\.(?:ts|tsx|js|mjs|cjs)$/
const CLIENT_ENTRIES = ['instrumentation-client.ts']
const FORBIDDEN_SPECIFIER =
  /^(?:@\/db(?:\/(?!enums$).+)?|@\/lib\/db|drizzle-orm(?:\/.+)?|@neondatabase\/.+|resend(?:\/.+)?|server-only)$/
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

/** The source with leading whitespace and comments removed, so the first statement leads. */
function firstStatement(source: string): string {
  let rest = source
  for (;;) {
    const trimmed = rest.replace(/^\s+/, '')
    if (trimmed.startsWith('//')) {
      const end = trimmed.indexOf('\n')
      rest = end < 0 ? '' : trimmed.slice(end + 1)
    } else if (trimmed.startsWith('/*')) {
      const end = trimmed.indexOf('*/')
      rest = end < 0 ? '' : trimmed.slice(end + 2)
    } else return trimmed
  }
}

const isClientModule = (source: string) => /^(['"])use client\1/.test(firstStatement(source))
const isServerBoundary = (source: string) => /^(['"])use server\1/.test(firstStatement(source))

/** Block and line comments removed (used on an import clause, which holds no strings but names). */
const stripClauseComments = (clause: string) =>
  clause.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')

/** True when an import/export clause carries only types (erased by the compiler). */
function typeOnlyClause(clause: string): boolean {
  const text = stripClauseComments(clause)
  const open = text.indexOf('{')
  const close = text.lastIndexOf('}')
  if (open < 0 || close < open) return false
  if (text.slice(0, open).trim() !== '' || text.slice(close + 1).trim() !== '') return false
  const names = text
    .slice(open + 1, close)
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean)
  return names.length > 0 && names.every((n) => /^type\s/.test(n))
}

/**
 * An import/export clause: default and namespace names (any characters but quotes,
 * braces, `;`, `(`, `)`, `=`, so a non-ASCII name matches; one flat character class,
 * never nested quantifiers, so matching stays linear per statement), then an optional `{ … }`
 * list that may hold anything but `}` (comments, string-named imports, non-ASCII), then
 * more names. Quotes outside the braces end it, so the clause can never run on past a
 * side-effect import into a later statement.
 */
const NAMES = String.raw`[^{}'"\`;()=]*?`
const CLAUSE = String.raw`${NAMES}(?:\{[^}]*\})?${NAMES}`
const STATEMENT = new RegExp(
  String.raw`(?:^|[\n;])[ \t]*(?:import|export)\s+(type\s+)?(?:(${CLAUSE})\s*from\s*)?['"]([^'"\n]+)['"]`,
  'g'
)

/**
 * Module specifiers that survive compilation: static import/export-from (multi-line
 * too, comments and string names inside the braces included), side-effect imports,
 * dynamic import() and require(); type-only statements and all-`type` brace lists are
 * dropped. A statement must start a line (after whitespace) or follow a `;`, so a
 * commented-out `// import … 'x'` is not one.
 */
function valueSpecifiers(source: string): string[] {
  const out: string[] = []
  for (const m of source.matchAll(STATEMENT)) {
    if (m[1]) continue
    if (m[2] && typeOnlyClause(m[2])) continue
    out.push(m[3] as string)
  }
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

const forbiddenPath = (path: string) =>
  (path.startsWith('src/db/') && path !== 'src/db/enums.ts') || path === 'src/lib/db.ts'

/** Forbidden imports reachable from one client root, with the chain, plus every module visited. */
function forbiddenFromClientRoot(root: string, fs: Fs): { hits: string[]; visited: Set<string> } {
  const parent = new Map<string, string | null>([[root, null]])
  const queue = [root]
  const hits: string[] = []
  const chain = (path: string): string => {
    const up = parent.get(path)
    return up ? `${chain(up)} -> ${path}` : path
  }
  while (queue.length > 0) {
    const file = queue.shift() as string
    for (const specifier of valueSpecifiers(fs.read(file))) {
      if (FORBIDDEN_SPECIFIER.test(specifier)) {
        hits.push(`${chain(file)} imports '${specifier}'`)
        continue
      }
      const next = resolveLocal(file, specifier, fs)
      if (!next) continue
      if (forbiddenPath(next)) {
        hits.push(`${chain(file)} imports '${specifier}'`)
        continue
      }
      if (parent.has(next)) continue
      parent.set(next, file)
      if (!SCANNED.test(next)) continue
      const source = fs.read(next)
      if (isServerBoundary(source) || isClientModule(source)) continue
      queue.push(next)
    }
  }
  return { hits, visited: new Set(parent.keys()) }
}

function clientRoots(fs: Fs): string[] {
  return [...sourceFiles('src').filter((path) => isClientModule(fs.read(path))), ...CLIENT_ENTRIES]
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
  it('finds every form of value import, including multi-line, side-effect, re-export, dynamic and require', () => {
    const source = [
      "import {\n  a,\n  b,\n} from '@/lib/a'",
      "import './side-effect'",
      "export { c } from './c'",
      "export * from './d'",
      "import * as e from 'e'",
      "import f, { g } from 'f'",
      "const x = 1; import h from '@/lib/h'",
      "const lazy = await import('./lazy')",
      "const req = require( 'r' )",
    ].join('\n')
    expect(valueSpecifiers(source)).toEqual([
      '@/lib/a',
      './side-effect',
      './c',
      './d',
      'e',
      'f',
      '@/lib/h',
      './lazy',
      'r',
    ])
  })

  it('finds imports whose lists hold comments, string names or non-ASCII names', () => {
    const source = [
      "import {\n  a, // keep\n  b,\n} from '@/lib/db'",
      "import { a /* x */ } from '@/lib/one'",
      "import { 'x-y' as z } from '@/lib/two'",
      "import { café } from '@/lib/three'",
      'import été from "@/lib/four"',
      "import './side-effect'\nconst s = 'from'\nimport c from '@/lib/five'",
      "export { a, b }\nimport { type T } from '@/lib/six'",
    ].join('\n')
    expect(valueSpecifiers(source)).toEqual([
      '@/lib/db',
      '@/lib/one',
      '@/lib/two',
      '@/lib/three',
      '@/lib/four',
      './side-effect',
      '@/lib/five',
    ])
  })

  it('ignores commented-out imports and mere mentions', () => {
    const source = [
      "// import { db } from '@/lib/db'",
      " * import { db } from '@/lib/db'",
      "const note = 'from drizzle-orm'",
      "/* from '@/db/schema' */",
    ].join('\n')
    expect(valueSpecifiers(source)).toEqual([])
  })

  it('skips type-only imports and exports, keeps mixed and default imports', () => {
    const source = [
      "import type { PostStatus } from '@/db/schema'",
      "export type { ContentType } from '@/db/schema'",
      "import { type A, type B } from '@/db/index'",
      "import { type C, D } from './mixed'",
      "import E, { type F } from './default'",
      "import {\n  type G, // note\n  type H,\n} from '@/db/schema'",
    ].join('\n')
    expect(valueSpecifiers(source)).toEqual(['./mixed', './default'])
  })

  it('forbids the db layer and server-only packages by specifier, not look-alikes', () => {
    for (const s of [
      'drizzle-orm',
      'drizzle-orm/pg-core',
      '@neondatabase/serverless',
      'resend',
      'server-only',
      '@/db',
      '@/db/schema',
      '@/lib/db',
    ]) {
      expect(FORBIDDEN_SPECIFIER.test(s), s).toBe(true)
    }
    for (const s of ['@/db/enums', 'drizzle-orm-fake', 'my-resend', '@/lib/db-utils']) {
      expect(FORBIDDEN_SPECIFIER.test(s), s).toBe(false)
    }
  })

  it("detects 'use client' only as the first statement", () => {
    expect(isClientModule("// header\n/* block */\n'use client'\nexport const a = 1")).toBe(true)
    expect(isClientModule('"use client";\nexport const a = 1')).toBe(true)
    expect(
      isClientModule(
        "/**\n * Pure module, imported by 'use client' code.\n */\nexport const HOSTS = ['a']"
      )
    ).toBe(false)
    expect(isClientModule("export const a = 1\n// 'use client'")).toBe(false)
    expect(isServerBoundary("'use server'\nimport { db } from '@/lib/db'")).toBe(true)
  })

  it("stops at a 'use server' boundary but reports a plain module that reaches the db", () => {
    const fs = memoryFs({
      'src/components/form.tsx':
        "'use client'\nimport { submit } from '@/app/actions'\nimport { limits } from '@/lib/plain'",
      'src/app/actions.ts':
        "'use server'\nimport { db } from '@/lib/db'\nexport async function submit() {}",
      'src/lib/plain.ts': "import { db } from '@/lib/db'\nexport const limits = 1",
      'src/lib/db.ts': "export { db } from '@/db'",
    })
    const result = forbiddenFromClientRoot('src/components/form.tsx', fs)
    expect(result.hits).toEqual(["src/components/form.tsx -> src/lib/plain.ts imports '@/lib/db'"])
    expect(result.visited.has('src/app/actions.ts')).toBe(true)

    const boundaryOnly = memoryFs({
      'src/components/form.tsx': "'use client'\nimport { submit } from '@/app/actions'",
      'src/app/actions.ts':
        "'use server'\nimport { db } from '@/lib/db'\nexport async function submit() {}",
    })
    const clean = forbiddenFromClientRoot('src/components/form.tsx', boundaryOnly)
    expect(clean.hits).toEqual([])
    expect(clean.visited.has('src/app/actions.ts')).toBe(true)
  })

  it('reports a relative import into src/db and throws on an unresolvable local import', () => {
    const fs = memoryFs({
      'src/components/x.tsx': "'use client'\nimport { y } from '../lib/y'",
      'src/lib/y.ts': "import { postStatus } from '../db/schema'\nexport const y = 1",
      'src/db/schema.ts': 'export const postStatus = 1',
    })
    expect(forbiddenFromClientRoot('src/components/x.tsx', fs).hits).toEqual([
      "src/components/x.tsx -> src/lib/y.ts imports '../db/schema'",
    ])
    const enums = memoryFs({
      'src/components/x.tsx': "'use client'\nimport { V } from '../db/enums'",
      'src/db/enums.ts': "export const V = ['A'] as const",
    })
    expect(forbiddenFromClientRoot('src/components/x.tsx', enums).hits).toEqual([])
    const broken = memoryFs({
      'src/components/x.tsx': "'use client'\nimport { a } from '@/lib/missing'",
    })
    expect(() => forbiddenFromClientRoot('src/components/x.tsx', broken)).toThrow(/cannot resolve/)
  })
})

describe('client code never reaches the db layer', () => {
  it('no client module reaches src/db (except enums), @/lib/db, drizzle-orm, @neondatabase, resend or server-only', () => {
    const roots = clientRoots(diskFs)
    expect(roots.length).toBeGreaterThan(100)
    for (const entry of CLIENT_ENTRIES) expect(diskFs.isFile(entry), entry).toBe(true)
    expect(roots).toContain('instrumentation-client.ts')
    expect(roots).toContain('src/components/contact/contact-form.tsx')
    expect(roots).toContain('src/app/contact/contact-client.tsx')
    // A plain hook (no directive), reached through contact-client.tsx, not a root.
    expect(roots).not.toContain('src/hooks/use-contact-form.ts')
    expect(roots).not.toContain('src/lib/featured-image-hosts.ts')

    const hits = new Set<string>()
    const visited = new Set<string>()
    for (const root of roots) {
      const result = forbiddenFromClientRoot(root, diskFs)
      for (const hit of result.hits) hits.add(hit)
      for (const path of result.visited) visited.add(path)
    }
    expect(visited.has('src/hooks/use-contact-form.ts')).toBe(true)
    expect(visited.has('src/lib/contact-schemas.ts')).toBe(true)
    // The boundary was reached and really stopped the walk.
    expect(visited.has('src/app/contact/actions.ts')).toBe(true)
    expect(visited.has('src/lib/email-service.ts')).toBe(false)
    expect([...hits].sort()).toEqual([])
  })
})
