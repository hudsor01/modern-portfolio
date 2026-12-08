// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/env-validation', () => ({
  env: {
    NODE_ENV: 'development',
    ADMIN_API_TOKEN: undefined,
    ALLOW_SEED_IN_PRODUCTION: undefined,
  },
}))

// db is a Proxy over a lazy drizzle client — we mock the public surface
// the route actually touches: db.select(...).from(...) for the count,
// db.insert(...).values(...).returning() for inserts, db.update(...).set(...).where(...).
// Stub the chain to short-circuit at .from() and reuse the chain helpers.
const dbMocks = {
  selectCount: vi.fn(),
  insertReturning: vi.fn(),
  insertVoid: vi.fn(),
  update: vi.fn(),
}
vi.mock('@/lib/db', async () => {
  const { thenableFrom } = await import('@/lib/__tests__/_shared/api-mocks')
  // Drizzle query builders are thenable AND chainable. The seed route uses:
  //   db.select(...).from(t)                    → Promise<rows>
  //   db.select(...).from(t).where(...)         → Promise<rows>
  //   db.insert(t).values(v).returning()        → Promise<rows>
  //   db.insert(t).values(v)                    → Promise<void>  (no returning)
  //   db.update(t).set(s).where(...)            → Promise<void>
  // So every chain node implements both `.then` (await directly) AND a
  // continuation method like `.where`/`.returning`.
  const fromBuilder = () => {
    const promise = dbMocks.selectCount()
    return { where: () => promise, ...thenableFrom(() => promise) }
  }
  const select = () => ({ from: () => fromBuilder() })
  const insertChain = () => ({
    values: () => {
      const voidPromise = dbMocks.insertVoid()
      return { returning: () => dbMocks.insertReturning(), ...thenableFrom(() => voidPromise) }
    },
  })
  const update = () => ({
    set: () => ({ where: () => dbMocks.update() }),
  })
  return {
    db: { select, insert: insertChain, update },
  }
})

vi.mock('@/lib/api-admin-auth', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).adminAuthModule(false)
)

vi.mock('@/lib/blog-counts', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).blogCountsModule()
)

vi.mock('@/lib/logger', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).contextLoggerModule()
)

import { env } from '@/lib/env-validation'
import { isAdminRequest } from '@/lib/api-admin-auth'
import { recomputeTaxonomyCounts } from '@/lib/blog-counts'
import { expectStatusBody } from '@/lib/__tests__/_shared/api-route'

function req(headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost:3000/api/seed', {
    method: 'POST',
    headers: { 'x-forwarded-for': '1.2.3.4', ...headers },
  })
}

const postSeed = async () => (await import('@/app/api/seed/route')).POST(req())

describe('POST /api/seed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(env as Record<string, unknown>).NODE_ENV = 'development'
    ;(env as Record<string, unknown>).ALLOW_SEED_IN_PRODUCTION = undefined
    vi.mocked(isAdminRequest).mockReturnValue(false)
    dbMocks.selectCount.mockResolvedValue([{ value: 0 }])
    dbMocks.insertReturning.mockResolvedValue([])
    dbMocks.insertVoid.mockResolvedValue(undefined)
    dbMocks.update.mockResolvedValue(undefined)
  })

  it('returns 404 in production without ALLOW_SEED_IN_PRODUCTION', async () => {
    ;(env as Record<string, unknown>).NODE_ENV = 'production'
    const res = await postSeed()
    await expectStatusBody(res, 404, { success: false, error: 'Not found' })
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it('returns 404 in production when ALLOW_SEED_IN_PRODUCTION is "false"', async () => {
    ;(env as Record<string, unknown>).NODE_ENV = 'production'
    ;(env as Record<string, unknown>).ALLOW_SEED_IN_PRODUCTION = 'false'
    const res = await postSeed()
    expect(res.status).toBe(404)
  })

  it('returns 401 when admin auth fails', async () => {
    ;(env as Record<string, unknown>).NODE_ENV = 'development'
    vi.mocked(isAdminRequest).mockReturnValue(false)
    const res = await postSeed()
    await expectStatusBody(res, 401, { success: false, error: 'Unauthorized' })
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it('returns 200 success:false when posts already exist', async () => {
    vi.mocked(isAdminRequest).mockReturnValue(true)
    dbMocks.selectCount.mockResolvedValueOnce([{ value: 5 }])

    const res = await postSeed()
    await expectStatusBody(res, 200, { success: false, message: 'Database already has data' })
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it('returns 200 success on happy path with admin token', async () => {
    vi.mocked(isAdminRequest).mockReturnValue(true)
    // Empty database
    dbMocks.selectCount.mockResolvedValue([{ value: 0 }])
    // Author insert returns 1 row, then categories insert returns 2 rows.
    dbMocks.insertReturning.mockResolvedValueOnce([{ id: 'author-id-1' }]).mockResolvedValueOnce([
      { id: 'cat-id-1', name: 'Revenue Operations' },
      { id: 'cat-id-2', name: 'Data Analytics' },
    ])

    const res = await postSeed()
    await expectStatusBody(res, 200, {
      success: true,
      message: 'Database seeded successfully',
      data: { author: 1, categories: 2, posts: 2 },
    })
    expect(recomputeTaxonomyCounts).toHaveBeenCalledTimes(1)
    expect(dbMocks.update).not.toHaveBeenCalled()
  })
})
