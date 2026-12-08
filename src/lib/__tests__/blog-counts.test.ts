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

describe('no incremental count writes in src', () => {
  const sources = scannedSources()

  it('scans a plausible number of files', () => {
    expect(sources.length).toBeGreaterThanOrEqual(100)
  })

  it('has no +/- on a postCount column and no direct postCount .set', () => {
    const offenders = sources.filter(
      ({ source }) => /\.postCount\}\s*[-+]/.test(source) || /\.set\(\{\s*postCount\b/.test(source)
    )
    expect(offenders.map((f) => f.path)).toEqual([])
  })
})
