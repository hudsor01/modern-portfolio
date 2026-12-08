// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The route imports `server-only`, which throws under Vitest's client context.
vi.mock('server-only', () => ({}))

vi.mock('@sentry/nextjs', async () => ({
  withMonitor: (await import('@/lib/__tests__/_shared/cron-route')).withMonitorMock,
}))

vi.mock('@/lib/logger', () => ({
  createContextLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
  }),
}))

const { envMock, returningMock } = vi.hoisted(() => ({
  envMock: { CRON_SECRET: undefined as string | undefined },
  returningMock: vi.fn(),
}))

vi.mock('@/lib/env-validation', () => ({ env: envMock }))

// db.update(...).set(...).where(...).returning()
vi.mock('@/lib/db', () => ({
  db: {
    update: () => ({ set: () => ({ where: () => ({ returning: returningMock }) }) }),
  },
}))

vi.mock('@/lib/blog-counts', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).blogCountsModule()
)

import { recomputeTaxonomyCounts } from '@/lib/blog-counts'
import {
  cronRequest,
  expectJsonResponse,
  expectMonitorMatchesVercel,
  expectNoCheckInWhenUnauthenticated,
  withMonitorMock,
} from '@/lib/__tests__/_shared/cron-route'
import { GET } from '../route'

const SECRET = 'x'.repeat(48)
const req = cronRequest('/api/cron/publish-scheduled')
const TWO_DUE = [
  { id: '1', slug: 'first-post' },
  { id: '2', slug: 'second-post' },
]
const TWO_DUE_BODY = { published: 2, slugs: ['first-post', 'second-post'] }

beforeEach(() => {
  envMock.CRON_SECRET = SECRET
  returningMock.mockReset().mockResolvedValue([])
  withMonitorMock.mockClear()
  vi.mocked(recomputeTaxonomyCounts).mockReset().mockResolvedValue(true)
})

describe('GET /api/cron/publish-scheduled', () => {
  it.each([
    ['publishes due posts and reports their slugs', true],
    ['still answers 200 when the recompute reports failure', false],
  ])('%s', async (_name, recomputeOk) => {
    returningMock.mockResolvedValue(TWO_DUE)
    vi.mocked(recomputeTaxonomyCounts).mockResolvedValue(recomputeOk)

    const response = await GET(req(`Bearer ${SECRET}`))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual(TWO_DUE_BODY)
    expect(recomputeTaxonomyCounts).toHaveBeenCalledTimes(1)
    expect(vi.mocked(recomputeTaxonomyCounts).mock.invocationCallOrder[0] ?? 0).toBeGreaterThan(
      withMonitorMock.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY
    )
  })

  it('is a no-op when nothing is due', async () => {
    const response = await GET(req(`Bearer ${SECRET}`))
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ published: 0, slugs: [] })
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it('never caches — a cached 200 would make later runs edge no-ops', async () => {
    const response = await GET(req(`Bearer ${SECRET}`))
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('rejects a missing Authorization header', async () => {
    const response = await GET(req())
    expect(response.status).toBe(401)
    expect(returningMock).not.toHaveBeenCalled()
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it('rejects a wrong token', async () => {
    const response = await GET(req(`Bearer ${'y'.repeat(48)}`))
    expect(response.status).toBe(401)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(returningMock).not.toHaveBeenCalled()
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it('rejects a non-Bearer scheme', async () => {
    const response = await GET(req(SECRET))
    expect(response.status).toBe(401)
    expect(returningMock).not.toHaveBeenCalled()
  })

  // Fails closed. An unset secret must not mean "no auth required" — this
  // endpoint is a public URL, and an open version would let anyone
  // force-publish embargoed drafts.
  it('rejects every caller when CRON_SECRET is unset', async () => {
    envMock.CRON_SECRET = undefined
    expect((await GET(req())).status).toBe(401)
    expect((await GET(req('Bearer '))).status).toBe(401)
    expect((await GET(req('Bearer undefined'))).status).toBe(401)
    expect(returningMock).not.toHaveBeenCalled()
  })

  it('returns 500 rather than leaking a DB error', async () => {
    returningMock.mockRejectedValue(new Error('connection refused'))
    const response = await GET(req(`Bearer ${SECRET}`))
    await expectJsonResponse(response, 500, { error: 'Internal Server Error' })
    expect(recomputeTaxonomyCounts).not.toHaveBeenCalled()
  })

  it('runs inside a Sentry cron monitor whose schedule matches vercel.json', async () => {
    await GET(req(`Bearer ${SECRET}`))

    expectMonitorMatchesVercel('publish-scheduled', '/api/cron/publish-scheduled')
  })

  it('does not create a check-in for an unauthenticated call', async () => {
    await expectNoCheckInWhenUnauthenticated(GET, req)
  })
})
