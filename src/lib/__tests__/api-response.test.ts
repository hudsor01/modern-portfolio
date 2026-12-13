// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('@/lib/logger', async () => (await import('./_api-fixtures')).silentLoggerModule())

import { logAndSanitizeError } from '@/lib/api-response'

describe('logAndSanitizeError', () => {
  const origEnv = process.env.NODE_ENV
  afterEach(() => {
    if (origEnv !== undefined) vi.stubEnv('NODE_ENV', origEnv)
    else vi.unstubAllEnvs()
  })

  it('returns full error message in development', () => {
    vi.stubEnv('NODE_ENV', 'development')
    const r = logAndSanitizeError('ctx', new Error('detailed root cause'), 'DATABASE_ERROR')
    expect(r).toBe('detailed root cause')
  })

  it('returns sanitized message in production by error type', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const r = logAndSanitizeError('ctx', new Error('leaky internals'), 'DATABASE_ERROR')
    expect(r).toBe('Service temporarily unavailable')
  })

  it('falls back to DEFAULT message for unknown type in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const r = logAndSanitizeError('ctx', new Error('x'), 'DEFAULT')
    expect(r).toBe('An unexpected error occurred')
  })
})
