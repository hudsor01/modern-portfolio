// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/api-csrf', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).csrfModule()
)
vi.mock('@/lib/api-admin-auth', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).adminAuthModule(true)
)
vi.mock('@/lib/api-rate-limit', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).rateLimitModule()
)

const dbMocks = vi.hoisted(() => ({
  selectRows: vi.fn(),
  findFirst: vi.fn(),
  insertReturning: vi.fn(),
  insertValues: vi.fn(),
}))

vi.mock('@/lib/db', async () =>
  (await import('@/lib/__tests__/_shared/taxonomy-route')).taxonomyDbModule(dbMocks, 'tags')
)
vi.mock('@/lib/logger', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).contextLoggerModule()
)

import { NextRequest } from 'next/server'
import { fitMetaDescription } from '@/lib/blog-excerpt'
import { GET, POST } from '@/app/api/blog/tags/route'
import {
  expectMetaCutToLimit,
  expectSanitized500,
  expectStatusBody,
  expectTrimmedMeta,
  insertedValues,
} from '@/lib/__tests__/_shared/api-route'
import { taxonomyRoute } from '@/lib/__tests__/_shared/taxonomy-route'

const sampleTag = {
  id: 'tag-1',
  name: 'rev-ops',
  slug: 'rev-ops',
  description: null,
  color: '#6B7280',
  postCount: 0,
  totalViews: 0,
  createdAt: new Date('2026-01-01T00:00:00Z'),
}

const t = taxonomyRoute({
  url: 'http://localhost:3000/api/blog/tags',
  post: POST,
  db: dbMocks,
  sample: sampleTag,
})

function reqGet(query = '') {
  return new NextRequest(`http://localhost:3000/api/blog/tags${query}`)
}

describe('GET /api/blog/tags', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    dbMocks.selectRows.mockResolvedValue([sampleTag])
  })

  it('returns 200 with success+data array', async () => {
    const res = await GET(reqGet())
    const body = await expectStatusBody(res, 200, { success: true })
    expect(Array.isArray(body.data)).toBe(true)
    expect(body.data[0]).toMatchObject({ name: 'rev-ops' })
  })

  it('sets public Cache-Control', async () => {
    const res = await GET(reqGet())
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300, s-maxage=600')
  })

  it('returns 500 with sanitized error on db throw', async () => {
    dbMocks.selectRows.mockRejectedValueOnce(new Error('boom at /var/db'))
    const res = await GET(reqGet())
    await expectSanitized500(res, ['/var/db'])
  })
})

describe('POST /api/blog/tags', () => {
  beforeEach(() => t.resetPost())

  it('returns 401 when admin token missing', async () => {
    await t.expectStoppedByAdmin(401, { name: 'rev-ops' })
  })

  it('returns 403 when CSRF guard responds', async () => {
    await t.expectStoppedByCsrf(403, { name: 'x' })
  })

  // The body is read only after the admin and CSRF checks, so a malformed body
  // still gets their 401/403 first; past them, request.json() throws and the
  // handler's catch answers a generic 500 (no parser detail leaks).
  it('returns 401 for a malformed JSON body when the admin token is missing', async () => {
    await t.expectMalformedStoppedByAdmin(401, '{"name":')
  })

  it('returns 500 with a generic error for a malformed JSON body', async () => {
    await t.expectMalformedBody500('{"name":', 'Failed to create blog tag')
  })

  it('returns 400 when name missing (zod validation)', async () => {
    const res = await t.post({})
    await expectStatusBody(res, 400, { success: false, error: 'Invalid request body' })
  })

  it('returns 409 when slug already exists', async () => {
    dbMocks.findFirst.mockResolvedValueOnce({ id: 'existing' })
    const res = await t.post({ name: 'rev-ops' })
    expect(res.status).toBe(409)
  })

  it('returns 201 on happy path', async () => {
    const res = await t.post({ name: 'rev-ops' })
    await expectStatusBody(res, 201, {
      success: true,
      message: 'Blog tag created successfully',
      data: { name: 'rev-ops' },
    })
  })

  const PROSE_META =
    'Pipeline data drifts from reality in seven predictable ways. Each one has a report that catches it and a weekly inspection that keeps it honest. Teams that skip the inspection end up forecasting from stale stages.'

  it('trims a 161+ character meta at a boundary and returns 201', async () => {
    expect(PROSE_META.length).toBeGreaterThan(160)
    const res = await t.post({ name: 'rev-ops', metaDescription: PROSE_META })
    expect(res.status).toBe(201)
    expectTrimmedMeta(dbMocks.insertValues, fitMetaDescription(PROSE_META))
  })

  it('stores a meta of 160 characters or fewer unchanged and an omitted one as null', async () => {
    await t.expectShortMetaKeptAndOmittedNull('rev-ops')
  })

  it('accepts a 5000-character meta and stores at most 160 characters', async () => {
    const res = await t.post({ name: 'rev-ops', metaDescription: `${'word '.repeat(1000)}end` })
    expect(res.status).toBe(201)
    expectMetaCutToLimit(dbMocks.insertValues)
  })

  it('accepts a 2000-character description and stores at most 500 characters', async () => {
    const res = await t.post({
      name: 'rev-ops',
      description: 'Revenue operations keeps the pipeline honest. '.repeat(45),
    })
    expect(res.status).toBe(201)
    const stored = insertedValues(dbMocks.insertValues)?.description as string
    expect(stored.length).toBeLessThanOrEqual(500)
  })
})
