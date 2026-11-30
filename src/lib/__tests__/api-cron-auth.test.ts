// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The helper imports `server-only`, which throws under Vitest's client context.
vi.mock('server-only', () => ({}))

const { envMock } = vi.hoisted(() => ({
  envMock: { CRON_SECRET: undefined as string | undefined },
}))
vi.mock('@/lib/env-validation', () => ({ env: envMock }))

import { authorizeCronRequest } from '@/lib/api-cron-auth'

const CRON_TOKEN = 's'.repeat(40)

function cronRequest(headers: HeadersInit = {}): Request {
  return new Request('http://localhost/api/cron/test', { headers })
}

interface RejectCase {
  name: string
  secret: string | undefined
  headers: HeadersInit
}

const REJECTED: RejectCase[] = [
  {
    name: 'CRON_SECRET unset',
    secret: undefined,
    headers: { authorization: `Bearer ${CRON_TOKEN}` },
  },
  {
    name: 'wrong same-length token',
    secret: CRON_TOKEN,
    headers: { authorization: `Bearer ${'t'.repeat(40)}` },
  },
  {
    name: 'length-mismatched token',
    secret: CRON_TOKEN,
    headers: { authorization: 'Bearer short' },
  },
  { name: 'wrong scheme', secret: CRON_TOKEN, headers: { authorization: `Basic ${CRON_TOKEN}` } },
  { name: 'missing Authorization header', secret: CRON_TOKEN, headers: {} },
  { name: 'empty bearer token', secret: CRON_TOKEN, headers: { authorization: 'Bearer ' } },
  {
    name: "'Bearer undefined' with CRON_SECRET unset",
    secret: undefined,
    headers: { authorization: 'Bearer undefined' },
  },
]

async function snapshot(res: Response) {
  return { status: res.status, body: await res.text(), headers: [...res.headers] }
}

beforeEach(() => {
  envMock.CRON_SECRET = CRON_TOKEN
})

describe('authorizeCronRequest', () => {
  it.each(REJECTED)('rejects: $name', async ({ secret, headers }) => {
    envMock.CRON_SECRET = secret
    const res = authorizeCronRequest(cronRequest(headers))
    expect(res).not.toBeNull()
    if (!res) return
    expect(res.status).toBe(401)
    expect(await res.text()).toBe('{"error":"Unauthorized"}')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('answers every rejection with the byte-identical 401', async () => {
    const snapshots = []
    for (const { secret, headers } of REJECTED) {
      envMock.CRON_SECRET = secret
      const res = authorizeCronRequest(cronRequest(headers))
      expect(res).not.toBeNull()
      if (res) snapshots.push(await snapshot(res))
    }
    expect(snapshots).toHaveLength(REJECTED.length)
    for (const s of snapshots) expect(s).toEqual(snapshots[0])
  })

  it('returns null for the correct token', () => {
    expect(authorizeCronRequest(cronRequest({ authorization: `Bearer ${CRON_TOKEN}` }))).toBeNull()
  })

  it('accepts a lowercase scheme', () => {
    expect(authorizeCronRequest(cronRequest({ authorization: `bearer ${CRON_TOKEN}` }))).toBeNull()
  })

  it('accepts extra spaces after the scheme', () => {
    expect(
      authorizeCronRequest(cronRequest({ authorization: `Bearer   ${CRON_TOKEN}` }))
    ).toBeNull()
  })

  it('reads CRON_SECRET at call time', () => {
    const request = () => cronRequest({ authorization: `Bearer ${CRON_TOKEN}` })
    expect(authorizeCronRequest(request())).toBeNull()
    envMock.CRON_SECRET = undefined
    expect(authorizeCronRequest(request())?.status).toBe(401)
    envMock.CRON_SECRET = CRON_TOKEN
    expect(authorizeCronRequest(request())).toBeNull()
  })
})
