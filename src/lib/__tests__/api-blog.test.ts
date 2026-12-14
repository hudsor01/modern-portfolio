// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { BLOG_POST_COLUMNS, BLOG_LIST_COLUMNS } from '@/lib/blog-columns'

// db is referenced inside buildBlogWhereClause when filters.tagIds is provided
// (a non-correlated subquery against postTags). Stub out the chain to a sentinel
// since we only assert that the WHERE clause is built (a SQL object), not its
// execution. Other code paths don't touch db.
const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({}) }) }),
    query: { blogPosts: { findMany } },
  },
}))

import {
  generateSlug,
  createErrorResponse,
  transformToCategoryData,
  transformToTagData,
  transformToBlogPostData,
  listBlogPosts,
  buildBlogWhereClause,
  buildBlogOrderBy,
  type BlogPostWithRelations,
} from '@/lib/api-blog'

describe('generateSlug', () => {
  it('lowercases and replaces spaces with hyphens', () => {
    expect(generateSlug('Hello World')).toBe('hello-world')
  })

  it('strips punctuation and special chars', () => {
    expect(generateSlug('Hello, World! @2026')).toBe('hello-world-2026')
  })

  it('collapses repeated hyphens', () => {
    expect(generateSlug('a   b---c')).toBe('a-b-c')
  })

  it('strips leading/trailing hyphens', () => {
    expect(generateSlug('---title---')).toBe('title')
  })

  it('handles empty string', () => {
    expect(generateSlug('')).toBe('')
  })

  it('keeps a complete word boundary when the cut lands on a separator', () => {
    expect(generateSlug('alpha bravo charlie', 11)).toBe('alpha-bravo')
  })

  it('backs up to the last word boundary instead of splitting a word', () => {
    expect(generateSlug('one two three four five', 12)).toBe('one-two')
  })

  it('never returns a trailing hyphen after truncation', () => {
    expect(generateSlug('vanity metrics report', 14).endsWith('-')).toBe(false)
  })

  it('hard-caps a single token longer than maxLength', () => {
    expect(generateSlug('supercalifragilistic', 8)).toBe('supercal')
  })

  it('defaults to a 100-char ceiling that satisfies slugSchema', () => {
    const title = Array.from({ length: 40 }, (_, i) => `keyword${i}`).join(' ')
    const slug = generateSlug(title)
    expect(slug.length).toBeLessThanOrEqual(100)
    expect(slug.endsWith('-')).toBe(false)
    expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  })
})

describe('createErrorResponse', () => {
  it('returns success=false with the given message', () => {
    const r = createErrorResponse('boom')
    expect(r.success).toBe(false)
    expect(r.error).toBe('boom')
  })
})

describe('transformToCategoryData', () => {
  it('serializes Date to ISO string and converts nullables to undefined', () => {
    const r = transformToCategoryData({
      id: 'cat-1',
      name: 'Tech',
      slug: 'tech',
      description: null,
      color: null,
      icon: null,
      postCount: 5,
      totalViews: 100,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    })
    expect(r.description).toBeUndefined()
    expect(r.color).toBeUndefined()
    expect(r.icon).toBeUndefined()
    expect(r.createdAt).toBe('2026-01-01T00:00:00.000Z')
  })

  it('preserves non-null optional fields', () => {
    const r = transformToCategoryData({
      id: 'cat-1',
      name: 'Tech',
      slug: 'tech',
      description: 'd',
      color: '#fff',
      icon: 'circle',
      postCount: 1,
      totalViews: 1,
      createdAt: new Date(),
    })
    expect(r.description).toBe('d')
    expect(r.color).toBe('#fff')
    expect(r.icon).toBe('circle')
  })
})

describe('transformToTagData', () => {
  it('mirrors category transform shape', () => {
    const r = transformToTagData({
      id: 'tag-1',
      name: 'react',
      slug: 'react',
      description: null,
      color: null,
      postCount: 3,
      totalViews: 50,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    })
    expect(r.id).toBe('tag-1')
    expect(r.name).toBe('react')
    expect(r.color).toBeUndefined()
  })
})

describe('transformToBlogPostData', () => {
  const post: BlogPostWithRelations = {
    id: 'p1',
    title: 'Hello',
    slug: 'hello',
    excerpt: null,
    content: 'body',
    contentType: 'MARKDOWN' as const,
    status: 'PUBLISHED' as const,
    metaTitle: null,
    metaDescription: null,
    keywords: [],
    canonicalUrl: null,
    featuredImage: null,
    featuredImageAlt: null,
    readingTime: null,
    wordCount: null,
    publishedAt: new Date('2026-01-01T00:00:00Z'),
    scheduledAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
    authorId: 'a1',
    categoryId: null,
    viewCount: 0,
    likeCount: 0,
    shareCount: 0,
    commentCount: 0,
    deletedAt: null,
    ogTitle: null,
    ogDescription: null,
    ogImage: null,
    twitterTitle: null,
    twitterDescription: null,
    twitterImage: null,
    author: null,
    category: null,
    tags: [],
  } as unknown as BlogPostWithRelations

  it('serializes timestamps to ISO strings', () => {
    const r = transformToBlogPostData(post)
    expect(r.createdAt).toBe('2026-01-01T00:00:00.000Z')
    expect(r.updatedAt).toBe('2026-01-02T00:00:00.000Z')
    expect(r.publishedAt).toBe('2026-01-01T00:00:00.000Z')
  })

  it('omits author/category/tags when relations are null', () => {
    const r = transformToBlogPostData(post)
    expect(r.author).toBeUndefined()
    expect(r.category).toBeUndefined()
    expect(r.tags).toEqual([])
  })

  it('maps nested author when present', () => {
    const withAuthor: BlogPostWithRelations = {
      ...post,
      author: {
        id: 'a1',
        name: 'Jane',
        email: 'j@x.com',
        slug: 'jane',
        bio: null,
        avatar: null,
        website: null,
        totalPosts: 1,
        totalViews: 5,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    } as unknown as BlogPostWithRelations
    const r = transformToBlogPostData(withAuthor)
    expect(r.author?.name).toBe('Jane')
    expect(r.author?.email).toBe('j@x.com')
  })

  it('maps nested tags via post.tags[].tag', () => {
    const withTag: BlogPostWithRelations = {
      ...post,
      tags: [
        {
          tag: {
            id: 't1',
            name: 'react',
            slug: 'react',
            description: null,
            color: null,
            postCount: 1,
            totalViews: 1,
            createdAt: new Date(),
          },
        },
      ],
    } as unknown as BlogPostWithRelations
    const r = transformToBlogPostData(withTag)
    expect(r.tags).toHaveLength(1)
    expect(r.tags?.[0]?.slug).toBe('react')
  })
})

describe('listBlogPosts', () => {
  const BIO =
    'I spent six years in the Texas Army National Guard learning leadership and discipline.'
  const PARA = 'Forecast accuracy collapses when stages are seller-defined.'
  const base = {
    id: 'p1',
    title: 'Hello',
    slug: 'hello',
    excerpt: null,
    content: 'full body',
    contentHead: null,
    contentType: 'MARKDOWN',
    status: 'PUBLISHED',
    metaTitle: null,
    metaDescription: null,
    keywords: [],
    canonicalUrl: null,
    featuredImage: null,
    featuredImageAlt: null,
    readingTime: null,
    wordCount: null,
    publishedAt: new Date('2026-01-01T00:00:00Z'),
    scheduledAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
    authorId: 'a1',
    categoryId: 'c1',
    viewCount: 3,
    likeCount: 1,
    shareCount: 0,
    commentCount: 0,
    author: {
      id: 'a1',
      name: 'Jane',
      email: 'j@x.com',
      slug: 'jane',
      bio: null,
      avatar: null,
      website: null,
      totalPosts: 1,
      totalViews: 5,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    },
    category: {
      id: 'c1',
      name: 'Ops',
      slug: 'ops',
      description: null,
      color: null,
      icon: null,
      postCount: 4,
      totalViews: 9,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    },
    tags: [
      {
        tag: {
          id: 't1',
          name: 'react',
          slug: 'react',
          description: null,
          color: null,
          postCount: 1,
          totalViews: 1,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      },
    ],
  }
  const where = {} as never
  const orderBy = {} as never

  beforeEach(() => {
    findMany.mockReset()
  })

  it('anonymous: bodyless columns, bounded head extras, query passed through', async () => {
    findMany.mockResolvedValue([])
    await listBlogPosts({ where, orderBy, offset: 20, limit: 50 }, false)
    expect(findMany).toHaveBeenCalledTimes(1)
    const arg = findMany.mock.calls[0]?.[0]
    expect(arg.columns).toEqual(BLOG_LIST_COLUMNS)
    expect(arg.columns).toEqual({ searchVector: false, content: false })
    expect(Object.keys(arg.extras)).toEqual(['contentHead'])
    expect(arg.with).toEqual({
      author: { columns: { id: true, name: true, slug: true, avatar: true } },
      category: true,
      tags: { with: { tag: true } },
    })
    expect(arg.where).toBe(where)
    expect(arg.orderBy).toBe(orderBy)
    expect(arg.offset).toBe(20)
    expect(arg.limit).toBe(50)
  })

  it('anonymous items carry no content or searchVector and match the full mapper otherwise', async () => {
    findMany.mockResolvedValue([
      {
        ...base,
        excerpt:
          'Stored excerpt and long enough to be kept as a real summary of the post in every list.',
      },
    ])
    const [item] = await listBlogPosts({ limit: 5 }, false)
    expect(item).toBeDefined()
    expect('content' in (item as object)).toBe(false)
    expect('searchVector' in (item as object)).toBe(false)
    const { content: _content, ...full } = transformToBlogPostData(
      base as unknown as BlogPostWithRelations
    )
    expect(item).toEqual({
      ...full,
      excerpt:
        'Stored excerpt and long enough to be kept as a real summary of the post in every list.',
      author: { id: 'a1', name: 'Jane', slug: 'jane', avatar: undefined },
    })
    // Even when the row carries the whole author, the item keeps only its public profile.
    expect(JSON.stringify(item)).not.toContain('j@x.com')
  })

  it('derives the excerpt from the body head when none is stored', async () => {
    findMany.mockResolvedValue([{ ...base, contentHead: `# H\n\n${PARA}` }])
    const [item] = await listBlogPosts({ limit: 5 }, false)
    expect(item?.excerpt?.startsWith('Forecast accuracy collapses')).toBe(true)
  })

  it('replaces a bio-opener stored excerpt with a body-derived one', async () => {
    findMany.mockResolvedValue([{ ...base, excerpt: BIO, contentHead: PARA }])
    const [item] = await listBlogPosts({ limit: 5 }, false)
    expect(item?.excerpt).not.toContain('National Guard')
    expect(item?.excerpt).toContain('Forecast accuracy')
  })

  it('derives from the body head when the stored excerpt is a 22-character fragment (D-08)', async () => {
    findMany.mockResolvedValue([
      { ...base, excerpt: 'A clean short excerpt.', contentHead: `# H\n\n${PARA}` },
    ])
    const [item] = await listBlogPosts({ limit: 5 }, false)
    expect(item?.excerpt).toBe(PARA)
  })

  it('leaves excerpt undefined when nothing resolves', async () => {
    findMany.mockResolvedValue([{ ...base, contentHead: '' }])
    const [item] = await listBlogPosts({ limit: 5 }, false)
    expect(item?.excerpt).toBeUndefined()
  })

  it('admin: a short stored excerpt is returned as written (no derivation)', async () => {
    findMany.mockResolvedValue([{ ...base, excerpt: 'A clean short excerpt.' }])
    const [item] = await listBlogPosts({ limit: 100 }, true)
    expect(item?.excerpt).toBe('A clean short excerpt.')
  })

  it('admin: full columns, no extras, content kept', async () => {
    findMany.mockResolvedValue([base])
    const [item] = await listBlogPosts({ limit: 100 }, true)
    const arg = findMany.mock.calls[0]?.[0]
    expect(arg.columns).toEqual(BLOG_POST_COLUMNS)
    expect('extras' in arg).toBe(false)
    expect(item).toEqual(transformToBlogPostData(base as unknown as BlogPostWithRelations))
    expect((item as { content: string }).content).toBe('full body')
  })
})

describe('buildBlogWhereClause', () => {
  it('returns undefined when filters object is missing', () => {
    expect(buildBlogWhereClause()).toBeUndefined()
  })

  it('returns undefined when no filter conditions match', () => {
    expect(buildBlogWhereClause({})).toBeUndefined()
  })

  it('returns a SQL clause for status filter (string)', () => {
    expect(buildBlogWhereClause({ status: 'PUBLISHED' })).toBeDefined()
  })

  it('returns a SQL clause for status filter (array)', () => {
    expect(buildBlogWhereClause({ status: ['DRAFT', 'PUBLISHED'] })).toBeDefined()
  })

  it('returns a SQL clause for authorId / categoryId', () => {
    expect(buildBlogWhereClause({ authorId: 'cuid' })).toBeDefined()
    expect(buildBlogWhereClause({ categoryId: 'cuid' })).toBeDefined()
  })

  it('returns a SQL clause for search term', () => {
    expect(buildBlogWhereClause({ search: 'react' })).toBeDefined()
  })

  it.each([
    [{ from: '2026-01-15T06:00:00.000Z' }, '"blog_posts"."publishedAt" >= $1'],
    [{ to: '2026-07-16T04:59:59.999Z' }, '"blog_posts"."publishedAt" <= $1'],
    [
      { from: '2026-01-15T06:00:00.000Z', to: '2026-07-16T04:59:59.999Z' },
      '("blog_posts"."publishedAt" >= $1 and "blog_posts"."publishedAt" <= $2)',
    ],
  ])('compiles dateRange %j to open or closed bounds', (dateRange, expected) => {
    const where = buildBlogWhereClause({ dateRange })
    expect(new PgDialect().sqlToQuery(where as SQL).sql).toBe(expected)
  })

  it('returns a SQL clause for published=true (PUBLISHED + not deleted)', () => {
    expect(buildBlogWhereClause({ published: true })).toBeDefined()
  })

  it('returns a SQL clause for published=false (not PUBLISHED)', () => {
    expect(buildBlogWhereClause({ published: false })).toBeDefined()
  })
})

describe('buildBlogOrderBy', () => {
  const compiled = (sort?: Parameters<typeof buildBlogOrderBy>[0]) =>
    buildBlogOrderBy(sort).map((clause) => new PgDialect().sqlToQuery(clause).sql)

  it('defaults to publishedAt desc, then id desc', () => {
    expect(compiled()).toEqual(['"blog_posts"."publishedAt" desc', '"blog_posts"."id" desc'])
  })

  it('orders by every supported field, with the id tie-break in the same direction', () => {
    for (const field of [
      'title',
      'createdAt',
      'updatedAt',
      'publishedAt',
      'viewCount',
      'likeCount',
    ] as const) {
      for (const order of ['asc', 'desc'] as const) {
        expect(compiled({ field, order })).toEqual([
          `"blog_posts"."${field}" ${order}`,
          `"blog_posts"."id" ${order}`,
        ])
      }
    }
  })

  it('falls through to the default for an unknown sort field', () => {
    expect(compiled({ field: 'wat' as 'title', order: 'asc' })).toEqual(compiled())
  })
})
