// @vitest-environment node
import { PgDialect } from 'drizzle-orm/pg-core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { scannedSources } from './source-scan'

const { executeMock, errorMock } = vi.hoisted(() => ({ executeMock: vi.fn(), errorMock: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: { execute: executeMock } }))
vi.mock('@/lib/logger', () => ({
  createContextLogger: () => ({
    error: errorMock,
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  }),
}))

import { recomputeTaxonomyCounts } from '@/lib/blog-counts'

function pgResult(rowCount: number) {
  return { rows: [], fields: [], command: 'UPDATE', rowCount, rowAsArray: false }
}

function compiled(callIndex: number) {
  const { sql, params } = new PgDialect().sqlToQuery(executeMock.mock.calls[callIndex]?.[0])
  return { sql: sql.replace(/\s+/g, ' ').trim(), params }
}

beforeEach(() => {
  executeMock.mockReset()
  errorMock.mockReset()
})

describe('recomputeTaxonomyCounts', () => {
  it('runs the categories then the tags statement and returns true', async () => {
    executeMock.mockResolvedValue(pgResult(5))
    await expect(recomputeTaxonomyCounts()).resolves.toBe(true)
    expect(executeMock).toHaveBeenCalledTimes(2)
  })

  it('pins the categories statement', async () => {
    executeMock.mockResolvedValue(pgResult(5))
    await recomputeTaxonomyCounts()
    expect(compiled(0)).toEqual({
      sql: 'update "categories" set "postCount" = (select count(*)::int from "blog_posts" where "blog_posts"."categoryId" = "categories"."id" and "blog_posts"."status" = \'PUBLISHED\' and "blog_posts"."deletedAt" is null)',
      params: [],
    })
  })

  it('pins the tags statement', async () => {
    executeMock.mockResolvedValue(pgResult(5))
    await recomputeTaxonomyCounts()
    expect(compiled(1)).toEqual({
      sql: 'update "tags" set "postCount" = (select count(*)::int from "post_tags" inner join "blog_posts" on "blog_posts"."id" = "post_tags"."postId" where "post_tags"."tagId" = "tags"."id" and "blog_posts"."status" = \'PUBLISHED\' and "blog_posts"."deletedAt" is null)',
      params: [],
    })
  })

  it('writes no increments, no updatedAt and no outer WHERE', async () => {
    executeMock.mockResolvedValue(pgResult(5))
    await recomputeTaxonomyCounts()
    for (const i of [0, 1]) {
      const { sql } = compiled(i)
      expect(sql).not.toMatch(/\+ 1|- 1|updatedAt/)
      expect(sql).not.toMatch(/\) where /)
    }
  })

  it('logs a categories failure, still runs tags and returns false', async () => {
    const boom = new Error('boom')
    executeMock.mockRejectedValueOnce(boom).mockResolvedValueOnce(pgResult(1))
    await expect(recomputeTaxonomyCounts()).resolves.toBe(false)
    expect(executeMock).toHaveBeenCalledTimes(2)
    expect(errorMock).toHaveBeenCalledTimes(1)
    expect(errorMock).toHaveBeenCalledWith('Taxonomy count recompute failed', boom, {
      table: 'categories',
    })
  })

  it('wraps a non-Error tags failure in an Error', async () => {
    executeMock.mockResolvedValueOnce(pgResult(1)).mockRejectedValueOnce('nope')
    await expect(recomputeTaxonomyCounts()).resolves.toBe(false)
    const [message, error, context] = errorMock.mock.calls[0] ?? []
    expect(message).toBe('Taxonomy count recompute failed')
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('nope')
    expect(context).toEqual({ table: 'tags' })
  })

  it('never rejects when both statements fail', async () => {
    executeMock.mockRejectedValue(new Error('down'))
    await expect(recomputeTaxonomyCounts()).resolves.toBe(false)
    expect(errorMock).toHaveBeenCalledTimes(2)
  })
})

/** The argument text of each `<opener>(...)` call, balanced on parentheses. */
function callArgs(source: string, opener: RegExp): string[] {
  return [...source.matchAll(opener)].map((m) => {
    let depth = 0
    let i = (m.index ?? 0) + m[0].length - 1
    const start = i
    for (; i < source.length; i++) {
      if (source[i] === '(') depth++
      else if (source[i] === ')' && --depth === 0) break
    }
    return source.slice(start + 1, i)
  })
}

/**
 * Every way a file could write postCount other than the shared statements in
 * src/lib/taxonomy-count-sql.ts (which names the column through the schema):
 * a `+`/`-` on the column in a sql template, a `"postCount"` identifier in raw
 * SQL, `postCount` anywhere in a `.set(...)` argument, and a categories/tags
 * update whose `.set(...)` is not an object literal (`.set(stats)` hides what
 * it writes).
 */
function postCountWrites(source: string): string[] {
  const hits: string[] = []
  if (/\.postCount\}\s*[-+]/.test(source)) hits.push('sql increment')
  if (/"postCount"/.test(source)) hits.push('raw "postCount"')
  if (callArgs(source, /\.set\(/g).some((arg) => /\bpostCount\b/.test(arg))) {
    hits.push('postCount in .set()')
  }
  if (/\.update\(\s*(?:categories|tags)(?:Table)?\s*\)\s*\.set\(\s*(?!\{)/.test(source)) {
    hits.push('opaque categories/tags .set()')
  }
  return hits
}

describe('no other postCount writes in src, drizzle or scripts', () => {
  const sources = scannedSources(['src', 'drizzle', 'scripts'])
  // A sql template hole, written without a literal template hole in a plain string.
  const hole = (expr: string) => `$${'{'}${expr}}`

  it('scans a plausible number of files, the seed included', () => {
    expect(sources.length).toBeGreaterThanOrEqual(100)
    expect(sources.map((f) => f.path)).toContain('drizzle/seed.ts')
  })

  it.each([
    ['a sql increment', `sql\`${hole('categories.postCount')} + 1\``, 'sql increment'],
    ['a raw identifier', 'sql`update tags set "postCount" = "postCount" + 1`', 'raw "postCount"'],
    ['postCount as the first set key', '.set({ postCount: 1 })', 'postCount in .set()'],
    ['postCount after another key', '.set({ name, postCount: n })', 'postCount in .set()'],
    [
      'an opaque set on categories',
      'db.update(categories).set(stats)',
      'opaque categories/tags .set()',
    ],
    [
      'an opaque set on an aliased tags table',
      'db.update(tagsTable).set(row)',
      'opaque categories/tags .set()',
    ],
  ])('flags %s', (_label, source, hit) => {
    expect(postCountWrites(source)).toEqual([hit])
  })

  it('passes reads, inserts and other set() calls', () => {
    for (const source of [
      'orderBy(desc(categories.postCount))',
      '.values({ name, postCount: 0 })',
      'db.update(categories).set({ totalViews }).where(x)',
      'searchParams.set("page", "2")',
      `sql\`update ${hole('categories')} set ${hole('sql.identifier(categories.postCount.name)')} = 1\``,
    ]) {
      expect(postCountWrites(source), source).toEqual([])
    }
  })

  it('has no postCount write outside the shared statements', () => {
    const offenders = sources.flatMap(({ path, source }) =>
      postCountWrites(source).map((hit) => `${path}: ${hit}`)
    )
    expect(offenders).toEqual([])
  })
})
