import { expect } from 'vitest'
import type { Mock } from 'vitest'

// Assertion and value helpers shared by the blog, projects and seed API route tests. Every expected
// value (status code, body, header, SQL text, bound params) is passed in by the calling test.

// The first argument of the n-th call to an `insert().values(...)` spy.
export function insertedValues(insertValues: Mock, index = 0) {
  return insertValues.mock.calls[index]?.[0]
}

// A response with exactly `status`, whose JSON body contains every field of `expected`.
// Returns the parsed body for further assertions.
export async function expectStatusBody(res: Response, status: number, expected: object) {
  expect(res.status).toBe(status)
  const body = await res.json()
  expect(body).toMatchObject(expected)
  return body
}

// The error body of a 500 must not echo the raw failure (a path or driver message).
export async function expectSanitized500(res: Response, leaks: string[], successFalse = false) {
  expect(res.status).toBe(500)
  const body = await res.json()
  if (successFalse) expect(body.success).toBe(false)
  for (const leak of leaks) expect(JSON.stringify(body)).not.toContain(leak)
}

// A stored `metaDescription` that was trimmed to at most 160 characters and equals `expected`.
export function expectTrimmedMeta(insertValues: Mock, expected: unknown) {
  const stored = insertedValues(insertValues)?.metaDescription as string
  expect(stored.length).toBeLessThanOrEqual(160)
  expect(stored).toBe(expected)
}

// A stored `metaDescription` cut from a very long input: at most 160 characters, one ellipsis.
export function expectMetaCutToLimit(insertValues: Mock) {
  const stored = insertedValues(insertValues)?.metaDescription as string
  expect(stored.length).toBeLessThanOrEqual(160)
  expect(stored.match(/…/g)?.length ?? 0).toBeLessThanOrEqual(1)
}
