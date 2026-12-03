// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock env-validation to control METRICS_API_TOKEN
vi.mock('@/lib/env-validation', () => ({
  env: {
    METRICS_API_TOKEN: undefined,
  },
}))

// Mock rate-limiter store
vi.mock('@/lib/rate-limiter/store', () => ({
  getRateLimiter: vi.fn(() => ({
    exportMetrics: vi.fn(() => ({
      timestamp: 1700000000000,
      metrics: {
        totalRequests: 100,
        blockedRequests: 5,
        uniqueClients: 20,
        avgRequestsPerClient: 5,
        suspiciousActivities: 1,
        topClients: [],
        trends: { hourly: new Array(24).fill(0), daily: new Array(7).fill(0) },
      },
      systemLoad: 0.3,
      activeClients: 20,
    })),
  })),
}))

import { env } from '@/lib/env-validation'

const METRICS_URL = 'http://localhost/api/security/metrics'

// Sets the configured token, then calls the route with an optional X-Metrics-Token header.
async function getMetrics(configuredToken: string | undefined, headerToken?: string) {
  ;(env as Record<string, unknown>).METRICS_API_TOKEN = configuredToken
  const { GET } = await import('@/app/api/security/metrics/route')
  const { NextRequest } = await import('next/server')
  const request = new NextRequest(
    METRICS_URL,
    headerToken === undefined ? undefined : { headers: { 'X-Metrics-Token': headerToken } }
  )
  return GET(request)
}

// The configured token sent back in the header.
async function getMetricsWithCorrectToken() {
  const correctToken = 'a'.repeat(32)
  return getMetrics(correctToken, correctToken)
}

// Status and JSON error message are passed in, so each test states its own expectation.
async function expectErrorBody(response: Response, status: number, error: string) {
  expect(response.status).toBe(status)
  const body = await response.json()
  expect(body).toHaveProperty('error', error)
}

describe('GET /api/security/metrics', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Reset to no token configured
    ;(env as Record<string, unknown>).METRICS_API_TOKEN = undefined
  })

  it('Test 1: returns 403 when METRICS_API_TOKEN env is not set', async () => {
    const response = await getMetrics(undefined)
    expect(response.status).toBe(403)
    const body = await response.json()
    expect(body).toHaveProperty('error')
  })

  it('Test 2: returns 403 when no X-Metrics-Token header provided', async () => {
    const response = await getMetrics('a'.repeat(32))
    await expectErrorBody(response, 403, 'Unauthorized')
  })

  it('Test 3: returns 403 when wrong token provided', async () => {
    const response = await getMetrics('a'.repeat(32), 'b'.repeat(32))
    await expectErrorBody(response, 403, 'Unauthorized')
  })

  it('Test 4: returns 403 when token has different length (timingSafeEqual length check)', async () => {
    const response = await getMetrics('a'.repeat(32), 'a'.repeat(16))
    await expectErrorBody(response, 403, 'Unauthorized')
  })

  it('Test 5: returns 200 with metrics JSON when correct token provided', async () => {
    const response = await getMetricsWithCorrectToken()
    expect(response.status).toBe(200)
  })

  it('Test 6: response includes Cache-Control: no-cache, no-store, must-revalidate header', async () => {
    const response = await getMetricsWithCorrectToken()
    expect(response.headers.get('Cache-Control')).toBe('no-cache, no-store, must-revalidate')
  })

  it('Test 7: response contains expected metric fields (timestamp, metrics, systemLoad, activeClients)', async () => {
    const response = await getMetricsWithCorrectToken()
    const body = await response.json()
    expect(body).toHaveProperty('timestamp')
    expect(body).toHaveProperty('metrics')
    expect(body).toHaveProperty('systemLoad')
    expect(body).toHaveProperty('activeClients')
  })
})
