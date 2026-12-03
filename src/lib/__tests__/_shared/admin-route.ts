import { expect, vi } from 'vitest'
import type { Mock } from 'vitest'
import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/api-admin-auth'
import { validateCSRFOrRespond } from '@/lib/api-csrf'

// The admin-then-CSRF gate sequence every mutating blog route test asserts. The calling test file
// mocks `@/lib/api-admin-auth` and `@/lib/api-csrf` (vi.mock stays per file) and passes the
// expected status code, the request to send and the spies that must stay untouched.

// 401 path: the CSRF guard never ran and none of `untouched` was called.
export async function expectStoppedByAdmin(
  call: () => Promise<Response>,
  status: number,
  untouched: Mock[]
) {
  vi.mocked(isAdminRequest).mockReturnValueOnce(false)
  const res = await call()
  expect(res.status).toBe(status)
  expect(vi.mocked(validateCSRFOrRespond)).not.toHaveBeenCalled()
  for (const spy of untouched) expect(spy).not.toHaveBeenCalled()
}

// 403 path: the CSRF guard answered `status` and none of `untouched` was called.
export async function expectStoppedByCsrf(
  call: () => Promise<Response>,
  status: number,
  untouched: Mock[]
) {
  vi.mocked(validateCSRFOrRespond).mockResolvedValueOnce(
    NextResponse.json({ success: false }, { status: 403 })
  )
  const res = await call()
  expect(res.status).toBe(status)
  for (const spy of untouched) expect(spy).not.toHaveBeenCalled()
}
