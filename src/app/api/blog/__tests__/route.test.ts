// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import { LEDE_MAX, normalizeStoredSeoText, resolveExcerpt } from '@/lib/blog-excerpt'

// Disable rate limiting and CSRF guards by default — exercise them via
// explicit overrides per test.
vi.mock('@/lib/api-rate-limit', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).rateLimitModule()
)
vi.mock('@/lib/api-csrf', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).csrfModule()
)
vi.mock('@/lib/api-admin-auth', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).adminAuthModule(false)
)

// Mock the db module — the route uses db.query.blogPosts.findMany / findFirst
// for relational reads, db.select(...).from() for counts, db.insert(...).values(...).returning()
// for writes, and db.update(...).set(...).where(...) for counters.
// vi.hoisted lifts these mocks above the hoisted vi.mock factories so the
// factory closures can reference them at call time without TDZ errors.
const dbMocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  selectCount: vi.fn(),
  countWhere: vi.fn(),
  insertReturning: vi.fn(),
  insertVoid: vi.fn(),
  insertValues: vi.fn(),
  update: vi.fn(),
}))
vi.mock('@/lib/db', async () => {
  const { thenableFrom } = await import('@/lib/__tests__/_shared/api-mocks')
  const fromBuilder = () => {
    const p = dbMocks.selectCount()
    return {
      where: (w: unknown) => {
        dbMocks.countWhere(w)
        return p
      },
      ...thenableFrom(() => p),
    }
  }
  return {
    db: {
      query: {
        blogPosts: { findMany: dbMocks.findMany, findFirst: dbMocks.findFirst },
      },
      select: () => ({ from: () => fromBuilder() }),
      insert: () => ({
        values: (v: unknown) => {
          dbMocks.insertValues(v)
          const voidP = dbMocks.insertVoid()
          return {
            returning: () => dbMocks.insertReturning(),
            ...thenableFrom(() => voidP),
          }
        },
      }),
      update: () => ({ set: () => ({ where: () => dbMocks.update() }) }),
    },
  }
})

vi.mock('@/lib/blog-counts', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).blogCountsModule()
)

vi.mock('@/lib/logger', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).contextLoggerModule()
)

import { GET, POST } from '@/app/api/blog/route'
import { recomputeTaxonomyCounts } from '@/lib/blog-counts'
import { logger } from '@/lib/logger'
import { validateCSRFOrRespond } from '@/lib/api-csrf'
import { checkRateLimitOrRespond } from '@/lib/api-rate-limit'
import { isAdminRequest } from '@/lib/api-admin-auth'
import { expectStoppedByAdmin, expectStoppedByCsrf } from '@/lib/__tests__/_shared/admin-route'
import {
  expectAnonymousListQuery,
  expectMetaCutToLimit,
  expectRecomputedBetween,
  expectSanitized500,
  expectStatusBody,
  expectTrimmedMeta,
  insertedValues,
} from '@/lib/__tests__/_shared/api-route'

const sampleAuthorId = 'cl0000000000000000000001'
const sampleCategoryId = 'cl9876543210abcdefghijkl'

const samplePost = {
  id: 'post-id-1',
  title: 'Hello',
  slug: 'hello',
  excerpt: 'short',
  content: '# h',
  contentHead: '# h',
  contentType: 'MARKDOWN' as const,
  status: 'PUBLISHED' as const,
  metaTitle: null,
  metaDescription: null,
  keywords: [] as string[],
  canonicalUrl: null,
  featuredImage: null,
  featuredImageAlt: null,
  readingTime: 1,
  wordCount: 2,
  publishedAt: new Date('2026-01-01T00:00:00Z'),
  scheduledAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  authorId: sampleAuthorId,
  categoryId: sampleCategoryId,
  viewCount: 0,
  likeCount: 0,
  shareCount: 0,
  commentCount: 0,
  deletedAt: null,
  author: {
    id: sampleAuthorId,
    name: 'R',
    email: 'r@x.com',
    slug: 'r',
    bio: null,
    avatar: null,
    website: null,
    totalPosts: 1,
    totalViews: 0,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  },
  category: {
    id: sampleCategoryId,
    name: 'Cat',
    slug: 'cat',
    description: null,
    color: null,
    icon: null,
    postCount: 1,
    totalViews: 0,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  },
  tags: [] as Array<{ tag: unknown }>,
}

function reqGet(query = '', headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost:3000/api/blog${query}`, {
    headers: { 'x-forwarded-for': '1.2.3.4', ...headers },
  })
}
function reqPost(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost:3000/api/blog', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4', ...headers },
    body: JSON.stringify(body),
  })
}

/**
 * Reset every shared mock to its default before each test. `vi.clearAllMocks`
 * clears call history but keeps implementations and unconsumed `…Once` values,
 * so the POST block's `isAdminRequest → true` leaked into GET tests whenever
 * test order changed (exposed by `--sequence.shuffle`).
 */
function resetSharedMocks() {
  vi.clearAllMocks()
  vi.mocked(checkRateLimitOrRespond).mockReset().mockReturnValue(null)
  vi.mocked(validateCSRFOrRespond).mockReset().mockResolvedValue(null)
  vi.mocked(isAdminRequest).mockReset().mockReturnValue(false)
  vi.mocked(recomputeTaxonomyCounts).mockReset().mockResolvedValue(true)
  for (const mock of Object.values(dbMocks)) mock.mockReset()
}

// Admin passes; findFirst by slug finds no existing post, then the read-back returns the new post.
function primeCreateMocks() {
  vi.mocked(isAdminRequest).mockReturnValue(true)
  dbMocks.findFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce(samplePost)
  dbMocks.insertReturning.mockResolvedValue([{ id: samplePost.id }])
  dbMocks.insertVoid.mockResolvedValue(undefined)
}

// Anonymous limit=50 list of 10 KB bodies. Measured serialized size is
// 52,847 bytes (excerpts only); with the bodies leaked it would be over 700 KB.
const BLOG_LIST_BYTE_LIMIT = 100_000

function listRow(n: number) {
  return {
    ...samplePost,
    id: `post-${n}`,
    slug: `post-${n}`,
    excerpt: null,
    content: 'x'.repeat(10_000),
    contentHead: 'Forecast accuracy collapses when stages are seller-defined. '.repeat(70),
    tags: [1, 2].map((t) => ({
      tag: {
        id: `tag-${t}`,
        name: `tag ${t}`,
        slug: `tag-${t}`,
        description: null,
        color: null,
        postCount: 3,
        totalViews: 9,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    })),
  }
}

describe('GET /api/blog', () => {
  beforeEach(() => {
    resetSharedMocks()
    dbMocks.findMany.mockResolvedValue([samplePost])
    dbMocks.selectCount.mockResolvedValue([{ value: 1 }])
  })

  it('returns 200 with paginated success+data shape', async () => {
    const res = await GET(reqGet())
    const body = await expectStatusBody(res, 200, {
      success: true,
      pagination: { page: 1, limit: expect.any(Number), total: 1 },
    })
    expect(Array.isArray(body.data)).toBe(true)
    expect(body.data[0]).toMatchObject({ slug: 'hello' })
  })

  it('sets public-cacheable headers on the list', async () => {
    const res = await GET(reqGet())
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=60, s-maxage=300')
  })

  // Offset pages must never overlap: posts that tie on the sort column fall back to `id`.
  it.each([
    ['anonymous', false, ''],
    ['admin', true, ''],
    ['anonymous, sorted by title', false, '?sortBy=title&sortOrder=asc'],
  ])('orders the %s list with an id tie-break', async (_label, admin, query) => {
    vi.mocked(isAdminRequest).mockReturnValueOnce(admin)
    await GET(reqGet(query))
    const orderBy = dbMocks.findMany.mock.calls[0]?.[0]?.orderBy as SQL[]
    const sqls = orderBy.map((clause) => new PgDialect().sqlToQuery(clause).sql)
    expect(sqls).toEqual(
      query
        ? ['"blog_posts"."title" asc', '"blog_posts"."id" asc']
        : ['"blog_posts"."publishedAt" desc', '"blog_posts"."id" desc']
    )
  })

  it('short-circuits with rate-limit response', async () => {
    vi.mocked(checkRateLimitOrRespond).mockReturnValueOnce(
      NextResponse.json({ success: false }, { status: 429 })
    )
    const res = await GET(reqGet())
    expect(res.status).toBe(429)
    expect(dbMocks.findMany).not.toHaveBeenCalled()
  })

  it('returns 500 with sanitized error when db throws', async () => {
    dbMocks.findMany.mockRejectedValueOnce(new Error('SELECT failed at /var/lib/postgres'))
    const res = await GET(reqGet())
    await expectSanitized500(res, ['/var/lib/postgres'], true)
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it('rejects an invalid status query param with 400 (not a 500 from the enum query)', async () => {
    const res = await GET(reqGet('?status=BOGUS'))
    expect(res.status).toBe(400)
    expect(dbMocks.findMany).not.toHaveBeenCalled()
  })

  it('accepts a valid PostStatus query param', async () => {
    const res = await GET(reqGet('?status=PUBLISHED'))
    expect(res.status).toBe(200)
  })

  const listWhere = () => dbMocks.findMany.mock.calls[0]?.[0]?.where
  const whereSql = () => new PgDialect().sqlToQuery(listWhere())

  // Regression: the gate used to apply only when a caller sent neither
  // `status` nor `published`, so anonymous `?status=DRAFT` / `?published=false`
  // listed unpublished posts with full content. These compile the WHERE clause
  // that actually reached the query, not the intermediate filters object.
  describe('public visibility gate', () => {
    it.each([
      '',
      '?status=DRAFT',
      '?status=SCHEDULED,ARCHIVED',
      '?status=PUBLISHED',
      '?published=false',
      '?status=DRAFT&published=false',
    ])('anonymous "%s" sees only PUBLISHED, non-deleted posts', async (query) => {
      const res = await GET(reqGet(query))
      expect(res.status).toBe(200)
      // Exact SQL, so an and→or or eq→ne slip in buildBlogWhereClause fails here.
      const { sql, params } = whereSql()
      expect(sql).toBe('("blog_posts"."status" = $1 and "blog_posts"."deletedAt" is null)')
      expect(params).toEqual(['PUBLISHED'])
      // The pagination total must count the same rows, or it leaks how many
      // unpublished posts exist.
      expect(dbMocks.countWhere).toHaveBeenCalledWith(listWhere())
      expect(res.headers.get('Cache-Control')).toBe('public, max-age=60, s-maxage=300')
    })

    it('admin ?status=DRAFT gets drafts, never shared-cacheable', async () => {
      vi.mocked(isAdminRequest).mockReturnValueOnce(true)
      const res = await GET(reqGet('?status=DRAFT'))
      expect(res.status).toBe(200)
      const { sql, params } = whereSql()
      expect(params).toEqual(['DRAFT'])
      expect(sql).not.toContain('"deletedAt" is null')
      expect(dbMocks.countWhere).toHaveBeenCalledWith(listWhere())
      expect(res.headers.get('Cache-Control')).toBe('private, no-store, max-age=0, must-revalidate')
    })

    it('admin with no filters sees every status, never shared-cacheable', async () => {
      vi.mocked(isAdminRequest).mockReturnValueOnce(true)
      const res = await GET(reqGet())
      expect(listWhere()).toBeUndefined()
      expect(dbMocks.countWhere).toHaveBeenCalledWith(undefined)
      expect(res.headers.get('Cache-Control')).toBe('private, no-store, max-age=0, must-revalidate')
    })
  })

  const BAD_BOUND = 'Invalid dateFrom/dateTo; must be ISO 8601 dates in years 1-9999'

  describe('date bounds (BLOG-09)', () => {
    it.each([
      '?dateFrom=garbage&dateTo=2030-01-01',
      '?dateFrom=2026-01-01&dateTo=not-a-date',
      '?dateFrom=0000-01-01&dateTo=2030-01-01',
      '?dateFrom=2026-01-01&dateTo=%2B010000-01-01',
      '?dateTo=garbage',
      '?dateFrom=garbage',
      '?dateFrom=0000-01-01',
      '?dateTo=%2B010000-01-01',
      '?dateFrom=2026-02-30',
      '?dateTo=1',
      '?dateTo=2026-01',
      '?dateTo=2026-02-30T00:00:00Z',
      '?dateTo=2026-02-30T23:59:59Z',
      '?dateTo=2026-01-15T10:00',
      '?dateFrom=2026/01/15',
      '?dateFrom=Jan%2015%202026',
      '?dateFrom=2026-1-5',
    ])('rejects an unqueryable bound "%s" with 400, not a 500', async (query) => {
      const res = await GET(reqGet(query))
      expect(res.status).toBe(400)
      expect((await res.json()).error).toBe(BAD_BOUND)
      expect(dbMocks.findMany).not.toHaveBeenCalled()
    })

    it.each([
      '?dateFrom=2026-07-16&dateTo=2026-07-15',
      '?dateFrom=2026-07-15T12:00:00Z&dateTo=2026-07-15T11:59:59Z',
    ])('rejects a reversed range "%s" with 400', async (query) => {
      const res = await GET(reqGet(query))
      expect(res.status).toBe(400)
      expect((await res.json()).error).toBe('dateFrom must be on or before dateTo')
      expect(dbMocks.findMany).not.toHaveBeenCalled()
    })

    it.each([
      ['', undefined],
      ['?dateFrom=&dateTo=', undefined],
      ['?dateFrom=2026-01-15', [['>=', '2026-01-15T06:00:00.000Z']]],
      ['?dateTo=2026-07-15', [['<=', '2026-07-16T04:59:59.999Z']]],
      [
        '?dateFrom=2026-01-15&dateTo=2026-07-15',
        [
          ['>=', '2026-01-15T06:00:00.000Z'],
          ['<=', '2026-07-16T04:59:59.999Z'],
        ],
      ],
      [
        '?dateFrom=2026-07-15&dateTo=2026-07-15',
        [
          ['>=', '2026-07-15T05:00:00.000Z'],
          ['<=', '2026-07-16T04:59:59.999Z'],
        ],
      ],
      ['?dateFrom=2026-07-15T12:00:00Z', [['>=', '2026-07-15T12:00:00.000Z']]],
      ['?dateTo=2026-07-15T12:00:00Z', [['<=', '2026-07-15T12:00:00.000Z']]],
      [
        '?dateFrom=2026-01-15&dateTo=2026-07-15T12:00:00-05:00',
        [
          ['>=', '2026-01-15T06:00:00.000Z'],
          ['<=', '2026-07-15T17:00:00.000Z'],
        ],
      ],
      [
        '?dateFrom=2026-07-15T12:00:00Z&dateTo=2026-07-15',
        [
          ['>=', '2026-07-15T12:00:00.000Z'],
          ['<=', '2026-07-16T04:59:59.999Z'],
        ],
      ],
      // status and published are admin-only: the bounds apply, the gate stays.
      ['?status=DRAFT&dateFrom=2026-01-15', [['>=', '2026-01-15T06:00:00.000Z']]],
      ['?published=false&dateTo=2026-07-15', [['<=', '2026-07-16T04:59:59.999Z']]],
    ] as const)(
      'anonymous "%s" keeps the gate and applies only the bounds sent',
      async (query, bounds) => {
        const res = await GET(reqGet(query))
        expect(res.status).toBe(200)
        const { sql, params } = whereSql()
        // Date clauses come first, so the status param is last.
        expect(sql).toMatch(/"blog_posts"\."status" = \$\d+ and "blog_posts"\."deletedAt" is null/)
        expect(params.at(-1)).toBe('PUBLISHED')
        const ops = (bounds ?? []).map(([op]) => op)
        expect(sql.includes('"publishedAt" >=')).toBe(ops.includes('>='))
        expect(sql.includes('"publishedAt" <=')).toBe(ops.includes('<='))
        expect(params.slice(0, -1).map((p) => (p instanceof Date ? p.toISOString() : p))).toEqual(
          (bounds ?? []).map(([, iso]) => iso)
        )
      }
    )

    it.each([
      '?dateTo=1',
      '?dateFrom=garbage',
      '?dateTo=2026-02-30T00:00:00Z',
      '?dateFrom=2026-07-16&dateTo=2026-07-15',
      '?status=DRAFT&dateFrom=2026-07-15T12:00:00Z&dateTo=2026-07-15T11:59:59Z',
    ])('logs nothing on the date 400 for "%s"', async (query) => {
      const res = await GET(reqGet(query))
      expect(res.status).toBe(400)
      for (const level of ['debug', 'info', 'warn', 'error'] as const) {
        expect(vi.mocked(logger[level]), level).not.toHaveBeenCalled()
      }
    })

    it('the logger spy sees a real failure (one error)', async () => {
      dbMocks.findMany.mockRejectedValueOnce(new Error('boom'))
      const res = await GET(reqGet('?dateFrom=2026-01-15'))
      expect(res.status).toBe(500)
      expect(vi.mocked(logger.error)).toHaveBeenCalledTimes(1)
    })

    it('admin date filter has the clause and no status clause', async () => {
      vi.mocked(isAdminRequest).mockReturnValueOnce(true)
      const res = await GET(reqGet('?dateFrom=2026-01-15'))
      expect(res.status).toBe(200)
      const { sql } = whereSql()
      expect(sql).toContain('"publishedAt" >=')
      expect(sql).not.toContain('"status"')
    })
  })

  // BLOG-02: anonymous list pages carry no post bodies and at most 50 posts.
  describe('anonymous list payload', () => {
    it('serializes 50 posts of 10 KB bodies under the byte limit with no content', async () => {
      dbMocks.findMany.mockResolvedValue(Array.from({ length: 50 }, (_, n) => listRow(n)))
      const res = await GET(reqGet('?limit=50'))
      expect(res.status).toBe(200)
      const text = await res.text()
      expect(text).not.toContain('"content"')
      expect(text).not.toContain('searchVector')
      expect(text).not.toContain(samplePost.author.email)
      expect(Buffer.byteLength(text, 'utf8')).toBeLessThan(BLOG_LIST_BYTE_LIMIT)
      const { data } = JSON.parse(text)
      expect(data).toHaveLength(50)
      for (const item of data) expect(item.excerpt).toBeTruthy()
      expect(data[0].author).toEqual({ id: sampleAuthorId, name: 'R', slug: 'r' })
    })

    it('selects the bodyless columns and the bounded head', async () => {
      await GET(reqGet())
      expectAnonymousListQuery(dbMocks.findMany.mock.calls[0]?.[0])
    })

    it('clamps limit=100 to 50 and passes smaller limits through', async () => {
      const res = await GET(reqGet('?limit=100'))
      expect(dbMocks.findMany.mock.calls[0]?.[0]?.limit).toBe(50)
      expect((await res.json()).pagination.limit).toBe(50)
      await GET(reqGet('?limit=7'))
      expect(dbMocks.findMany.mock.calls[1]?.[0]?.limit).toBe(7)
    })
  })

  it('admin keeps limit 100, full content and the private header', async () => {
    vi.mocked(isAdminRequest).mockReturnValueOnce(true)
    const res = await GET(reqGet('?limit=100'))
    const arg = dbMocks.findMany.mock.calls[0]?.[0]
    expect(arg.limit).toBe(100)
    expect(arg.columns).toEqual({ searchVector: false })
    expect('extras' in arg).toBe(false)
    const [post] = (await res.json()).data
    expect(post.content).toBe(samplePost.content)
    expect(post.author.email).toBe(samplePost.author.email)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store, max-age=0, must-revalidate')
  })
})

describe('POST /api/blog', () => {
  beforeEach(() => {
    resetSharedMocks()
    primeCreateMocks()
    dbMocks.update.mockResolvedValue(undefined)
  })

  const validBody = {
    title: 'Hello World',
    content: 'This is content with at least one word.',
    authorId: sampleAuthorId,
    status: 'DRAFT' as const,
  }

  it('stores an SEO title within the budget, derived when missing or too long', async () => {
    await POST(
      reqPost({
        ...validBody,
        metaTitle: 'Salesloft vs Outreach: How to Choose the Right Platform for Your Team',
      })
    )
    expect(insertedValues(dbMocks.insertValues)).toMatchObject({
      metaTitle: 'Hello World',
    })

    resetSharedMocks()
    primeCreateMocks()
    await POST(reqPost(validBody))
    expect(insertedValues(dbMocks.insertValues)).toMatchObject({ metaTitle: 'Hello World' })
  })

  it('stores a title that fits only without the brand whole, not word-cut', async () => {
    const title = 'Running an MDF Program Finance Can Actually Trust'
    const res = await POST(reqPost({ ...validBody, title }))
    expect(res.status).toBe(201)
    expect(insertedValues(dbMocks.insertValues)).toMatchObject({ metaTitle: title })
  })

  it('accepts a metaTitle over 100 characters and stores it within 43', async () => {
    const long = `${'Revenue Operations Benchmarks Every Founder Should Track '.repeat(3)}Today`
    const res = await POST(reqPost({ ...validBody, title: 'x'.repeat(120), metaTitle: long }))
    expect(res.status).toBe(201)
    const stored = String(
      (insertedValues(dbMocks.insertValues) as { metaTitle?: string } | undefined)?.metaTitle
    )
    expect(stored.length).toBeLessThanOrEqual(43)
    expect(long.startsWith(stored)).toBe(true)
  })

  it('accepts over-long SEO text and stores each field within its bound', async () => {
    const long = 'Revenue operations keeps the pipeline honest. '.repeat(30)
    const res = await POST(
      reqPost({
        ...validBody,
        excerpt: long,
        ogTitle: long,
        ogDescription: long,
        twitterTitle: long,
        twitterDescription: long,
        featuredImageAlt: long,
        keywords: [...Array.from({ length: 14 }, (_, i) => `kw${i}`), 'k'.repeat(70)],
      })
    )
    expect(res.status).toBe(201)
    const v = insertedValues(dbMocks.insertValues)
    const bounds = {
      excerpt: 500,
      ogTitle: 100,
      ogDescription: 300,
      twitterTitle: 100,
      twitterDescription: 200,
      featuredImageAlt: 200,
    } as const
    for (const [field, max] of Object.entries(bounds)) {
      const stored = v[field] as string
      expect(stored.length).toBeLessThanOrEqual(max)
      expect(stored.endsWith('.') || stored.endsWith('…')).toBe(true)
    }
    expect(v.keywords).toHaveLength(10)
  })

  it('still returns 400 for a title over 200 characters', async () => {
    const res = await POST(reqPost({ ...validBody, title: 'a'.repeat(201) }))
    expect(res.status).toBe(400)
  })

  it('returns 401 when admin token missing', async () => {
    await expectStoppedByAdmin(() => POST(reqPost(validBody)), 401, [
      dbMocks.findFirst,
      vi.mocked(recomputeTaxonomyCounts),
    ])
  })

  it('returns 403 when CSRF guard responds', async () => {
    await expectStoppedByCsrf(() => POST(reqPost(validBody)), 403, [
      dbMocks.findFirst,
      vi.mocked(recomputeTaxonomyCounts),
    ])
  })

  it('accepts a bio-opener meta and excerpt and stores ones derived from the body', async () => {
    const bio =
      'I spent six years in the Texas Army National Guard as an Information Technology Specialist, including a deployment to Iraq. I learned quickly that when equ...'
    const lede =
      'Forecasts miss when stage definitions drift from how buyers actually decide. Here is how to fix it.'
    const res = await POST(
      reqPost({
        ...validBody,
        content: `${bio}\n\n${lede}`,
        excerpt: bio,
        metaDescription: bio,
      })
    )
    expect(res.status).toBe(201)
    expect(insertedValues(dbMocks.insertValues)).toMatchObject({
      excerpt: lede,
      metaDescription: lede,
    })
  })

  it('normalizes a bio excerpt sent without a meta and leaves the meta unset', async () => {
    const bio = 'I served in the National Guard for six years before moving into RevOps.'
    const lede =
      'Win rates fall when discovery skips the economic buyer. Fix the qualification step.'
    const res = await POST(reqPost({ ...validBody, content: `${bio}\n\n${lede}`, excerpt: bio }))
    expect(res.status).toBe(201)
    const values = insertedValues(dbMocks.insertValues)
    expect(values).toMatchObject({ excerpt: lede })
    expect(values.metaDescription ?? null).toBeNull()
  })

  it('stores a body-derived excerpt for a short excerpt (D-09, normalize never reject)', async () => {
    const content =
      'Win rates fall when discovery skips the economic buyer. Fix the qualification step first.'
    const res = await POST(reqPost({ ...validBody, content, excerpt: 'A clean short excerpt.' }))
    expect(res.status).toBe(201)
    expect(insertedValues(dbMocks.insertValues)?.excerpt).toBe(
      resolveExcerpt({ excerpt: null, content }, { maxLength: LEDE_MAX })
    )
  })

  it('stores a null excerpt when a short excerpt has no usable body paragraph, still 201', async () => {
    const res = await POST(
      reqPost({ ...validBody, content: 'Tiny.\n\nAlso tiny.', excerpt: 'A clean short excerpt.' })
    )
    expect(res.status).toBe(201)
    expect(insertedValues(dbMocks.insertValues)?.excerpt ?? null).toBeNull()
  })

  it('stores a usable (80+ character) meta and excerpt exactly as sent', async () => {
    const meta =
      'Seven ways CRM pipeline data drifts from reality, the reports that catch each one, and the systems that keep it accurate.'
    const res = await POST(
      reqPost({
        ...validBody,
        excerpt:
          'A real excerpt that describes the post and is long enough to be stored exactly as it was sent.',
        metaDescription: meta,
      })
    )
    expect(res.status).toBe(201)
    expect(insertedValues(dbMocks.insertValues)).toMatchObject({
      excerpt:
        'A real excerpt that describes the post and is long enough to be stored exactly as it was sent.',
      metaDescription: meta,
    })
  })

  const PROSE_META =
    'Pipeline data drifts from reality in seven predictable ways. Each one has a report that catches it and a weekly inspection that keeps it honest. Teams that skip the inspection end up forecasting from stale stages.'

  it('trims a 161+ character prose meta at a sentence end and returns 201', async () => {
    expect(PROSE_META.length).toBeGreaterThan(160)
    const res = await POST(reqPost({ ...validBody, metaDescription: PROSE_META }))
    expect(res.status).toBe(201)
    expectTrimmedMeta(
      dbMocks.insertValues,
      normalizeStoredSeoText({
        excerpt: undefined,
        metaDescription: PROSE_META,
        content: validBody.content,
      }).metaDescription
    )
  })

  it('cuts a 161-character unbroken meta to 159 characters plus one ellipsis', async () => {
    const res = await POST(reqPost({ ...validBody, metaDescription: 'x'.repeat(161) }))
    expect(res.status).toBe(201)
    expect(insertedValues(dbMocks.insertValues)?.metaDescription).toBe(`${'x'.repeat(159)}…`)
  })

  it('accepts a 5000-character meta and stores at most 160 characters', async () => {
    const res = await POST(reqPost({ ...validBody, metaDescription: `${'word '.repeat(1000)}end` }))
    expect(res.status).toBe(201)
    expectMetaCutToLimit(dbMocks.insertValues)
  })

  it('stores the real text when a long run of entities precedes it', async () => {
    const meta = `${'&nbsp;'.repeat(170)} Real meta description for the post, long enough to be stored once the entities are decoded away.`
    const res = await POST(reqPost({ ...validBody, metaDescription: meta }))
    expect(res.status).toBe(201)
    expect(insertedValues(dbMocks.insertValues)?.metaDescription).toBe(
      'Real meta description for the post, long enough to be stored once the entities are decoded away.'
    )
  })

  it('never stores a lone surrogate when an emoji sits on the 160 cut', async () => {
    // No whitespace near 160, so the hard cut lands inside the emoji's surrogate pair.
    const meta = `${'x'.repeat(158)}\u{1F600}${'y'.repeat(40)}`
    const res = await POST(reqPost({ ...validBody, metaDescription: meta }))
    expect(res.status).toBe(201)
    const stored = insertedValues(dbMocks.insertValues)?.metaDescription as string
    expect(stored.length).toBeLessThanOrEqual(160)
    expect(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(stored)
    ).toBe(false)
  })

  it('names the field when a meta is genuinely invalid (wrong type)', async () => {
    const res = await POST(reqPost({ ...validBody, metaDescription: 123 }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body).toMatchObject({ success: false })
    expect(body.error).toMatch(/^Invalid request body: .*metaDescription/)
    expect(dbMocks.insertValues).not.toHaveBeenCalled()
  })

  it('returns 400 when body fails strict createBlogPostSchema validation', async () => {
    // Missing required fields (title, content, authorId) → schema reject.
    const res = await POST(reqPost({ excerpt: 'too short' }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.success).toBe(false)
    expect(body.error).toMatch(/^Invalid request body: /)
    for (const field of ['title', 'content', 'authorId']) {
      expect(body.error).toContain(`${field}: `)
    }
  })

  it('rejects unknown fields (.strict() mass-assignment guard)', async () => {
    const res = await POST(reqPost({ ...validBody, isAdmin: true, internalFlag: 'pwn' }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/^Invalid request body: Unrecognized keys?: /)
    expect(body.error).toContain('isAdmin')
    expect(body.error).toContain('internalFlag')
  })

  it('returns 409 when slug already exists', async () => {
    dbMocks.findFirst.mockReset()
    dbMocks.findFirst.mockResolvedValueOnce({ id: 'existing-id' })
    const res = await POST(reqPost(validBody))
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.success).toBe(false)
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it.each([
    ['DRAFT, no taxonomy', {}],
    ['with a category and tags', { categoryId: sampleCategoryId, tagIds: ['t1', 't2'] }],
  ])(
    'recomputes counts once, after the inserts and before the read-back (%s)',
    async (_label, extra) => {
      const res = await POST(reqPost({ ...validBody, ...extra }))
      expect(res.status).toBe(201)
      // insertValues' last call is the post_tags insert when tags are sent, else the post insert.
      expectRecomputedBetween(
        vi.mocked(recomputeTaxonomyCounts),
        dbMocks.insertValues,
        dbMocks.findFirst
      )
      // authors.totalPosts only: no categories/tags counter update.
      expect(dbMocks.update).toHaveBeenCalledTimes(1)
    }
  )

  it('still answers 201 when the recompute reports failure', async () => {
    vi.mocked(recomputeTaxonomyCounts).mockResolvedValueOnce(false)
    const res = await POST(reqPost(validBody))
    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({
      success: true,
      message: 'Blog post created successfully',
    })
  })

  it('returns 201 on happy path with computed reading-time', async () => {
    const res = await POST(reqPost(validBody))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body).toMatchObject({
      success: true,
      message: 'Blog post created successfully',
    })
    expect(body.data).toMatchObject({ slug: 'hello' })
  })

  it('returns 500 with sanitized error when insert throws, and recomputes nothing', async () => {
    dbMocks.findFirst.mockReset()
    dbMocks.findFirst.mockResolvedValueOnce(undefined)
    dbMocks.insertReturning.mockRejectedValueOnce(new Error('INSERT failed at /var/lib/postgres'))
    const res = await POST(reqPost(validBody))
    await expectSanitized500(res, ['/var/lib/postgres'], true)
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  // The post row is committed before the tag insert, so its counts must follow even when the tag
  // insert fails (an unknown tag id breaks the post_tags FK); the request still answers 500.
  it('recomputes once and answers 500 when the tag insert fails after the post insert', async () => {
    dbMocks.insertVoid
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('FK violation at /var/lib/postgres'))
    const res = await POST(reqPost({ ...validBody, status: 'PUBLISHED', tagIds: ['t1'] }))
    await expectSanitized500(res, ['/var/lib/postgres'], true)
    expect(dbMocks.insertValues).toHaveBeenCalledTimes(2)
    expectRecomputedBetween(vi.mocked(recomputeTaxonomyCounts), dbMocks.insertValues)
    // No read-back after the failure.
    expect(dbMocks.findFirst).toHaveBeenCalledTimes(1)
  })
})
