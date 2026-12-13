// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Mock } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/api-csrf', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).csrfModule()
)
vi.mock('@/lib/api-admin-auth', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).adminAuthModule(false)
)
vi.mock('@/lib/api-rate-limit', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).rateLimitModule()
)
vi.mock('@/lib/blog-counts', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).blogCountsModule()
)

const dbMocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  insertVoid: vi.fn(),
  update: vi.fn(),
  updateSet: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/lib/db', async () => {
  const { thenableFrom } = await import('@/lib/__tests__/_shared/api-mocks')
  return {
    db: {
      query: {
        blogPosts: { findFirst: dbMocks.findFirst },
      },
      insert: () => ({
        values: () => ({ then: thenableFrom(() => dbMocks.insertVoid()).then }),
      }),
      update: () => ({
        set: (v: unknown) => {
          dbMocks.updateSet(v)
          const p = dbMocks.update()
          return {
            where: () => p,
            // For the fire-and-forget viewCount increment that calls .catch directly.
            catch: thenableFrom(() => p).catch,
          }
        },
      }),
      delete: () => ({ where: () => dbMocks.delete() }),
    },
  }
})

vi.mock('@/lib/logger', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).contextLoggerModule()
)

import { GET, PUT, DELETE } from '@/app/api/blog/[slug]/route'
import { validateCSRFOrRespond } from '@/lib/api-csrf'
import { isAdminRequest } from '@/lib/api-admin-auth'
import { recomputeTaxonomyCounts } from '@/lib/blog-counts'
import { LEDE_MAX, resolveExcerpt, resolveMetaDescription } from '@/lib/blog-excerpt'
import { expectStoppedByAdmin, expectStoppedByCsrf } from '@/lib/__tests__/_shared/admin-route'
import {
  expectRecomputedBetween,
  expectSanitized500,
  expectStatusBody,
} from '@/lib/__tests__/_shared/api-route'

const sampleAuthorId = 'test-author-id-0000000000000000000001'
const samplePost = {
  id: 'post-1',
  title: 'Hello',
  slug: 'hello',
  excerpt: 'short',
  content: 'body',
  contentType: 'MARKDOWN' as const,
  status: 'PUBLISHED' as const,
  metaTitle: null,
  metaDescription: null,
  keywords: [] as string[],
  canonicalUrl: null,
  featuredImage: null,
  featuredImageAlt: null,
  readingTime: 1,
  wordCount: 1,
  publishedAt: new Date('2026-01-01T00:00:00Z'),
  scheduledAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  authorId: sampleAuthorId,
  categoryId: null,
  viewCount: 0,
  likeCount: 0,
  shareCount: 0,
  commentCount: 0,
  deletedAt: null,
  author: null,
  category: null,
  tags: [] as Array<{ tag: unknown; tagId?: string }>,
}

function ctx(slug: string) {
  return { params: Promise.resolve({ slug }) }
}
function reqGet(slug: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost:3000/api/blog/${slug}`, {
    headers: { 'x-forwarded-for': '1.2.3.4', ...headers },
  })
}
function reqPut(slug: string, body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost:3000/api/blog/${slug}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4', ...headers },
    body: JSON.stringify(body),
  })
}
function reqDelete(slug: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost:3000/api/blog/${slug}`, {
    method: 'DELETE',
    headers: { 'x-forwarded-for': '1.2.3.4', ...headers },
  })
}

// Queue the findFirst results in call order and let the update resolve.
function primeFindFirst(...rows: unknown[]) {
  for (const row of rows) dbMocks.findFirst.mockResolvedValueOnce(row)
  dbMocks.update.mockResolvedValue(undefined)
}
const updatedSet = () => dbMocks.updateSet.mock.calls[0]?.[0]
// The second findFirst read only the stored content and excerpt.
function expectStoredBodyRead() {
  expect(dbMocks.findFirst.mock.calls[1]?.[0]).toMatchObject({
    columns: { content: true, excerpt: true },
  })
}
const putHello = (body: unknown) => PUT(reqPut('hello', body), ctx('hello'))

// Admin and CSRF pass, the recompute and every write succeed, call history and queued `…Once`
// results cleared.
function resetAdminMocks() {
  vi.clearAllMocks()
  for (const mock of Object.values(dbMocks)) mock.mockReset()
  dbMocks.update.mockResolvedValue(undefined)
  dbMocks.delete.mockResolvedValue(undefined)
  dbMocks.insertVoid.mockResolvedValue(undefined)
  vi.mocked(isAdminRequest).mockReturnValue(true)
  vi.mocked(validateCSRFOrRespond).mockResolvedValue(null)
  vi.mocked(recomputeTaxonomyCounts).mockReset().mockResolvedValue(true)
}

// DELETE of an existing post by the admin, every write resolving.
function deleteHello() {
  dbMocks.findFirst.mockResolvedValueOnce({ id: samplePost.id, authorId: samplePost.authorId })
  return DELETE(reqDelete('hello'), ctx('hello'))
}

// An empty slug is answered 400 with this body.
const SLUG_REQUIRED = { success: false, error: 'Slug parameter is required' }

// An empty slug past the admin and CSRF checks: 400, the CSRF guard ran once, `untouched` was not called.
async function expectSlugRequiredAfterGates(call: () => Promise<Response>, untouched: Mock[]) {
  await expectStatusBody(await call(), 400, SLUG_REQUIRED)
  expect(vi.mocked(validateCSRFOrRespond)).toHaveBeenCalledTimes(1)
  for (const spy of untouched) expect(spy).not.toHaveBeenCalled()
}

describe('GET /api/blog/[slug]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(isAdminRequest).mockReturnValue(false)
    // Default: viewCount fire-and-forget update resolves successfully.
    dbMocks.update.mockResolvedValue(undefined)
    dbMocks.delete.mockResolvedValue(undefined)
    dbMocks.insertVoid.mockResolvedValue(undefined)
  })

  it('returns 400 for an empty slug without querying the db', async () => {
    const res = await GET(reqGet(''), ctx(''))
    await expectStatusBody(res, 400, SLUG_REQUIRED)
    expect(dbMocks.findFirst).not.toHaveBeenCalled()
    expect(dbMocks.update).not.toHaveBeenCalled()
  })

  it('returns 404 when slug not found', async () => {
    dbMocks.findFirst.mockResolvedValueOnce(undefined)
    const res = await GET(reqGet('missing'), ctx('missing'))
    expect(res.status).toBe(404)
  })

  it('returns 200 with post data on a published post', async () => {
    dbMocks.findFirst.mockResolvedValueOnce(samplePost)
    const res = await GET(reqGet('hello'), ctx('hello'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ success: true, data: { slug: 'hello' } })
    // Public-cacheable.
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300, s-maxage=600')
  })

  it('returns 404 to anonymous callers on a DRAFT post (cannot differentiate from missing)', async () => {
    dbMocks.findFirst.mockResolvedValueOnce({ ...samplePost, status: 'DRAFT' })
    const res = await GET(reqGet('hello'), ctx('hello'))
    expect(res.status).toBe(404)
  })

  it('returns 200 with private cache headers for admin viewing a DRAFT post', async () => {
    vi.mocked(isAdminRequest).mockReturnValueOnce(true)
    dbMocks.findFirst.mockResolvedValueOnce({ ...samplePost, status: 'DRAFT' })
    const res = await GET(reqGet('hello'), ctx('hello'))
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store, max-age=0, must-revalidate')
  })

  it('returns 404 on soft-deleted post (deletedAt set) for anonymous caller', async () => {
    dbMocks.findFirst.mockResolvedValueOnce({ ...samplePost, deletedAt: new Date() })
    const res = await GET(reqGet('hello'), ctx('hello'))
    expect(res.status).toBe(404)
  })

  it('returns 500 with sanitized error when db throws', async () => {
    dbMocks.findFirst.mockRejectedValueOnce(new Error('SELECT explosion at /var/lib/postgres'))
    const res = await GET(reqGet('hello'), ctx('hello'))
    await expectSanitized500(res, ['/var/lib/postgres'])
  })
})

describe('PUT /api/blog/[slug]', () => {
  beforeEach(() => {
    resetAdminMocks()
  })

  it('returns 400 for an empty slug after the admin and CSRF checks, without querying the db', async () => {
    await expectSlugRequiredAfterGates(
      () => PUT(reqPut('', { title: 'New title' }), ctx('')),
      [dbMocks.findFirst, dbMocks.updateSet, vi.mocked(recomputeTaxonomyCounts)]
    )
  })

  it('answers 401, not 400, for an empty slug without the admin token', async () => {
    await expectStoppedByAdmin(() => PUT(reqPut('', { title: 'New title' }), ctx('')), 401, [])
  })

  it('returns 401 when admin token missing', async () => {
    await expectStoppedByAdmin(() => putHello({ title: 'New' }), 401, [
      dbMocks.findFirst,
      vi.mocked(recomputeTaxonomyCounts),
    ])
  })

  it('returns 403 when CSRF guard responds (CSRF required for mutation)', async () => {
    await expectStoppedByCsrf(() => putHello({ title: 'New' }), 403, [
      dbMocks.findFirst,
      vi.mocked(recomputeTaxonomyCounts),
    ])
  })

  it('returns 404 when post does not exist', async () => {
    dbMocks.findFirst.mockResolvedValueOnce(undefined)
    const res = await PUT(reqPut('missing', { title: 'New' }), ctx('missing'))
    expect(res.status).toBe(404)
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it('returns 200 on happy path with updated post', async () => {
    // existing-by-slug, then the read-back
    primeFindFirst(samplePost, { ...samplePost, title: 'Updated' })

    const res = await PUT(reqPut('hello', { title: 'Updated' }), ctx('hello'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ success: true, message: 'Blog post updated successfully' })
  })

  // The last write is the post update, or the post_tags insert when tags are replaced.
  it.each([
    ['category', { categoryId: 'cl9876543210abcdefghijkl' }, dbMocks.updateSet],
    ['tags', { tagIds: ['t1'] }, dbMocks.insertVoid],
    ['status', { status: 'DRAFT' }, dbMocks.updateSet],
    ['title', { title: 'Updated' }, dbMocks.updateSet],
  ])(
    'recomputes counts once, after the writes and before the read-back, on a %s update',
    async (_label, body, lastWrite) => {
      primeFindFirst(samplePost, samplePost)
      const res = await putHello(body)
      expect(res.status).toBe(200)
      expectRecomputedBetween(vi.mocked(recomputeTaxonomyCounts), lastWrite, dbMocks.findFirst)
    }
  )

  // The update and the tag delete have committed, so the counts must follow them even when the
  // re-insert fails; the request still answers 500.
  it('recomputes once and answers 500 when the tag re-insert fails after the delete', async () => {
    primeFindFirst(samplePost)
    dbMocks.insertVoid.mockRejectedValueOnce(new Error('FK violation at /var/lib/postgres'))
    const res = await putHello({ tagIds: ['t1'] })
    await expectSanitized500(res, ['/var/lib/postgres'])
    expect(dbMocks.delete).toHaveBeenCalledTimes(1)
    expectRecomputedBetween(vi.mocked(recomputeTaxonomyCounts), dbMocks.insertVoid)
    // No read-back after the failure.
    expect(dbMocks.findFirst).toHaveBeenCalledTimes(1)
  })

  it('returns 500 and recomputes nothing when the post update itself throws', async () => {
    dbMocks.findFirst.mockResolvedValueOnce(samplePost)
    dbMocks.update.mockRejectedValueOnce(new Error('UPDATE failed at /var/lib/postgres'))
    const res = await putHello({ title: 'Updated' })
    await expectSanitized500(res, ['/var/lib/postgres'])
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it('accepts a bio-opener meta and stores one derived from the stored body', async () => {
    const bio =
      'I spent six years in the Texas Army National Guard as an Information Technology Specialist. That service included a deployment to Iraq. In the military, am...'
    const lede =
      'Salesloft is one of the most powerful sales engagement platforms available. Most teams configure it poorly.'
    primeFindFirst(samplePost, { content: `${bio}\n\n${lede}`, excerpt: null }, samplePost)
    const res = await putHello({ metaDescription: bio })
    expect(res.status).toBe(200)
    expectStoredBodyRead()
    expect(updatedSet()).toMatchObject({ metaDescription: lede })
  })

  it('derives a bio-opener meta from the stored excerpt and leaves the omitted excerpt alone', async () => {
    const bio = 'I served in the National Guard for six years before moving into RevOps.'
    const storedExcerpt =
      'Stage definitions drift from how buyers decide. Here is how to pin them down, stage by stage, in one quarter.'
    primeFindFirst(
      samplePost,
      {
        content: 'A body paragraph that is long enough to be a lede.',
        excerpt: storedExcerpt,
      },
      samplePost
    )
    const res = await putHello({ metaDescription: bio })
    expect(res.status).toBe(200)
    const set = updatedSet()
    expect(set).toMatchObject({ metaDescription: storedExcerpt })
    expect(set).not.toHaveProperty('excerpt')
  })

  it('reads the stored excerpt for a bio meta sent with new content but no excerpt', async () => {
    const bio = 'I served in the National Guard for six years before moving into RevOps.'
    const storedExcerpt =
      'Coverage is a ratio, not a promise. Track it weekly against weighted quota, by segment and by quarter.'
    primeFindFirst(samplePost, { content: 'old body', excerpt: storedExcerpt }, samplePost)
    const res = await PUT(
      reqPut('hello', {
        content: `${bio}\n\nA brand new opening paragraph that is long enough to count.`,
        metaDescription: bio,
      }),
      ctx('hello')
    )
    expect(res.status).toBe(200)
    expect(dbMocks.findFirst).toHaveBeenCalledTimes(3)
    const set = updatedSet()
    expect(set).toMatchObject({ metaDescription: storedExcerpt })
    expect(set).not.toHaveProperty('excerpt')
  })

  it('derives a bio-opener meta and excerpt from new content without reading the stored body', async () => {
    const bio = 'I served in the National Guard for six years before moving into RevOps.'
    const lede =
      'Pipeline coverage is a ratio, not a promise. Track it weekly against stage-weighted quota.'
    primeFindFirst(samplePost, samplePost)
    const res = await PUT(
      reqPut('hello', { content: `${bio}\n\n${lede}`, excerpt: bio, metaDescription: bio }),
      ctx('hello')
    )
    expect(res.status).toBe(200)
    expect(dbMocks.findFirst).toHaveBeenCalledTimes(2)
    expect(updatedSet()).toMatchObject({
      excerpt: lede,
      metaDescription: lede,
    })
  })

  describe('without new content', () => {
    const STORED_BODY =
      'Pipeline coverage is a ratio, not a promise. Track it weekly against weighted quota, by segment.\n\nA second paragraph with more detail about how to apply the ratio.'
    const STORED_EXCERPT =
      'Stage definitions drift from how buyers decide. Here is how to pin them down, stage by stage, in one quarter.'

    it('derives an unusable short excerpt from the stored body', async () => {
      primeFindFirst(samplePost, { content: STORED_BODY, excerpt: null }, samplePost)
      const res = await putHello({ excerpt: 'A clean short excerpt.' })
      expect(res.status).toBe(200)
      expectStoredBodyRead()
      expect(updatedSet()).toMatchObject({
        excerpt: resolveExcerpt({ excerpt: null, content: STORED_BODY }, { maxLength: LEDE_MAX }),
      })
    })

    it('keeps the stored excerpt when the stored body yields nothing, never 400', async () => {
      primeFindFirst(samplePost, { content: 'Short.', excerpt: STORED_EXCERPT }, samplePost)
      const res = await putHello({ excerpt: 'A clean short excerpt.' })
      expect(res.status).toBe(200)
      expect(updatedSet()).not.toHaveProperty('excerpt')
    })

    it('derives a too-short meta from the stored excerpt', async () => {
      primeFindFirst(samplePost, { content: STORED_BODY, excerpt: STORED_EXCERPT }, samplePost)
      const res = await putHello({ metaDescription: 'Short meta' })
      expect(res.status).toBe(200)
      expectStoredBodyRead()
      expect(updatedSet()).toMatchObject({
        metaDescription: resolveMetaDescription({
          metaDescription: null,
          excerpt: STORED_EXCERPT,
          content: STORED_BODY,
        }),
      })
    })

    it('does not read the stored post for a usable excerpt', async () => {
      const usable =
        'Pipeline coverage is a ratio, not a promise. Track it weekly against weighted quota, by segment and by quarter, and review it with finance.'
      primeFindFirst(samplePost, samplePost)
      const res = await putHello({ excerpt: usable })
      expect(res.status).toBe(200)
      expect(dbMocks.findFirst).toHaveBeenCalledTimes(2)
      expect(dbMocks.findFirst.mock.calls[1]?.[0]).not.toMatchObject({
        columns: { content: true, excerpt: true },
      })
      expect(updatedSet()).toMatchObject({ excerpt: usable })
    })

    it('derives a short excerpt from sent content without reading the stored post', async () => {
      primeFindFirst(samplePost, samplePost)
      const res = await putHello({ content: STORED_BODY, excerpt: 'A clean short excerpt.' })
      expect(res.status).toBe(200)
      expect(dbMocks.findFirst.mock.calls).toHaveLength(2)
      const derived = resolveExcerpt(
        { excerpt: null, content: STORED_BODY },
        { maxLength: LEDE_MAX }
      )
      expect(updatedSet().excerpt).toBe(derived)
    })
  })

  it('accepts a normal metaDescription on PUT', async () => {
    primeFindFirst(samplePost, samplePost)
    const res = await PUT(
      reqPut('hello', {
        metaDescription:
          'Seven ways CRM pipeline data drifts from reality, the reports that catch each one, and the systems, metrics and weekly inspection that keep pipeline accurate.',
      }),
      ctx('hello')
    )
    expect(res.status).toBe(200)
  })

  it('trims an over-long prose meta on PUT with no extra stored read', async () => {
    const prose =
      'Pipeline data drifts from reality in seven predictable ways. Each one has a report that catches it and a weekly inspection that keeps it honest. Teams that skip the inspection end up forecasting from stale stages.'
    primeFindFirst(samplePost, samplePost)
    const res = await PUT(reqPut('hello', { metaDescription: prose }), ctx('hello'))
    expect(res.status).toBe(200)
    // Cut at the last sentence end within 160 characters: no ellipsis.
    expect(updatedSet()?.metaDescription).toBe(
      'Pipeline data drifts from reality in seven predictable ways. Each one has a report that catches it and a weekly inspection that keeps it honest.'
    )
    expect(dbMocks.findFirst).toHaveBeenCalledTimes(2)
  })

  it('derives a markup-only over-long meta from the stored excerpt (one extra read)', async () => {
    primeFindFirst(
      samplePost,
      {
        content: 'Body text.',
        excerpt:
          'A real stored excerpt that describes the post, long enough to be kept as the derived meta description.',
      },
      samplePost
    )
    const res = await PUT(reqPut('hello', { metaDescription: '&nbsp;'.repeat(40) }), ctx('hello'))
    expect(res.status).toBe(200)
    expect(dbMocks.findFirst).toHaveBeenCalledTimes(3)
    expect(updatedSet()?.metaDescription).toBe(
      'A real stored excerpt that describes the post, long enough to be kept as the derived meta description.'
    )
  })

  it.each([
    ['dashes', '—'.repeat(200)],
    ['dots', '.'.repeat(170)],
    ['emoji', '🚀'.repeat(90)],
    ['ellipsis-padded fragment', `Short fragment${' …'.repeat(40)}`],
  ])('loads the stored post and derives a letterless or padded %s meta', async (_name, meta) => {
    const storedExcerpt =
      'A real stored excerpt that describes the post, long enough to be kept as the derived meta description.'
    primeFindFirst(samplePost, { content: 'Body text.', excerpt: storedExcerpt }, samplePost)
    const res = await PUT(reqPut('hello', { metaDescription: meta }), ctx('hello'))
    expect(res.status).toBe(200)
    expectStoredBodyRead()
    expect(dbMocks.findFirst).toHaveBeenCalledTimes(3)
    expect(updatedSet()?.metaDescription).toBe(storedExcerpt)
  })

  it('normalizes a too-long SEO title to 43 chars and derives a cleared one from the title', async () => {
    const longTitle = 'A Post Title Long Enough That It Never Fits the Search Result Budget'
    dbMocks.findFirst
      .mockResolvedValueOnce({ ...samplePost, title: longTitle })
      .mockResolvedValueOnce(samplePost)
    dbMocks.update.mockResolvedValue(undefined)
    await PUT(
      reqPut('hello', {
        metaTitle: 'Optimizing Customer Lifetime Value Calculations (Formulas + Python)',
      }),
      ctx('hello')
    )
    expect(updatedSet()).toMatchObject({
      metaTitle: 'Optimizing Customer Lifetime Value',
    })

    dbMocks.updateSet.mockClear()
    dbMocks.findFirst
      .mockResolvedValueOnce({ ...samplePost, title: 'Short Stored Title' })
      .mockResolvedValueOnce(samplePost)
    await PUT(reqPut('hello', { metaTitle: null }), ctx('hello'))
    expect(updatedSet()).toMatchObject({ metaTitle: 'Short Stored Title' })
  })

  it('fits over-long SEO text on PUT, leaves omitted fields out and clears on null', async () => {
    const long = 'Revenue operations keeps the pipeline honest. '.repeat(30)
    primeFindFirst(samplePost, samplePost)
    const res = await PUT(
      reqPut('hello', {
        ogTitle: long,
        ogDescription: long,
        twitterDescription: long,
        featuredImageAlt: null,
      }),
      ctx('hello')
    )
    expect(res.status).toBe(200)
    const set = updatedSet()
    expect((set.ogTitle as string).length).toBeLessThanOrEqual(100)
    expect((set.ogDescription as string).length).toBeLessThanOrEqual(300)
    expect((set.twitterDescription as string).length).toBeLessThanOrEqual(200)
    expect(set.featuredImageAlt).toBeNull()
    expect(set).not.toHaveProperty('twitterTitle')
  })

  it('treats an over-long value with no text as omitted, never as a clear', async () => {
    const dashes = '-'.repeat(101)
    primeFindFirst(samplePost, { content: '', excerpt: null }, samplePost)
    const res = await PUT(
      reqPut('hello', {
        ogTitle: dashes,
        ogDescription: '-'.repeat(301),
        twitterTitle: dashes,
        twitterDescription: '-'.repeat(201),
        featuredImageAlt: '-'.repeat(201),
        excerpt: '-'.repeat(501),
        metaDescription: '&nbsp;'.repeat(40),
      }),
      ctx('hello')
    )
    expect(res.status).toBe(200)
    const set = updatedSet()
    for (const field of [
      'ogTitle',
      'ogDescription',
      'twitterTitle',
      'twitterDescription',
      'featuredImageAlt',
      'excerpt',
      'metaDescription',
    ]) {
      expect(set, field).not.toHaveProperty(field)
    }
  })

  it('derives a bio meta from the kept stored excerpt when the sent excerpt normalizes away', async () => {
    const bio = 'I served in the National Guard for six years before moving into RevOps.'
    const storedExcerpt =
      'Pipeline coverage is a ratio, not a promise. Track it weekly against weighted quota.'
    primeFindFirst(
      samplePost,
      {
        content: 'A different opening paragraph from the body.',
        excerpt: storedExcerpt,
      },
      samplePost
    )
    // A letterless excerpt is derived from the sent body, which has no usable
    // paragraph, so it normalizes away and the stored excerpt is kept.
    const res = await PUT(
      reqPut('hello', {
        excerpt: '-'.repeat(501),
        metaDescription: bio,
        content: 'Short.',
      }),
      ctx('hello')
    )
    expect(res.status).toBe(200)
    expectStoredBodyRead()
    const set = updatedSet()
    expect(set).not.toHaveProperty('excerpt')
    expect(set).toMatchObject({ metaDescription: storedExcerpt })
  })

  it('derives a letterless sent excerpt and the bio meta from the sent body, no stored read', async () => {
    const bio = 'I served in the National Guard for six years before moving into RevOps.'
    const paragraph = 'A different opening paragraph from the body.'
    primeFindFirst(samplePost, samplePost)
    const res = await PUT(
      reqPut('hello', { excerpt: '-'.repeat(501), metaDescription: bio, content: paragraph }),
      ctx('hello')
    )
    expect(res.status).toBe(200)
    expect(dbMocks.findFirst).toHaveBeenCalledTimes(2)
    expect(updatedSet()).toMatchObject({ excerpt: paragraph, metaDescription: paragraph })
  })

  it('still clears a field sent as explicit null', async () => {
    primeFindFirst(samplePost, samplePost)
    await PUT(reqPut('hello', { ogTitle: null, featuredImageAlt: null }), ctx('hello'))
    const set = updatedSet()
    expect(set.ogTitle).toBeNull()
    expect(set.featuredImageAlt).toBeNull()
  })

  it('leaves the stored SEO title alone when the update does not send one', async () => {
    primeFindFirst(samplePost, samplePost)
    await PUT(reqPut('hello', { title: 'Updated' }), ctx('hello'))
    expect(updatedSet()).not.toHaveProperty('metaTitle')
  })
})

describe('DELETE /api/blog/[slug]', () => {
  beforeEach(() => {
    resetAdminMocks()
  })

  it('returns 400 for an empty slug after the admin and CSRF checks, without touching the db', async () => {
    await expectSlugRequiredAfterGates(
      () => DELETE(reqDelete(''), ctx('')),
      [dbMocks.findFirst, dbMocks.delete, vi.mocked(recomputeTaxonomyCounts)]
    )
  })

  it('answers 401, not 400, for an empty slug without the admin token', async () => {
    await expectStoppedByAdmin(() => DELETE(reqDelete(''), ctx('')), 401, [])
  })

  it('returns 401 when admin token missing', async () => {
    await expectStoppedByAdmin(() => DELETE(reqDelete('hello'), ctx('hello')), 401, [
      dbMocks.findFirst,
      vi.mocked(recomputeTaxonomyCounts),
    ])
  })

  it('returns 403 when CSRF guard responds', async () => {
    await expectStoppedByCsrf(() => DELETE(reqDelete('hello'), ctx('hello')), 403, [
      dbMocks.findFirst,
      vi.mocked(recomputeTaxonomyCounts),
    ])
  })

  it('returns 404 when post not found', async () => {
    dbMocks.findFirst.mockResolvedValueOnce(undefined)
    const res = await DELETE(reqDelete('nope'), ctx('nope'))
    expect(res.status).toBe(404)
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it('returns 200 success with deletion confirmation on happy path', async () => {
    const res = await deleteHello()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({
      success: true,
      message: 'Blog post deleted successfully',
      data: { success: true },
    })
    const findArg = dbMocks.findFirst.mock.calls[0]?.[0]
    expect(findArg.columns).toEqual({ id: true, authorId: true })
    expect(findArg).not.toHaveProperty('with')
    // authors.totalPosts only: category/tag counters are recomputed, not decremented.
    expect(dbMocks.updateSet).toHaveBeenCalledTimes(1)
    expect(Object.keys(dbMocks.updateSet.mock.calls[0]?.[0])).toEqual(['totalPosts'])
    // After the post delete and the author update that follows it.
    expect(dbMocks.delete.mock.invocationCallOrder[0] ?? 0).toBeLessThan(
      dbMocks.updateSet.mock.invocationCallOrder[0] ?? 0
    )
    expectRecomputedBetween(vi.mocked(recomputeTaxonomyCounts), dbMocks.updateSet)
  })

  // The post is already gone, so the counts must follow even when the author update throws; the
  // request still answers 500.
  it('recomputes once and answers 500 when the author update throws after the delete', async () => {
    dbMocks.update.mockRejectedValueOnce(new Error('UPDATE failed at /var/lib/postgres'))
    const res = await deleteHello()
    await expectSanitized500(res, ['/var/lib/postgres'])
    expect(dbMocks.delete).toHaveBeenCalledTimes(1)
    expectRecomputedBetween(vi.mocked(recomputeTaxonomyCounts), dbMocks.updateSet)
  })

  it('returns 500 and recomputes nothing when the delete itself throws', async () => {
    dbMocks.delete.mockRejectedValueOnce(new Error('DELETE failed at /var/lib/postgres'))
    const res = await deleteHello()
    await expectSanitized500(res, ['/var/lib/postgres'])
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })
})

// D-03: the post write already succeeded, so a recompute that reports failure is logged and the
// request still answers 200 with its success body.
describe('a failed recompute still answers 200', () => {
  beforeEach(() => {
    resetAdminMocks()
    vi.mocked(recomputeTaxonomyCounts).mockResolvedValueOnce(false)
  })

  it.each([
    [
      'PUT',
      () => {
        primeFindFirst(samplePost, { ...samplePost, title: 'Updated' })
        return putHello({ title: 'Updated' })
      },
      'Blog post updated successfully',
    ],
    ['DELETE', deleteHello, 'Blog post deleted successfully'],
  ])('%s', async (_method, call, message) => {
    await expectStatusBody(await call(), 200, { success: true, message })
    expect(recomputeTaxonomyCounts).toHaveBeenCalledTimes(1)
  })
})
