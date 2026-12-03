// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CLIENT_FORBIDDEN_MARKERS,
  scanBuild,
  scanChunk,
} from '../../../scripts/check-client-bundle.mjs'

/**
 * scripts/check-client-bundle.mjs (CI build job, right after check:server-runtime)
 * fails when a client chunk carries Drizzle code. /contact shipped a ~271 KB raw
 * Drizzle chunk until v1.6 because src/lib/schemas.ts imported @/db/schema. These pin
 * the marker detection, the route -> chunk -> marker report, the lazy-chunk rule, the
 * missing-output failure and the wiring (package script, CI step order).
 */

const ROOT = process.cwd()
const CLEAN =
  'function n(e){return e&&e.__esModule?e:{default:e}}var r=Symbol.for("react.element");'
const LEAK = 'var a=Symbol.for("drizzle:entityKind");class o{static[a]="PgTable"}'
const NEON_LEAK =
  'h={"Neon-Array-Mode":"true","Neon-Raw-Text-Output":"false"};throw Error("Neon internal error: unexpected result format")'
const RESEND_LEAK =
  'r("[Resend API Error]:",e);u=t||"https://api.resend.com";x=\'Missing API key. Pass it to the constructor `new Resend("re_123")`\''

function fixture(chunks: Record<string, string>, routes: Record<string, string[]>): string {
  const root = mkdtempSync(join(tmpdir(), 'client-bundle-'))
  mkdirSync(join(root, '.next', 'static', 'chunks'), { recursive: true })
  mkdirSync(join(root, '.next', 'diagnostics'), { recursive: true })
  for (const [name, source] of Object.entries(chunks)) {
    writeFileSync(join(root, '.next', 'static', 'chunks', name), source)
  }
  const stats = Object.entries(routes).map(([route, names]) => ({
    route,
    firstLoadUncompressedJsBytes: 0,
    firstLoadChunkPaths: names.map((n) => `.next/static/chunks/${n}`),
  }))
  writeFileSync(
    join(root, '.next', 'diagnostics', 'route-bundle-stats.json'),
    JSON.stringify(stats)
  )
  return root
}

describe('scanChunk', () => {
  it('finds the Drizzle symbol and entityKind markers', () => {
    const found = scanChunk('…Symbol.for("drizzle:entityKind")…')
    expect(found).toContain('drizzle-orm: drizzle:entityKind')
    expect(found).toContain('drizzle-orm: drizzle symbol')
  })

  it('finds every Neon marker and names the package', () => {
    expect(scanChunk(NEON_LEAK)).toEqual([
      '@neondatabase/serverless: Neon-Array-Mode',
      '@neondatabase/serverless: Neon-Raw-Text-Output',
      '@neondatabase/serverless: Neon internal error',
    ])
  })

  it('finds the Neon Pool path on its own (no neon-http code in the chunk)', () => {
    expect(
      scanChunk('if(this.ending)throw Error("Cannot use a pool after calling end on the pool")')
    ).toEqual(['@neondatabase/serverless: Neon Pool ended'])
  })

  it('finds every Resend marker and names the package', () => {
    expect(scanChunk(RESEND_LEAK)).toEqual([
      'resend: Resend API Error',
      'resend: api.resend.com',
      'resend: Missing API key',
    ])
  })

  it('finds every marker in a synthetic minified chunk', () => {
    const source =
      'Symbol.for("drizzle:Name");x.getTracer("drizzle-orm","0.45.4");class PgTable{}class PgColumn{}class PgEnumColumn{}'
    expect(scanChunk(source)).toEqual(
      CLIENT_FORBIDDEN_MARKERS.filter((m) => m.package === 'drizzle-orm')
        .map((m) => `${m.package}: ${m.name}`)
        .filter((n) => n !== 'drizzle-orm: drizzle:entityKind')
    )
  })

  it('passes minified React-like code with no markers', () => {
    expect(scanChunk(CLEAN)).toEqual([])
  })

  it('does not match look-alikes or the bare word in prose', () => {
    expect(scanChunk('class PgTableX{}')).toEqual([])
    expect(scanChunk('"We store posts with drizzle and Postgres"')).toEqual([])
    expect(
      scanChunk('"Neon-Array-Mode-X"; "Resend API Error"; "https://api.resend.community"')
    ).toEqual([])
    expect(scanChunk('"Powered by neon and resend: missing API key"')).toEqual([])
  })
})

describe('scanBuild', () => {
  it('reports the route, the chunk and the markers of a first-load hit', () => {
    const root = fixture(
      { 'a.js': CLEAN, 'leak.js': LEAK },
      { '/': ['a.js'], '/contact': ['a.js', 'leak.js'] }
    )
    try {
      const result = scanBuild(root)
      expect(result.problems).toEqual([
        '/contact -> leak.js -> drizzle-orm: drizzle symbol, drizzle-orm: drizzle:entityKind, drizzle-orm: PgTable',
      ])
      expect(result.scanned).toBe(2)
      expect(result.referenced).toBe(2)
      expect(result.contact?.raw).toBe(CLEAN.length + LEAK.length)
      expect(result.contact?.gz).toBeGreaterThan(0)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('reports a marked chunk no route loads first as a lazy chunk', () => {
    const root = fixture({ 'a.js': CLEAN, 'lazy.js': LEAK }, { '/contact': ['a.js'] })
    try {
      expect(scanBuild(root).problems).toEqual([
        'lazy chunk lazy.js -> drizzle-orm: drizzle symbol, drizzle-orm: drizzle:entityKind, drizzle-orm: PgTable',
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('names resend on a first-load hit and Neon on a lazy hit', () => {
    const root = fixture(
      { 'a.js': CLEAN, 'mail.js': RESEND_LEAK, 'lazy.js': NEON_LEAK },
      { '/contact': ['a.js', 'mail.js'] }
    )
    try {
      expect(scanBuild(root).problems).toEqual([
        '/contact -> mail.js -> resend: Resend API Error, resend: api.resend.com, resend: Missing API key',
        'lazy chunk lazy.js -> @neondatabase/serverless: Neon-Array-Mode, @neondatabase/serverless: Neon-Raw-Text-Output, @neondatabase/serverless: Neon internal error',
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('passes a clean build', () => {
    const root = fixture({ 'a.js': CLEAN }, { '/': ['a.js'], '/contact': ['a.js'] })
    try {
      expect(scanBuild(root).problems).toEqual([])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('fails when there is nothing to scan or a stats row has no chunk list', () => {
    const noChunks = fixture({}, { '/contact': [] })
    try {
      expect(scanBuild(noChunks).problems).toEqual([
        `no client chunks found: 0 .js files under ${join(noChunks, '.next', 'static', 'chunks')}, 0 referenced by first loads`,
      ])
    } finally {
      rmSync(noChunks, { recursive: true, force: true })
    }
    const root = fixture({ 'a.js': CLEAN }, { '/': ['a.js'] })
    try {
      const statsFile = join(root, '.next', 'diagnostics', 'route-bundle-stats.json')
      const stats = JSON.parse(readFileSync(statsFile, 'utf8')) as Array<Record<string, unknown>>
      stats.push({ route: '/contact' })
      writeFileSync(statsFile, JSON.stringify(stats))
      expect(scanBuild(root).problems).toEqual([`/contact: no firstLoadChunkPaths in ${statsFile}`])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('fails without build output and on a listed chunk that does not exist', () => {
    const empty = mkdtempSync(join(tmpdir(), 'client-bundle-'))
    try {
      expect(scanBuild(empty).problems[0]).toMatch(/^no build output: /)
    } finally {
      rmSync(empty, { recursive: true, force: true })
    }
    const root = fixture({ 'a.js': CLEAN }, { '/contact': ['a.js', 'gone.js'] })
    try {
      expect(scanBuild(root).problems).toEqual([
        '/contact -> .next/static/chunks/gone.js is listed as a first-load chunk but does not exist',
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('wiring', () => {
  it('package.json runs the script as check:client-bundle', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    expect(pkg.scripts['check:client-bundle']).toBe('node scripts/check-client-bundle.mjs')
  })

  it('the CI build job runs it right after check:server-runtime', () => {
    const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8')
    const start = ci.indexOf('\n  build:\n')
    expect(start).toBeGreaterThan(-1)
    const next = ci.slice(start + 1).search(/\n {2}[\w-]+:\n/)
    const job = next < 0 ? ci.slice(start) : ci.slice(start, start + 1 + next)
    const runs = [...job.matchAll(/^\s+run: (.+)$/gm)].map((m) => (m[1] as string).trim())
    const i = runs.indexOf('bun run check:server-runtime')
    expect(i).toBeGreaterThan(-1)
    expect(runs[i + 1]).toBe('bun run check:client-bundle')
  })
})
