import { expect, vi } from 'vitest'
import type { Mock } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/api-admin-auth'
import { validateCSRFOrRespond } from '@/lib/api-csrf'
import { insertedValues } from './api-route'

// Shared setup and request sequences for the tag and category route tests. The route-specific
// literals (urls, bodies, status codes, error strings, stored-value limits) stay in each test.
// The test file mocks `@/lib/api-admin-auth` and `@/lib/api-csrf` (vi.mock stays per file).

type TaxonomyDbMocks = {
  selectRows: Mock
  findFirst: Mock
  insertReturning: Mock
  insertValues: Mock
}

// Factory body for `vi.mock('@/lib/db', ...)`: `db.query.<table>.findFirst`, a thenable select
// chain and `insert().values().returning()`. Reached through `async () => (await import(...))`.
export function taxonomyDbModule(m: TaxonomyDbMocks, table: 'tags' | 'categories') {
  const selectChain = () => {
    const node: Record<string, unknown> = {}
    node.from = () => node
    node.where = () => node
    node.orderBy = () => node
    node.limit = () => m.selectRows()
    node.then = (...a: Parameters<Promise<unknown>['then']>) => m.selectRows().then(...a)
    node.catch = (...a: Parameters<Promise<unknown>['catch']>) => m.selectRows().catch(...a)
    return node
  }
  return {
    db: {
      query: { [table]: { findFirst: m.findFirst } },
      select: selectChain,
      insert: () => ({
        values: (v: unknown) => {
          m.insertValues(v)
          return { returning: () => m.insertReturning() }
        },
      }),
    },
  }
}

export function taxonomyRoute(cfg: {
  url: string
  post: (req: NextRequest) => Promise<Response>
  db: TaxonomyDbMocks
  sample: unknown
}) {
  const { url, post, db } = cfg
  const reqPost = (body: unknown) =>
    new NextRequest(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const reqRawPost = (raw: string) =>
    new NextRequest(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: raw,
    })
  const csrfDenied = () => NextResponse.json({ success: false }, { status: 403 })

  return {
    reqPost,
    // The POST block's beforeEach: admin passes, CSRF passes, no existing row, insert returns the sample.
    resetPost() {
      vi.clearAllMocks()
      vi.mocked(isAdminRequest).mockReturnValue(true)
      vi.mocked(validateCSRFOrRespond).mockResolvedValue(null)
      db.findFirst.mockResolvedValue(undefined)
      db.insertReturning.mockResolvedValue([cfg.sample])
    },
    post(body: unknown) {
      return post(reqPost(body))
    },
    postWithoutAdmin(body: unknown) {
      vi.mocked(isAdminRequest).mockReturnValueOnce(false)
      return post(reqPost(body))
    },
    postRawWithoutAdmin(raw: string) {
      vi.mocked(isAdminRequest).mockReturnValueOnce(false)
      return post(reqRawPost(raw))
    },
    postWithCsrfDenied(body: unknown) {
      vi.mocked(validateCSRFOrRespond).mockResolvedValueOnce(csrfDenied())
      return post(reqPost(body))
    },
    // The admin check answers `status` first: the CSRF guard never ran and no row was looked up.
    async expectStoppedByAdmin(status: number, body: unknown) {
      const res = await this.postWithoutAdmin(body)
      expect(res.status).toBe(status)
      expect(vi.mocked(validateCSRFOrRespond)).not.toHaveBeenCalled()
      expect(db.findFirst).not.toHaveBeenCalled()
    },
    // The CSRF guard answers `status`: no row was looked up.
    async expectStoppedByCsrf(status: number, body: unknown) {
      const res = await this.postWithCsrfDenied(body)
      expect(res.status).toBe(status)
      expect(db.findFirst).not.toHaveBeenCalled()
    },
    // A malformed body without the admin token still gets the admin answer, and no row was looked up.
    async expectMalformedStoppedByAdmin(status: number, raw: string) {
      const res = await this.postRawWithoutAdmin(raw)
      expect(res.status).toBe(status)
      expect(db.findFirst).not.toHaveBeenCalled()
    },
    // A malformed JSON body past the admin and CSRF checks: a generic 500 and nothing written.
    async expectMalformedBody500(raw: string, error: string) {
      const res = await post(reqRawPost(raw))
      expect(res.status).toBe(500)
      const body = await res.json()
      expect(body).toMatchObject({ success: false, error })
      expect(JSON.stringify(body)).not.toMatch(/JSON|Unexpected|position/i)
      expect(vi.mocked(validateCSRFOrRespond)).toHaveBeenCalledTimes(1)
      expect(db.findFirst).not.toHaveBeenCalled()
      expect(db.insertValues).not.toHaveBeenCalled()
    },
    // A meta of 160 characters or fewer is stored unchanged; an omitted one is stored as null.
    async expectShortMetaKeptAndOmittedNull(name: string) {
      await post(reqPost({ name, metaDescription: 'Short meta.' }))
      expect(insertedValues(db.insertValues, 0)?.metaDescription).toBe('Short meta.')
      await post(reqPost({ name }))
      expect(insertedValues(db.insertValues, 1)?.metaDescription).toBeNull()
    },
  }
}
