// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const dbMocks = vi.hoisted(() => ({
  selectRows: vi.fn(),
  findFirst: vi.fn(),
  insertReturning: vi.fn(),
  insertValues: vi.fn(),
}))

vi.mock('@/lib/logger', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).contextLoggerModule()
)
vi.mock('@/lib/api-rate-limit', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).rateLimitModule()
)

vi.mock('@/lib/db', async () =>
  (await import('@/lib/__tests__/_shared/taxonomy-route')).taxonomyDbModule(dbMocks, 'categories')
)
vi.mock('@/lib/api-admin-auth', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).adminAuthModule(true)
)
vi.mock('@/lib/api-csrf', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).csrfModule()
)

import { fitMetaDescription } from '@/lib/blog-excerpt'
import { GET, POST } from '@/app/api/blog/categories/route'
import {
  expectMetaCutToLimit,
  expectSanitized500,
  expectStatusBody,
  expectTrimmedMeta,
  insertedValues,
} from '@/lib/__tests__/_shared/api-route'
import { taxonomyRoute } from '@/lib/__tests__/_shared/taxonomy-route'

const sampleCategory = {
  id: 'cat-1',
  name: 'Revenue Operations',
  slug: 'revenue-operations',
  description: null,
  color: '#6B7280',
  icon: null,
  postCount: 0,
  totalViews: 0,
  createdAt: new Date('2026-01-01T00:00:00Z'),
}

const t = taxonomyRoute({
  url: 'http://localhost:3000/api/blog/categories',
  post: POST,
  db: dbMocks,
  sample: sampleCategory,
})

describe('GET /api/blog/categories', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    dbMocks.selectRows.mockResolvedValue([sampleCategory])
  })

  it('returns 500 with sanitized error on db throw', async () => {
    dbMocks.selectRows.mockRejectedValueOnce(new Error('boom at /var/db'))
    const res = await GET()
    await expectSanitized500(res, ['/var/db'])
  })

  it('sets public Cache-Control', async () => {
    const res = await GET()
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300, s-maxage=600')
  })

  it('returns 200 with success+data', async () => {
    const res = await GET()
    const body = await expectStatusBody(res, 200, { success: true })
    expect(body.data[0]).toMatchObject({ slug: 'revenue-operations' })
  })
})

describe('POST /api/blog/categories', () => {
  beforeEach(() => t.resetPost())

  it('returns 201 on happy path', async () => {
    const res = await t.post({ name: 'Revenue Operations' })
    await expectStatusBody(res, 201, {
      success: true,
      message: 'Blog category created successfully',
      data: { name: 'Revenue Operations' },
    })
  })

  it('returns 409 when slug already exists', async () => {
    dbMocks.findFirst.mockResolvedValueOnce({ id: 'existing' })
    const res = await t.post({ name: 'Revenue Operations' })
    expect(res.status).toBe(409)
  })

  it('returns 400 when name missing (zod validation)', async () => {
    const res = await t.post({})
    await expectStatusBody(res, 400, { success: false, error: 'Invalid request body' })
  })

  it('still returns 400 for an icon over 50 characters', async () => {
    const res = await t.post({ name: 'rev-ops', icon: 'i'.repeat(51) })
    expect(res.status).toBe(400)
  })

  const PROSE_META =
    'Pipeline data drifts from reality in seven predictable ways. Each one has a report that catches it and a weekly inspection that keeps it honest. Teams that skip the inspection end up forecasting from stale stages.'

  it('accepts a 2000-character description and 15 keywords incl. a 70-char one', async () => {
    const res = await t.post({
      name: 'rev-ops',
      description: 'Revenue operations keeps the pipeline honest. '.repeat(45),
      keywords: [...Array.from({ length: 14 }, (_, i) => `kw${i}`), 'k'.repeat(70)],
    })
    expect(res.status).toBe(201)
    const v = insertedValues(dbMocks.insertValues)
    expect((v.description as string).length).toBeLessThanOrEqual(500)
    expect(v.keywords).toHaveLength(10)
  })

  it('accepts a 5000-character meta and stores at most 160 characters', async () => {
    const res = await t.post({
      name: 'Revenue Operations',
      metaDescription: `${'word '.repeat(1000)}end`,
    })
    expect(res.status).toBe(201)
    expectMetaCutToLimit(dbMocks.insertValues)
  })

  it('stores a meta of 160 characters or fewer unchanged and an omitted one as null', async () => {
    await t.expectShortMetaKeptAndOmittedNull('Revenue Operations')
  })

  it('trims a 161+ character meta at a boundary and returns 201', async () => {
    expect(PROSE_META.length).toBeGreaterThan(160)
    const res = await t.post({ name: 'Revenue Operations', metaDescription: PROSE_META })
    expect(res.status).toBe(201)
    expectTrimmedMeta(dbMocks.insertValues, fitMetaDescription(PROSE_META))
  })

  it('returns 403 when CSRF guard responds', async () => {
    await t.expectStoppedByCsrf(403, { name: 'x' })
  })

  it('returns 401 when admin token missing', async () => {
    await t.expectStoppedByAdmin(401, { name: 'Revenue Operations' })
  })

  // The body is read only after the admin and CSRF checks, so a malformed body
  // still gets their 401/403 first; past them, request.json() throws and the
  // handler's catch answers a generic 500 (no parser detail leaks).
  it('returns 500 with a generic error for a malformed JSON body', async () => {
    await t.expectMalformedBody500('{"name":', 'Failed to create blog category')
  })

  it('returns 401 for a malformed JSON body when the admin token is missing', async () => {
    await t.expectMalformedStoppedByAdmin(401, '{"name":')
  })
})
