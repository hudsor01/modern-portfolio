import { expect } from 'vitest'
import type { Mock } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'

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

// A WHERE clause compiled with Drizzle's Postgres dialect, compared with literal SQL and params.
export function expectWhereSql(where: unknown, expectedSql: string, expectedParams: unknown[]) {
  const { sql, params } = new PgDialect().sqlToQuery(
    where as Parameters<PgDialect['sqlToQuery']>[0]
  )
  expect(sql).toBe(expectedSql)
  expect(params).toEqual(expectedParams)
}

// The findMany argument of an anonymous blog list read: no body or search index, bounded head
// only, and the author's public profile columns (no email).
export function expectAnonymousListQuery(arg: {
  columns: unknown
  extras: object
  with: { author: unknown }
}) {
  expect(arg.columns).toEqual({ searchVector: false, content: false })
  expect(Object.keys(arg.extras)).toEqual(['contentHead'])
  expect(arg.with.author).toEqual({ columns: { id: true, name: true, slug: true, avatar: true } })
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

// The count recompute ran once, after the last call of `lastWrite` (the final write of the
// mutation) and, when `readBack` is given, before its last call (the read-back of the written
// post, which follows the existence check). Both bounds, so a recompute moved ahead of the write
// fails as surely as one moved after the read-back.
export function expectRecomputedBetween(recompute: Mock, lastWrite: Mock, readBack?: Mock) {
  expect(recompute).toHaveBeenCalledTimes(1)
  const at = recompute.mock.invocationCallOrder[0] ?? 0
  expect(lastWrite).toHaveBeenCalled()
  expect(at).toBeGreaterThan(lastWrite.mock.invocationCallOrder.at(-1) ?? Number.POSITIVE_INFINITY)
  if (readBack) {
    expect(readBack.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(at).toBeLessThan(readBack.mock.invocationCallOrder.at(-1) ?? 0)
  }
}
