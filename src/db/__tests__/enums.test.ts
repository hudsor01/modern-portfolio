// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, expectTypeOf, it } from 'vitest'
import type { z } from 'zod'
import {
  CONTENT_TYPE_VALUES,
  INTERACTION_TYPE_VALUES,
  POST_STATUS_VALUES,
  SECURITY_EVENT_TYPE_VALUES,
  SECURITY_SEVERITY_VALUES,
  SUBMISSION_STATUS_VALUES,
} from '@/db/enums'
import {
  type ContentType,
  contentType,
  interactionType,
  type PostStatus,
  postStatus,
  securityEventType,
  securitySeverity,
  submissionStatus,
} from '@/db/schema'
import { ContentTypeSchema, PostStatusSchema } from '@/lib/schemas'

/**
 * src/db/enums.ts is the one source of the six enum value lists: the Drizzle pgEnums
 * and the Zod enums are built from it, so the database enums, the API validation and
 * the snapshot drizzle-kit diffs against cannot drift apart.
 *
 * The expectTypeOf assertions are compile-time only: `bun run typecheck` enforces
 * them (the root tsconfig includes src/**\/__tests__), `vitest run` does not. The
 * deep-equality assertions are the runtime half.
 */

const ROWS = [
  ['PostStatus', postStatus, POST_STATUS_VALUES],
  ['ContentType', contentType, CONTENT_TYPE_VALUES],
  ['InteractionType', interactionType, INTERACTION_TYPE_VALUES],
  ['SubmissionStatus', submissionStatus, SUBMISSION_STATUS_VALUES],
  ['SecurityEventType', securityEventType, SECURITY_EVENT_TYPE_VALUES],
  ['SecuritySeverity', securitySeverity, SECURITY_SEVERITY_VALUES],
] as const

describe('enum value tuples', () => {
  it.each(ROWS)('pgEnum %s is built from its tuple', (dbName, pgEnumObject, tuple) => {
    expect([...pgEnumObject.enumValues]).toEqual([...tuple])
    expect(pgEnumObject.enumName).toBe(dbName)
  })

  it('the Zod enums use the same tuples', () => {
    expect(PostStatusSchema.options).toEqual([...POST_STATUS_VALUES])
    expect(ContentTypeSchema.options).toEqual([...CONTENT_TYPE_VALUES])
  })

  it('every tuple matches the applied migration snapshot', () => {
    const snapshot = JSON.parse(
      readFileSync(join(process.cwd(), 'drizzle/migrations/meta/0002_snapshot.json'), 'utf8')
    ) as { enums: Record<string, { name: string; values: string[] }> }
    for (const [dbName, , tuple] of ROWS) {
      expect(snapshot.enums[`public.${dbName}`]?.values, dbName).toEqual([...tuple])
    }
  })

  it('keeps the literal unions (never widened to string)', () => {
    expectTypeOf<PostStatus>().toEqualTypeOf<(typeof POST_STATUS_VALUES)[number]>()
    expectTypeOf<PostStatus>().not.toEqualTypeOf<string>()
    expectTypeOf<ContentType>().toEqualTypeOf<(typeof CONTENT_TYPE_VALUES)[number]>()
    expectTypeOf<ContentType>().not.toEqualTypeOf<string>()
    expectTypeOf<z.infer<typeof PostStatusSchema>>().toEqualTypeOf<PostStatus>()
  })

  it('src/db/enums.ts imports nothing', () => {
    const source = readFileSync(join(process.cwd(), 'src/db/enums.ts'), 'utf8')
    expect(source).not.toMatch(/^\s*import\b/m)
    expect(source).not.toMatch(/\brequire\(/)
    expect(source).not.toMatch(/^\s*export\b[^\n]*\bfrom\s*['"]/m)
  })
})
