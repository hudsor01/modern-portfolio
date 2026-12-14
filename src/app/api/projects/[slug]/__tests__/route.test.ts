// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { loggerDebugMock, loggerInfoMock, loggerWarnMock, loggerErrorMock, loggerFatalMock } =
  vi.hoisted(() => ({
    loggerDebugMock: vi.fn(),
    loggerInfoMock: vi.fn(),
    loggerWarnMock: vi.fn(),
    loggerErrorMock: vi.fn(),
    loggerFatalMock: vi.fn(),
  }))

vi.mock('@/lib/logger', () => ({
  logger: {
    debug: loggerDebugMock,
    info: loggerInfoMock,
    warn: loggerWarnMock,
    error: loggerErrorMock,
    fatal: loggerFatalMock,
  },
  createContextLogger: () => ({
    debug: loggerDebugMock,
    info: loggerInfoMock,
    warn: loggerWarnMock,
    error: loggerErrorMock,
    fatal: loggerFatalMock,
  }),
}))
vi.mock('@/lib/projects', () => ({
  getProject: vi.fn(),
}))
vi.mock('@/lib/api-rate-limit', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).rateLimitModule()
)

import { GET } from '@/app/api/projects/[slug]/route'
import { getProject } from '@/lib/projects'
import { checkRateLimitOrRespond } from '@/lib/api-rate-limit'
import { expectSanitized500 } from '@/lib/__tests__/_shared/api-route'

function ctx(slug: string) {
  return { params: Promise.resolve({ slug }) }
}
function req(slug: string) {
  return new NextRequest(`http://localhost:3000/api/projects/${slug}`, {
    headers: { 'x-forwarded-for': '1.2.3.4' },
  })
}

function expectNoLogs() {
  for (const spy of [
    loggerDebugMock,
    loggerInfoMock,
    loggerWarnMock,
    loggerErrorMock,
    loggerFatalMock,
  ]) {
    expect(spy).not.toHaveBeenCalled()
  }
}

describe('GET /api/projects/[slug]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(checkRateLimitOrRespond).mockReturnValue(null)
  })

  it('returns 200 with the project on a known slug', async () => {
    vi.mocked(getProject).mockResolvedValueOnce({
      id: 'x',
      slug: 'revenue-kpi',
      title: 'Revenue Operations Dashboard',
    } as never)

    const res = await GET(req('revenue-kpi'), ctx('revenue-kpi'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ success: true, data: { slug: 'revenue-kpi' } })
    expectNoLogs()
  })

  it('returns 404 with success:false when project not found', async () => {
    vi.mocked(getProject).mockResolvedValueOnce(null)
    const res = await GET(req('nope'), ctx('nope'))
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body).toEqual({ success: false, error: 'Project not found' })
    expectNoLogs()
  })

  it.each(['bad/slug', 'Foo_Bar', '', 'a--b', 'x'.repeat(101)])(
    'returns an unlogged 400 for malformed slug %j',
    async (slug) => {
      const res = await GET(req(slug), ctx(slug))
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ success: false, error: 'Invalid project slug' })
      expect(getProject).not.toHaveBeenCalled()
      expectNoLogs()
    }
  )

  it('returns 500 with sanitized error when getProject throws', async () => {
    vi.mocked(getProject).mockRejectedValueOnce(new Error('boom at /usr/local'))
    const res = await GET(req('foo'), ctx('foo'))
    await expectSanitized500(res, ['/usr/local'], true)
    expect(loggerErrorMock).toHaveBeenCalledTimes(1)
    expect(loggerErrorMock.mock.calls[0]?.[1]).toBeInstanceOf(Error)
  })
})
