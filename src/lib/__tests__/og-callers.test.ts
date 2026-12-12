// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { filesUnder, rel, scannedSources, stripComments } from './source-scan'
import { readFileSync } from 'node:fs'

const FREE_TEXT_KEY = /(?:^|[^\w$])(?:title|subtitle|category)\s*:/
const FREE_TEXT_QUERY = /[?&](?:title|subtitle|category)=/
const FREE_TEXT_PARAMS = /URLSearchParams\(\s*\{[^}]*?(?:^|[^\w$])(?:title|subtitle|category)\s*:/s

/** Text of the balanced `(...)` that opens at `open`, or the rest of the source. */
function balancedArgs(src: string, open: number): string {
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++
    else if (src[i] === ')' && --depth === 0) return src.slice(open, i + 1)
  }
  return src.slice(open)
}

/**
 * Free-text `/api/og` card URLs: an `ogImageUrl({ title | subtitle | category })` call, or an
 * `api/og` occurrence whose following statement carries a `title=`/`subtitle=`/`category=` query
 * or a `URLSearchParams` with one of those keys (D-06, D-07).
 */
function findFreeTextOg(source: string): string[] {
  const src = stripComments(source)
  const found: string[] = []
  for (const m of src.matchAll(/ogImageUrl\s*\(/g)) {
    const args = balancedArgs(src, m.index + m[0].length - 1)
    if (FREE_TEXT_KEY.test(args)) found.push(`ogImageUrl${args}`)
  }
  for (const m of src.matchAll(/api\/og/g)) {
    const tail = src.slice(m.index, m.index + 300)
    const end = tail.search(/[;\n]\s*\n|;/)
    const stmt = end === -1 ? tail : tail.slice(0, end)
    if (FREE_TEXT_QUERY.test(stmt) || FREE_TEXT_PARAMS.test(stmt)) found.push(stmt.trim())
  }
  return found
}

const ALLOWED: Record<string, string> = {
  'e2e/og-cards.spec.ts': 'sends title/subtitle/category to prove the route ignores them',
}

const DOLLAR = '$'

describe('findFreeTextOg detector', () => {
  it('catches free-text card URLs', () => {
    expect(findFreeTextOg(`\`/api/og?title=${DOLLAR}{t}\``)).toHaveLength(1)
    expect(findFreeTextOg("ogImageUrl({ title: 'X', project: 'y' })")).toHaveLength(1)
    expect(
      findFreeTextOg(`canonicalUrl(\`/api/og?${DOLLAR}{new URLSearchParams({ title: 'Blog' })}\`)`)
    ).toHaveLength(1)
  })
  it('passes key-only callers and unrelated params', () => {
    expect(findFreeTextOg('new URLSearchParams({ subtitle: s })')).toHaveLength(0)
    expect(findFreeTextOg("ogImageUrl({ page: 'tools' })")).toHaveLength(0)
    expect(findFreeTextOg("ogPostUrl(slug, 'card')")).toHaveLength(0)
  })
})

describe('no free-text /api/og URLs', () => {
  const files = [
    ...scannedSources(['src']),
    ...filesUnder('e2e', /\.ts$/).map((f) => ({
      path: rel(f),
      source: readFileSync(f, 'utf8'),
    })),
  ]

  it('scans enough files that mention the card route', () => {
    const mentioning = files.filter((f) => /api\/og|ogImageUrl/.test(f.source))
    expect(mentioning.length).toBeGreaterThan(20)
  })

  for (const { path, source } of files) {
    if (!/api\/og|ogImageUrl/.test(source)) continue
    it(`${path} builds no free-text card URL`, () => {
      if (path in ALLOWED) return
      expect(findFreeTextOg(source)).toEqual([])
    })
  }
})
