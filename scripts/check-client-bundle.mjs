#!/usr/bin/env node
/**
 * check-client-bundle.mjs — prove no Drizzle, Neon or Resend code ships to the browser.
 *
 * WHY THIS EXISTS
 * Until v1.6, src/lib/schemas.ts imported its enum values from @/db/schema. The
 * contact form (client) imports schemas.ts, so /contact shipped a ~271 KB raw
 * (~77 KB gzip) Drizzle chunk to every visitor. The Vitest import-graph guard
 * (src/lib/__tests__/no-client-drizzle.test.ts) catches the imports; this checks
 * what the bundler actually emitted. The same scan covers the other two server-only
 * packages (@neondatabase/serverless, resend), whose code carries the DB URL and the
 * API key handling.
 *
 * WHAT IT CHECKS (after `bun run build`)
 * 1. Every .js file under .next/static/chunks is scanned for markers that survive
 *    minification. Drizzle: `Symbol.for("drizzle:` (entity kinds, table symbols),
 *    `drizzle:entityKind`, the `"drizzle-orm"` tracer name, and the PgTable,
 *    PgColumn and PgEnum class names. `pgTable`/`pgEnum` are NOT markers: they are
 *    local identifiers the minifier mangles, so they never appear (0 hits on the
 *    build that leaked) and would make a vacuous check. Neon and Resend: quoted
 *    literals from each package's own source (header names, error texts, the API
 *    host), picked because they are in the built server chunks and in no client chunk
 *    (NEON_MARKERS, RESEND_MARKERS). A hit names the package: `resend: Missing API key`.
 * 2. Each route's first-load chunks (.next/diagnostics/route-bundle-stats.json
 *    firstLoadChunkPaths) are mapped, so a hit is reported as
 *    `route -> chunk -> markers`. A marked chunk no route loads first is still a
 *    failure (`lazy chunk`): it ships on demand. A listed chunk that does not exist
 *    is a failure.
 * 3. It logs the /contact first-load size (raw, and gzip as the sum of per-chunk
 *    gzip at the default level) so CI shows the number; it does not gate on it.
 *
 * Usage: node scripts/check-client-bundle.mjs [projectRoot]
 *        (or CHECK_CLIENT_BUNDLE_DIR=<projectRoot>; default: the current directory)
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

/** Drizzle markers that survive minification (proved against the build that leaked). */
export const DRIZZLE_MARKERS = [
  { package: 'drizzle-orm', name: 'drizzle symbol', pattern: /Symbol\.for\("drizzle:/ },
  { package: 'drizzle-orm', name: 'drizzle:entityKind', pattern: /drizzle:entityKind/ },
  { package: 'drizzle-orm', name: 'drizzle-orm', pattern: /["']drizzle-orm["']/ },
  { package: 'drizzle-orm', name: 'PgTable', pattern: /\bPgTable\b/ },
  { package: 'drizzle-orm', name: 'PgColumn', pattern: /\bPgColumn\b/ },
  { package: 'drizzle-orm', name: 'PgEnum', pattern: /\bPgEnum/ },
]

/**
 * @neondatabase/serverless markers: quoted literals taken from the package's own source.
 * The first three (two request header names and an error text) belong to the neon-http
 * `neon()` path this app uses: each was present in the built server chunks (src_lib_db)
 * and in no client chunk when chosen, 2026-12-02. The last one is the Pool error text on
 * the WebSocket `Pool`/`Client` path, which the app never imports, so a client import of
 * that path (which tree-shakes away the neon-http code) still fails the check.
 */
export const NEON_MARKERS = [
  { package: '@neondatabase/serverless', name: 'Neon-Array-Mode', pattern: /["'`]Neon-Array-Mode["'`]/ },
  {
    package: '@neondatabase/serverless',
    name: 'Neon-Raw-Text-Output',
    pattern: /["'`]Neon-Raw-Text-Output["'`]/,
  },
  {
    package: '@neondatabase/serverless',
    name: 'Neon internal error',
    pattern: /["'`]Neon internal error: unexpected result format["'`]/,
  },
  {
    package: '@neondatabase/serverless',
    name: 'Neon Pool ended',
    pattern: /["'`]Cannot use a pool after calling end on the pool["'`]/,
  },
]

/** resend markers: quoted literals from the package's source, chosen the same way. */
export const RESEND_MARKERS = [
  { package: 'resend', name: 'Resend API Error', pattern: /["'`]\[Resend API Error\]:["'`]/ },
  { package: 'resend', name: 'api.resend.com', pattern: /["'`]https:\/\/api\.resend\.com["'`]/ },
  {
    package: 'resend',
    name: 'Missing API key',
    pattern: /["'`]Missing API key\. Pass it to the constructor/,
  },
]

/** Server-only packages whose code must never reach a client chunk. */
export const CLIENT_FORBIDDEN_MARKERS = [...DRIZZLE_MARKERS, ...NEON_MARKERS, ...RESEND_MARKERS]

/** `package: marker` for every marker a chunk's source contains. */
export function scanChunk(source) {
  return CLIENT_FORBIDDEN_MARKERS.filter((m) => m.pattern.test(source)).map(
    (m) => `${m.package}: ${m.name}`
  )
}

function jsFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return jsFiles(path)
    return name.endsWith('.js') ? [path] : []
  })
}

/** Scan a project root's build output. */
export function scanBuild(root) {
  const chunkDir = join(root, '.next', 'static', 'chunks')
  const statsFile = join(root, '.next', 'diagnostics', 'route-bundle-stats.json')
  for (const path of [chunkDir, statsFile]) {
    if (!existsSync(path)) {
      return {
        problems: [`no build output: ${path} missing; run \`bun run build\` first`],
        scanned: 0,
        referenced: 0,
        contact: null,
      }
    }
  }
  const stats = JSON.parse(readFileSync(statsFile, 'utf8'))
  if (!Array.isArray(stats) || stats.length === 0) {
    return {
      problems: [`no build output: ${statsFile} lists no routes; run \`bun run build\` first`],
      scanned: 0,
      referenced: 0,
      contact: null,
    }
  }
  const problems = []
  const markers = new Map()
  const files = jsFiles(chunkDir)
  for (const file of files) markers.set(file, scanChunk(readFileSync(file, 'latin1')))

  const referenced = new Set()
  let contact = null
  for (const row of stats) {
    if (!Array.isArray(row.firstLoadChunkPaths)) {
      problems.push(`${row.route ?? '(unnamed route)'}: no firstLoadChunkPaths in ${statsFile}`)
      continue
    }
    const marked = []
    let raw = 0
    let gz = 0
    for (const rel of row.firstLoadChunkPaths) {
      const file = join(root, rel)
      if (!existsSync(file)) {
        problems.push(`${row.route} -> ${rel} is listed as a first-load chunk but does not exist`)
        continue
      }
      referenced.add(file)
      const found = markers.get(file) ?? scanChunk(readFileSync(file, 'latin1'))
      if (found.length) marked.push(`${basename(file)} -> ${found.join(', ')}`)
      const buf = readFileSync(file)
      raw += buf.length
      gz += gzipSync(buf).length
    }
    for (const m of marked) problems.push(`${row.route} -> ${m}`)
    if (row.route === '/contact') contact = { raw, gz }
  }
  for (const [file, found] of markers) {
    if (found.length && !referenced.has(file)) {
      problems.push(`lazy chunk ${basename(file)} -> ${found.join(', ')}`)
    }
  }
  // A scan of nothing proves nothing (e.g. a future Next emitting another extension).
  if (files.length === 0 || referenced.size === 0) {
    problems.push(
      `no client chunks found: ${files.length} .js files under ${chunkDir}, ${referenced.size} referenced by first loads`
    )
  }
  return { problems, scanned: files.length, referenced: referenced.size, contact }
}

function main(root) {
  const { problems, scanned, referenced, contact } = scanBuild(root)
  if (problems.length > 0) {
    console.error(`check-client-bundle: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`)
    return 1
  }
  console.log(
    `check-client-bundle: ${scanned} chunks scanned, ${referenced} referenced by first loads, no Drizzle, Neon or Resend markers; /contact first load ${
      contact ? `${contact.raw} B raw, ${contact.gz} B gzip` : 'not in the route stats'
    } (sum of per-chunk gzip -6)`
  )
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(main(process.argv[2] ?? process.env.CHECK_CLIENT_BUNDLE_DIR ?? process.cwd()))
}
