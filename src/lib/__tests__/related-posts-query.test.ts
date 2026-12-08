// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PgDialect, QueryBuilder } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import { blogPosts } from '@/db/schema'

const calls = vi.hoisted(() => ({
  select: vi.fn(),
  from: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  rows: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    select: (fields: unknown) => {
      calls.select(fields)
      return {
        from: (table: unknown) => {
          calls.from(table)
          return {
            where: (w: unknown) => {
              calls.where(w)
              return {
                orderBy: (...o: unknown[]) => {
                  calls.orderBy(...o)
                  return {
                    limit: (n: number) => {
                      calls.limit(n)
                      return calls.rows()
                    },
                  }
                },
              }
            },
          }
        },
      }
    },
  },
}))

import { getRelatedPostRows } from '../related-posts-query'

const dialect = new PgDialect()

function statement() {
  const fields = calls.select.mock.calls[0]?.[0]
  const where = calls.where.mock.calls[0]?.[0] as SQL
  const order = calls.orderBy.mock.calls[0] as SQL[]
  const limit = calls.limit.mock.calls[0]?.[0] as number
  return new QueryBuilder()
    .select(fields)
    .from(blogPosts)
    .where(where)
    .orderBy(...order)
    .limit(limit)
    .toSQL()
}

const compiledKeys = () =>
  (calls.orderBy.mock.calls[0] as SQL[]).map((k) => dialect.sqlToQuery(k.getSQL()).sql)

// The D-11 ordering written independently of SQL.
const ORACLE_KEYS = ['sharedTags', 'sameCategory', 'publishedAt', 'id'] as const
type OracleKey = (typeof ORACLE_KEYS)[number]

interface Fixture {
  id: string
  categoryId: string | null
  publishedAt: Date | null
  tagIds: string[]
}

function rankRelated(rows: Fixture[], current: Fixture, keys: readonly OracleKey[] = ORACLE_KEYS) {
  const shared = (r: Fixture) => r.tagIds.filter((t) => current.tagIds.includes(t)).length
  const same = (r: Fixture) =>
    current.categoryId !== null && r.categoryId === current.categoryId ? 1 : 0
  const time = (r: Fixture) => r.publishedAt?.getTime() ?? Number.NEGATIVE_INFINITY
  const cmp: Record<OracleKey, (a: Fixture, b: Fixture) => number> = {
    sharedTags: (a, b) => shared(b) - shared(a),
    sameCategory: (a, b) => same(b) - same(a),
    publishedAt: (a, b) => (time(b) === time(a) ? 0 : time(b) > time(a) ? 1 : -1),
    id: (a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
  }
  return rows
    .filter((r) => r.id !== current.id)
    .sort((a, b) => {
      for (const k of keys) {
        const d = cmp[k](a, b)
        if (d !== 0) return d
      }
      return 0
    })
    .map((r) => r.id)
}

const KEY_PATTERNS: Record<OracleKey, RegExp> = {
  sharedTags: /select count\(\*\) from "post_tags"/,
  sameCategory: /^case when "blog_posts"\."categoryId" = \$\d+ then 1 else 0 end desc$/,
  publishedAt: /"blog_posts"\."publishedAt" desc nulls last/,
  id: /"blog_posts"\."id" desc/,
}

function mappedKeys(): OracleKey[] {
  return compiledKeys().map((sqlText) => {
    const hit = ORACLE_KEYS.filter((k) => KEY_PATTERNS[k].test(sqlText))
    expect(hit).toHaveLength(1)
    return hit[0] as OracleKey
  })
}

describe('getRelatedPostRows', () => {
  beforeEach(() => {
    for (const fn of Object.values(calls)) fn.mockReset()
    calls.rows.mockReturnValue(Promise.resolve([{ slug: 'a' }]))
  })

  it('selects only the bounded fields and resolves the rows', async () => {
    const rows = await getRelatedPostRows({
      currentId: 'p1',
      categoryId: 'c1',
      tagIds: ['t1', 't2'],
      limit: 3,
    })
    expect(rows).toEqual([{ slug: 'a' }])
    expect(calls.select).toHaveBeenCalledTimes(1)
    expect(Object.keys(calls.select.mock.calls[0]?.[0])).toEqual([
      'slug',
      'title',
      'excerpt',
      'publishedAt',
      'contentHead',
    ])
    expect(calls.limit).toHaveBeenCalledWith(3)
    expect(calls.orderBy.mock.calls[0]).toHaveLength(4)
  })

  it('reads the body only through the bounded head and filters to live published posts', async () => {
    await getRelatedPostRows({ currentId: 'p1', categoryId: 'c1', tagIds: ['t1', 't2'], limit: 3 })
    const { sql, params } = statement()
    expect(sql).toContain('left("content", 4000) as "content_head"')
    expect(sql).not.toContain('search_vector')
    // The body is never selected whole: every mention of the column sits inside left(...).
    const whole = sql.match(/"content"/g)?.length ?? 0
    const bounded = sql.match(/left\("content"/g)?.length ?? 0
    expect(whole).toBe(bounded)
    expect(bounded).toBe(1)
    expect(sql).toContain('"blog_posts"."status" = $')
    expect(sql).toContain('"blog_posts"."deletedAt" is null')
    expect(sql).toContain('"blog_posts"."id" <> $')
    expect(params).toContain('PUBLISHED')
    expect(params).toContain('p1')
  })

  it('pins the full statement for a tagged, categorized post', async () => {
    await getRelatedPostRows({ currentId: 'p1', categoryId: 'c1', tagIds: ['t1', 't2'], limit: 3 })
    const { sql, params } = statement()
    expect(sql).toBe(
      'select "slug", "title", "excerpt", "publishedAt", left("content", 4000) as "content_head" from "blog_posts" ' +
        'where ("blog_posts"."status" = $1 and "blog_posts"."deletedAt" is null and "blog_posts"."id" <> $2) ' +
        'order by (select count(*) from "post_tags" where "post_tags"."postId" = "blog_posts"."id" and "post_tags"."tagId" in ($3, $4)) desc, ' +
        'case when "blog_posts"."categoryId" = $5 then 1 else 0 end desc, ' +
        '"blog_posts"."publishedAt" desc nulls last, "blog_posts"."id" desc limit $6'
    )
    expect(params).toEqual(['PUBLISHED', 'p1', 't1', 't2', 'c1', 3])
  })

  it('binds each tag id as its own param, never an array', async () => {
    await getRelatedPostRows({ currentId: 'p1', categoryId: 'c1', tagIds: ['t1'], limit: 3 })
    const { sql, params } = statement()
    expect(sql).toContain('in ($3)')
    expect(params.filter((p) => Array.isArray(p))).toEqual([])
  })

  it('drops the tag key for an untagged post', async () => {
    await getRelatedPostRows({ currentId: 'p1', categoryId: 'c1', tagIds: [], limit: 3 })
    const { sql } = statement()
    expect(calls.orderBy.mock.calls[0]).toHaveLength(3)
    expect(sql).not.toContain('post_tags')
    expect(sql).not.toContain('in ()')
    expect(mappedKeys()).toEqual(['sameCategory', 'publishedAt', 'id'])
  })

  it.each([undefined, null])('is pure recency when untagged and category is %s', async (cat) => {
    await getRelatedPostRows({ currentId: 'p1', categoryId: cat, tagIds: [], limit: 3 })
    const { sql } = statement()
    expect(calls.orderBy.mock.calls[0]).toHaveLength(2)
    expect(sql).not.toContain('case when')
    expect(mappedKeys()).toEqual(['publishedAt', 'id'])
  })

  it('maps the tagged, categorized keys onto the oracle keys', async () => {
    await getRelatedPostRows({ currentId: 'p1', categoryId: 'c1', tagIds: ['t1', 't2'], limit: 3 })
    expect(mappedKeys()).toEqual(['sharedTags', 'sameCategory', 'publishedAt', 'id'])
  })

  it('never emits a constant ORDER BY key', async () => {
    for (const input of [
      { categoryId: 'c1', tagIds: ['t1'] },
      { categoryId: 'c1', tagIds: [] },
      { categoryId: null, tagIds: [] },
    ]) {
      calls.orderBy.mockReset()
      await getRelatedPostRows({ currentId: 'p1', limit: 3, ...input })
      const { sql } = statement()
      expect(sql).not.toMatch(/order by\s+\d|,\s*\d+\s+(asc|desc)/i)
    }
  })
})

describe('rankRelated oracle (D-11)', () => {
  const d = (day: number) => new Date(Date.UTC(2026, 5, day))
  const current: Fixture = { id: 'cur', categoryId: 'c1', publishedAt: d(1), tagIds: ['t1', 't2'] }
  const rows: Fixture[] = [
    { id: 'p-none-new', categoryId: 'c2', publishedAt: d(20), tagIds: [] },
    { id: 'p-one', categoryId: 'c2', publishedAt: d(2), tagIds: ['t1'] },
    { id: 'p-two', categoryId: 'c2', publishedAt: d(1), tagIds: ['t1', 't2'] },
    { id: 'p-one-cat', categoryId: 'c1', publishedAt: d(3), tagIds: ['t2'] },
    { id: 'p-one-new', categoryId: 'c2', publishedAt: d(9), tagIds: ['t2'] },
    { id: 'p-one-null', categoryId: 'c2', publishedAt: null, tagIds: ['t2'] },
    { id: 'p-tie-a', categoryId: 'c2', publishedAt: d(5), tagIds: ['t1'] },
    { id: 'p-tie-b', categoryId: 'c2', publishedAt: d(5), tagIds: ['t1'] },
    current,
  ]

  it('ranks by shared tags, then category, then recency with null last, then id', () => {
    expect(rankRelated(rows, current)).toEqual([
      'p-two',
      'p-one-cat',
      'p-one-new',
      'p-tie-b',
      'p-tie-a',
      'p-one',
      'p-one-null',
      'p-none-new',
    ])
  })

  it('an untagged current post ranks category first, then recency', () => {
    const untagged = { ...current, tagIds: [] }
    expect(rankRelated(rows, untagged)[0]).toBe('p-one-cat')
    expect(rankRelated(rows, untagged)).toEqual(
      rankRelated(rows, untagged, ['sameCategory', 'publishedAt', 'id'])
    )
  })

  it('an uncategorized, untagged current post gets pure recency', () => {
    const bare = { ...current, tagIds: [], categoryId: null }
    expect(rankRelated(rows, bare)).toEqual(rankRelated(rows, bare, ['publishedAt', 'id']))
    expect(rankRelated(rows, bare)[0]).toBe('p-none-new')
  })
})
