// @vitest-environment node
import { describe, it, expect } from 'vitest'

import { GET, HEAD } from '@/app/api/health-check/route'

function expectPlainText200(res: Response) {
  expect(res.status).toBe(200)
  expect(res.headers.get('Content-Type')).toBe('text/plain')
}

function expectNoCacheHeaders(res: Response) {
  expect(res.headers.get('Cache-Control')).toBe('no-cache, no-store, must-revalidate')
  expect(res.headers.get('Pragma')).toBe('no-cache')
  expect(res.headers.get('Expires')).toBe('0')
}

describe('GET /api/health-check', () => {
  it('returns 200 with plain "OK" body', async () => {
    const res = await GET()
    expectPlainText200(res)
    const text = await res.text()
    expect(text).toBe('OK')
  })

  it('sets aggressive no-cache headers (CF/Vercel probe contract)', async () => {
    const res = await GET()
    expectNoCacheHeaders(res)
  })
})

describe('HEAD /api/health-check', () => {
  it('returns 200 with empty body', async () => {
    const res = await HEAD()
    expectPlainText200(res)
    // HEAD responses must not have a body. fetch streams a null body for
    // these — read it and confirm it's empty.
    const text = await res.text()
    expect(text).toBe('')
  })

  it('sets the same no-cache header set as GET', async () => {
    const res = await HEAD()
    expectNoCacheHeaders(res)
  })
})
