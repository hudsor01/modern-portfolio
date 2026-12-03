// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  emailSchema,
  urlSchema,
  slugSchema,
  cuidSchema,
  phoneSchema,
  colorSchema,
  keywordsSchema,
  dateSchema,
  datetimeSchema,
  PostStatusSchema,
  ContentTypeSchema,
  contactFormSchema,
  CONTACT_LIMITS,
  CONTACT_MINIMUMS,
  normalizeNewlines,
  contactMessageLength,
  createBlogPostSchema,
  createCategorySchema,
  createTagSchema,
  cutMetaInput,
  updateBlogPostSchema,
  projectFilterSchema,
  viewTrackingSchema,
  paginationSchema,
  apiResponseSchema,
  paginatedResponseSchema,
  ValidationError,
  validate,
  safeValidate,
  nullishText,
  nullishUrl,
} from '@/lib/schemas'
import { z } from 'zod'
import { createId as createCuid2 } from '@paralleldrive/cuid2'

// Sample cuid v1 (Prisma-style). The project's `cuidSchema` is `z.cuid()`,
// which is Zod v4's legacy cuid (v1) validator. New IDs written by Drizzle
// use cuid2, which `z.cuid()` does NOT accept — see schemas.ts:38 BUG note in
// the test backfill report.
const validCuid = 'cmkdsj5vh000sl8br1ibux8w6'
const validCuid2 = createCuid2()

// ============================================================================
// Primitive schemas
// ============================================================================

// The parse failed and one of its issue messages contains `text`.
function expectFailureWithIssue(
  res: { success: boolean; error?: { issues: { message: string }[] } },
  text: string
) {
  expect(res.success).toBe(false)
  if (!res.success) {
    expect(res.error?.issues.some((i) => i.message.includes(text))).toBe(true)
  }
}

describe('emailSchema', () => {
  it('accepts a valid email address', () => {
    expect(emailSchema.safeParse('user@example.com').success).toBe(true)
  })

  it('rejects malformed emails', () => {
    expect(emailSchema.safeParse('not-an-email').success).toBe(false)
    expect(emailSchema.safeParse('@example.com').success).toBe(false)
  })

  it('rejects emails over 254 characters', () => {
    const long = `${'a'.repeat(250)}@x.com`
    expect(emailSchema.safeParse(long).success).toBe(false)
  })
})

describe('urlSchema', () => {
  it('accepts an https URL', () => {
    expect(urlSchema.safeParse('https://example.com/path').success).toBe(true)
  })

  it('accepts an http URL', () => {
    expect(urlSchema.safeParse('http://example.com').success).toBe(true)
  })

  it('rejects non-URLs', () => {
    expect(urlSchema.safeParse('not a url').success).toBe(false)
  })

  it('rejects URLs over 2048 chars', () => {
    const long = `https://example.com/${'a'.repeat(2050)}`
    expect(urlSchema.safeParse(long).success).toBe(false)
  })

  // Protocol allowlist — bare z.url() accepts these because they are
  // WHATWG-valid URLs. The `protocol: /^https?$/` option rejects them
  // at the schema boundary. See SECURITY.md → Application.
  it('rejects javascript: URLs (XSS vector)', () => {
    expect(urlSchema.safeParse('javascript:alert(1)').success).toBe(false)
  })

  it('rejects data: URLs', () => {
    expect(urlSchema.safeParse('data:text/html,<script>evil</script>').success).toBe(false)
  })

  it('rejects vbscript: URLs', () => {
    expect(urlSchema.safeParse('vbscript:msgbox(1)').success).toBe(false)
  })

  it('rejects non-http(s) protocols (ftp, file)', () => {
    expect(urlSchema.safeParse('ftp://example.com').success).toBe(false)
    expect(urlSchema.safeParse('file:///etc/passwd').success).toBe(false)
  })
})

describe('nullishText', () => {
  const schema = nullishText(50)

  // `.optional()` wraps the union, so undefined short-circuits before
  // the transform branch fires. That's the right shape: PATCH clients
  // can OMIT a field (undefined) and the spread `body.X !== undefined`
  // distinguishes that from explicit clear (null).
  it('preserves undefined for omitted fields (does not coerce)', () => {
    expect(schema.parse(undefined)).toBeUndefined()
  })

  it('returns null for explicit null input (PATCH-clear semantics)', () => {
    expect(schema.parse(null)).toBeNull()
  })

  it('coerces empty string to null (HTML form clear)', () => {
    expect(schema.parse('')).toBeNull()
  })

  it('passes through a real string value unchanged (no trimming)', () => {
    expect(schema.parse('hello')).toBe('hello')
  })

  it('rejects strings over the max length', () => {
    expect(schema.safeParse('a'.repeat(51)).success).toBe(false)
  })

  it('honours a custom error message when provided', () => {
    const custom = nullishText(10, 'Too long, sorry')
    const result = custom.safeParse('a'.repeat(20))
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('Too long, sorry')
    }
  })
})

describe('nullishUrl', () => {
  const schema = nullishUrl()

  // Same shape as nullishText: undefined preserved (omit), null
  // preserved (PATCH-clear), empty string coerced to null
  // (HTML form clear).
  it('preserves undefined for omitted fields', () => {
    expect(schema.parse(undefined)).toBeUndefined()
  })

  it('returns null for explicit null and empty string inputs', () => {
    expect(schema.parse(null)).toBeNull()
    expect(schema.parse('')).toBeNull()
  })

  it('accepts a valid URL', () => {
    expect(schema.parse('https://example.com')).toBe('https://example.com')
  })

  it('rejects non-URL strings', () => {
    expect(schema.safeParse('not-a-url').success).toBe(false)
  })

  it('rejects URLs over the max length', () => {
    const tiny = nullishUrl(20)
    expect(tiny.safeParse('https://example.com/this-is-too-long').success).toBe(false)
  })

  // Protocol allowlist — `canonicalUrl` flows through this helper and
  // is stored to blogPosts. Even though no current render path emits it,
  // a `javascript:` value in the DB is a footgun for any future consumer.
  it('rejects javascript: URLs (XSS vector for any future render path)', () => {
    expect(schema.safeParse('javascript:alert(1)').success).toBe(false)
  })

  it('rejects data: URLs', () => {
    expect(schema.safeParse('data:text/html,<script>evil</script>').success).toBe(false)
  })

  it('rejects vbscript: URLs', () => {
    expect(schema.safeParse('vbscript:msgbox(1)').success).toBe(false)
  })

  it('accepts http URLs in addition to https', () => {
    expect(schema.safeParse('http://example.com').success).toBe(true)
  })
})

describe('slugSchema', () => {
  it('accepts a kebab-case slug', () => {
    expect(slugSchema.safeParse('my-blog-post').success).toBe(true)
    expect(slugSchema.safeParse('post-123').success).toBe(true)
  })

  it('rejects slugs with uppercase letters', () => {
    expect(slugSchema.safeParse('My-Post').success).toBe(false)
  })

  it('rejects slugs with spaces', () => {
    expect(slugSchema.safeParse('my post').success).toBe(false)
  })

  it('rejects slugs with special chars', () => {
    expect(slugSchema.safeParse('my_post').success).toBe(false)
    expect(slugSchema.safeParse('post!').success).toBe(false)
  })

  it('rejects empty slug', () => {
    expect(slugSchema.safeParse('').success).toBe(false)
  })

  it('rejects slugs over 100 chars', () => {
    expect(slugSchema.safeParse('a'.repeat(101)).success).toBe(false)
  })
})

describe('cuidSchema', () => {
  it('accepts a legacy cuid v1 (Prisma-style)', () => {
    expect(cuidSchema.safeParse(validCuid).success).toBe(true)
  })

  it('accepts a cuid2 ID (new rows from src/db/cuid.ts)', () => {
    expect(cuidSchema.safeParse(validCuid2).success).toBe(true)
  })

  it('rejects a uuid', () => {
    expect(cuidSchema.safeParse('123e4567-e89b-12d3-a456-426614174000').success).toBe(false)
  })

  it('rejects empty string', () => {
    expect(cuidSchema.safeParse('').success).toBe(false)
  })

  it('rejects uppercase letters (cuid2 must be lowercase)', () => {
    expect(cuidSchema.safeParse('TZ4A98XXAT96IWS9ZMBRGJ3A').success).toBe(false)
  })

  it('rejects special characters', () => {
    expect(cuidSchema.safeParse('tz4a98xxat96iws9zmbrg-j3').success).toBe(false)
    expect(cuidSchema.safeParse('tz4a98xxat96iws9zmbrg_j3').success).toBe(false)
  })

  it('accepts short lowercase-alphanumeric strings (z.cuid2 has no min length)', () => {
    // z.cuid2() validates format only (must start with a letter, lowercase
    // alphanumeric); it does not enforce the spec's default 24-char length.
    // Document this so a future regression toward stricter validation is caught.
    expect(cuidSchema.safeParse('abc123').success).toBe(true)
  })

  it('surfaces the custom error message on rejection', () => {
    const result = cuidSchema.safeParse('not-a-cuid')
    expect(result.success).toBe(false)
    if (!result.success) {
      const messages = result.error.issues.map((i) => i.message)
      expect(messages.some((m) => m.includes('valid CUID'))).toBe(true)
    }
  })
})

describe('phoneSchema', () => {
  it('accepts a phone with optional plus prefix', () => {
    expect(phoneSchema.safeParse('+12025551234').success).toBe(true)
    expect(phoneSchema.safeParse('2025551234').success).toBe(true)
  })

  it('accepts undefined', () => {
    expect(phoneSchema.safeParse(undefined).success).toBe(true)
  })

  it('rejects letters', () => {
    expect(phoneSchema.safeParse('not-a-phone').success).toBe(false)
  })

  it('rejects too-short numbers', () => {
    expect(phoneSchema.safeParse('123').success).toBe(false)
  })
})

describe('colorSchema', () => {
  it('accepts 6-digit hex', () => {
    expect(colorSchema.safeParse('#aabbcc').success).toBe(true)
    expect(colorSchema.safeParse('#FFFFFF').success).toBe(true)
  })

  it('accepts 3-digit hex', () => {
    expect(colorSchema.safeParse('#abc').success).toBe(true)
  })

  it('accepts undefined', () => {
    expect(colorSchema.safeParse(undefined).success).toBe(true)
  })

  it('rejects without #', () => {
    expect(colorSchema.safeParse('aabbcc').success).toBe(false)
  })
})

describe('cutMetaInput', () => {
  it('returns input at or under the bound unchanged', () => {
    expect(cutMetaInput('alpha beta', 10)).toBe('alpha beta')
  })

  it('backs off to the last whitespace so a straddling word is dropped whole', () => {
    expect(cutMetaInput('alpha beta gamma', 13)).toBe('alpha beta')
  })

  it('keeps the whole window when the bound lands on whitespace', () => {
    expect(cutMetaInput('alpha beta gamma', 10)).toBe('alpha beta')
  })

  it('drops an entity or markdown marker straddling the bound with its word', () => {
    expect(cutMetaInput('Real meta &nbsp;&nbsp;', 15)).toBe('Real meta')
    expect(cutMetaInput('Real meta **bold**', 13)).toBe('Real meta')
  })

  it('never splits a surrogate pair', () => {
    const cut = cutMetaInput(`${'x'.repeat(9)}\u{1F600}`, 10)
    expect(cut).toBe('x'.repeat(9))
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(cut)).toBe(false)
  })

  it('falls back to a code-point-safe hard cut when the window has no whitespace', () => {
    expect(cutMetaInput('x'.repeat(20), 12)).toBe('x'.repeat(12))
  })

  it('drops a partial entity left by a hard cut', () => {
    expect(cutMetaInput('&nbsp;'.repeat(30), 100)).toBe('&nbsp;'.repeat(16))
    expect(cutMetaInput('&#8212;'.repeat(30), 100)).toBe('&#8212;'.repeat(14))
  })

  it('only backs off to whitespace near the bound', () => {
    expect(cutMetaInput(`a ${'x'.repeat(200)}`, 100)).toBe(`a ${'x'.repeat(98)}`)
  })

  it('returns an empty string for a non-positive bound', () => {
    expect(cutMetaInput('abcdef', 0)).toBe('')
    expect(cutMetaInput('abcdef', -2)).toBe('')
  })
})

describe('keywordsSchema', () => {
  it('defaults to []', () => {
    const r = keywordsSchema.safeParse(undefined)
    expect(r.success).toBe(true)
    if (r.success) expect(r.data).toEqual([])
  })

  it('accepts up to 10 keywords', () => {
    expect(keywordsSchema.safeParse(['a', 'b', 'c']).success).toBe(true)
    expect(keywordsSchema.safeParse(Array(10).fill('kw')).success).toBe(true)
  })

  it('rejects more than 10 keywords', () => {
    expect(keywordsSchema.safeParse(Array(11).fill('kw')).success).toBe(false)
  })

  it('rejects keyword over 50 chars', () => {
    expect(keywordsSchema.safeParse(['a'.repeat(51)]).success).toBe(false)
  })
})

describe('dateSchema', () => {
  it('accepts YYYY-MM-DD strings', () => {
    expect(dateSchema.safeParse('2026-01-15').success).toBe(true)
  })

  it('accepts Date objects', () => {
    expect(dateSchema.safeParse(new Date()).success).toBe(true)
  })

  it('rejects malformed date strings', () => {
    expect(dateSchema.safeParse('15-01-2026').success).toBe(false)
    expect(dateSchema.safeParse('not-a-date').success).toBe(false)
  })
})

describe('datetimeSchema', () => {
  it('accepts ISO datetime', () => {
    expect(datetimeSchema.safeParse('2026-01-15T12:00:00Z').success).toBe(true)
  })

  it('accepts Date object', () => {
    expect(datetimeSchema.safeParse(new Date()).success).toBe(true)
  })

  it('rejects malformed strings', () => {
    expect(datetimeSchema.safeParse('not-a-datetime').success).toBe(false)
  })
})

describe('PostStatusSchema / ContentTypeSchema', () => {
  it('accepts known PostStatus values', () => {
    expect(PostStatusSchema.safeParse('PUBLISHED').success).toBe(true)
    expect(PostStatusSchema.safeParse('DRAFT').success).toBe(true)
  })

  it('rejects unknown PostStatus', () => {
    expect(PostStatusSchema.safeParse('NOT_A_STATUS').success).toBe(false)
  })

  it('accepts known ContentType values', () => {
    expect(ContentTypeSchema.safeParse('MARKDOWN').success).toBe(true)
  })

  it('rejects unknown ContentType', () => {
    expect(ContentTypeSchema.safeParse('PDF').success).toBe(false)
  })
})

// ============================================================================
// contactFormSchema
// ============================================================================

describe('contactFormSchema', () => {
  const valid = {
    name: 'Jane Doe',
    email: 'jane@example.com',
    message: 'Hello, I would like to discuss a project.',
  }

  it('accepts a minimal valid submission', () => {
    expect(contactFormSchema.safeParse(valid).success).toBe(true)
  })

  it('rejects name shorter than 2 chars', () => {
    expect(contactFormSchema.safeParse({ ...valid, name: 'A' }).success).toBe(false)
  })

  it('rejects name over 50 chars', () => {
    expect(contactFormSchema.safeParse({ ...valid, name: 'a'.repeat(51) }).success).toBe(false)
  })

  it('rejects message shorter than 10 chars', () => {
    expect(contactFormSchema.safeParse({ ...valid, message: 'short' }).success).toBe(false)
  })

  // min runs after trim: whitespace never satisfies a minimum and never reaches the
  // email or contact_submissions as an empty string.
  it.each([
    ['name', '   ', 'Name must be at least'],
    ['name', '  a  ', 'Name must be at least'],
    ['message', ' '.repeat(10), 'Message must be at least'],
    ['message', '\r\n'.repeat(6), 'Message must be at least'],
    ['message', `  ${'a'.repeat(9)}  `, 'Message must be at least'],
    ['subject', '   ', 'Subject must be at least'],
  ] as const)('%s %j fails the minimum after trimming', (field, value, text) => {
    const res = contactFormSchema.safeParse({ ...valid, [field]: value })
    expectFailureWithIssue(res, text)
  })

  // Native minLength counts UTF-16 units on the raw value; the schema counts code points
  // after trim. The native check may be looser, never stricter.
  it('rejects one emoji as a name and five as a message, though each meets native minLength', () => {
    expect('😀'.length).toBeGreaterThanOrEqual(CONTACT_MINIMUMS.name)
    expect('😀'.repeat(5).length).toBeGreaterThanOrEqual(CONTACT_MINIMUMS.message)
    const name = contactFormSchema.safeParse({ ...valid, name: '😀' })
    const message = contactFormSchema.safeParse({ ...valid, message: '😀'.repeat(5) })
    expect(name.success).toBe(false)
    expect(message.success).toBe(false)
    expect(contactFormSchema.safeParse({ ...valid, name: '😀😀' }).success).toBe(true)
  })

  it.each([
    ['name', CONTACT_MINIMUMS.name],
    ['message', CONTACT_MINIMUMS.message],
  ] as const)('native minLength never blocks a %s the schema accepts', (field, min) => {
    const samples = [
      'a',
      'ab',
      ' a',
      'é',
      'e\u0301',
      '😀',
      '😀😀',
      '  ab  ',
      'a'.repeat(min - 1),
      'a'.repeat(min),
      ` ${'a'.repeat(min - 1)}`,
      '😀'.repeat(Math.ceil(min / 2)),
      '😀'.repeat(min),
    ]
    for (const value of samples) {
      // tooShort: what minLength reports for a non-empty value under the minimum.
      const nativeBlocks = value.length > 0 && value.length < min
      const accepted = contactFormSchema.safeParse({ ...valid, [field]: value }).success
      if (nativeBlocks) expect(accepted, JSON.stringify(value)).toBe(false)
    }
  })

  it('trims name and message and accepts them when the trimmed value meets the minimum', () => {
    const res = contactFormSchema.safeParse({
      ...valid,
      name: '  Jo  ',
      message: `  ${'a'.repeat(10)}  `,
    })
    expect(res.success).toBe(true)
    if (res.success) {
      expect(res.data.name).toBe('Jo')
      expect(res.data.message).toBe('a'.repeat(10))
    }
  })

  it('rejects message over CONTACT_LIMITS.message chars', () => {
    expect(
      contactFormSchema.safeParse({ ...valid, message: 'a'.repeat(CONTACT_LIMITS.message + 1) })
        .success
    ).toBe(false)
  })

  it('exposes the limits and minimums as the single source', () => {
    expect(CONTACT_LIMITS).toEqual({
      name: 50,
      email: 254,
      company: 100,
      phone: 20,
      subject: 100,
      message: 1000,
    })
    expect(CONTACT_MINIMUMS).toEqual({ name: 2, subject: 1, message: 10 })
  })

  it('normalizeNewlines and contactMessageLength collapse CRLF/CR to LF', () => {
    expect(normalizeNewlines('a\r\nb\rc\nd')).toBe('a\nb\nc\nd')
    expect(contactMessageLength('a\r\nb')).toBe(3)
    expect(contactMessageLength('')).toBe(0)
  })

  it.each([
    ['name', 'cannot exceed'],
    ['company', 'cannot exceed'],
    ['phone', 'cannot exceed'],
    ['subject', 'must not exceed'],
    ['message', 'cannot exceed'],
  ] as const)('%s: exactly the limit passes, limit + 1 fails on the max rule', (field, text) => {
    const fill = (n: number) => (field === 'phone' ? '1'.repeat(n) : 'a'.repeat(n))
    const limit = CONTACT_LIMITS[field]
    expect(contactFormSchema.safeParse({ ...valid, [field]: fill(limit) }).success).toBe(true)
    const res = contactFormSchema.safeParse({ ...valid, [field]: fill(limit + 1) })
    expectFailureWithIssue(res, text)
  })

  it('rejects email over CONTACT_LIMITS.email on both schemas', () => {
    const long = `${'a'.repeat(CONTACT_LIMITS.email - 10)}@example.com`
    const a = contactFormSchema.safeParse({ ...valid, email: long })
    const b = emailSchema.safeParse(long)
    expect(a.success).toBe(false)
    expect(b.success).toBe(false)
    if (!a.success)
      expect(a.error.issues.map((i) => i.message)).toContain('Email address is too long')
    if (!b.success)
      expect(b.error.issues.map((i) => i.message)).toContain('Email address is too long')
  })

  it('accepts a message that is over the limit only because of CRLF, normalised to LF', () => {
    const raw = `${'a'.repeat(500)}\r\n${'a'.repeat(499)}`
    expect(raw.length).toBe(1001)
    const res = contactFormSchema.safeParse({ ...valid, message: raw })
    expect(res.success).toBe(true)
    if (res.success) {
      expect(res.data.message.length).toBe(1000)
      expect(res.data.message).not.toContain('\r')
    }
  })

  it('still counts leading whitespace toward the message limit', () => {
    expect(
      contactFormSchema.safeParse({ ...valid, message: ` ${'a'.repeat(CONTACT_LIMITS.message)}` })
        .success
    ).toBe(false)
  })

  it('rejects malformed email', () => {
    expect(contactFormSchema.safeParse({ ...valid, email: 'nope' }).success).toBe(false)
  })

  it('accepts optional company and phone as empty strings', () => {
    expect(contactFormSchema.safeParse({ ...valid, company: '', phone: '' }).success).toBe(true)
  })

  it('accepts honeypot field (used for spam detection)', () => {
    expect(contactFormSchema.safeParse({ ...valid, honeypot: 'bot' }).success).toBe(true)
  })

  it('rejects unknown fields (.strict mode)', () => {
    expect(contactFormSchema.safeParse({ ...valid, evil: 'payload' }).success).toBe(false)
  })

  it('rejects phone with letters', () => {
    expect(contactFormSchema.safeParse({ ...valid, phone: 'abc' }).success).toBe(false)
  })
})

// ============================================================================
// createBlogPostSchema
// ============================================================================

describe('createBlogPostSchema', () => {
  const valid = {
    title: 'Test post',
    content: 'Some content',
    authorId: validCuid,
  }

  it('accepts a minimal valid post', () => {
    const r = createBlogPostSchema.safeParse(valid)
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.contentType).toBe('MARKDOWN')
      expect(r.data.status).toBe('DRAFT')
    }
  })

  it('rejects missing title', () => {
    const { title: _t, ...rest } = valid
    void _t
    expect(createBlogPostSchema.safeParse(rest).success).toBe(false)
  })

  it('rejects empty title', () => {
    expect(createBlogPostSchema.safeParse({ ...valid, title: '' }).success).toBe(false)
  })

  it('rejects title over 200 chars', () => {
    expect(createBlogPostSchema.safeParse({ ...valid, title: 'a'.repeat(201) }).success).toBe(false)
  })

  it('rejects empty content', () => {
    expect(createBlogPostSchema.safeParse({ ...valid, content: '' }).success).toBe(false)
  })

  it('rejects content over 100k chars', () => {
    expect(createBlogPostSchema.safeParse({ ...valid, content: 'a'.repeat(100_001) }).success).toBe(
      false
    )
  })

  it('rejects invalid cuid for authorId', () => {
    expect(createBlogPostSchema.safeParse({ ...valid, authorId: 'not-a-cuid' }).success).toBe(false)
  })

  it('rejects unknown fields (.strict mode)', () => {
    expect(createBlogPostSchema.safeParse({ ...valid, isAdmin: true }).success).toBe(false)
  })

  it('rejects more than 10 tagIds', () => {
    expect(
      createBlogPostSchema.safeParse({
        ...valid,
        tagIds: Array.from({ length: 11 }, () => validCuid),
      }).success
    ).toBe(false)
  })
})

// ============================================================================
// projectFilterSchema
// ============================================================================

describe('projectFilterSchema', () => {
  it('accepts an empty object', () => {
    expect(projectFilterSchema.safeParse({}).success).toBe(true)
  })

  it('accepts all known fields', () => {
    expect(
      projectFilterSchema.safeParse({
        category: 'analytics',
        technology: 'react',
        featured: true,
        search: 'foo',
        tags: ['a', 'b'],
      }).success
    ).toBe(true)
  })

  it('rejects unknown fields (.strict mode)', () => {
    expect(projectFilterSchema.safeParse({ rogue: 'bad' }).success).toBe(false)
  })

  it('rejects search over 200 chars', () => {
    expect(projectFilterSchema.safeParse({ search: 'a'.repeat(201) }).success).toBe(false)
  })
})

// ============================================================================
// viewTrackingSchema
// ============================================================================

describe('viewTrackingSchema', () => {
  it('accepts a project view', () => {
    expect(viewTrackingSchema.safeParse({ type: 'project', slug: 'my-proj' }).success).toBe(true)
  })

  it('accepts a blog view with optional fields', () => {
    expect(
      viewTrackingSchema.safeParse({
        type: 'blog',
        slug: 'my-post',
        readingTime: 120,
        scrollDepth: 75,
      }).success
    ).toBe(true)
  })

  it('rejects unknown type', () => {
    expect(viewTrackingSchema.safeParse({ type: 'video', slug: 'x' }).success).toBe(false)
  })

  it('rejects scrollDepth over 100', () => {
    expect(
      viewTrackingSchema.safeParse({ type: 'blog', slug: 'x', scrollDepth: 101 }).success
    ).toBe(false)
  })

  it('rejects unknown fields (.strict mode)', () => {
    expect(viewTrackingSchema.safeParse({ type: 'blog', slug: 'x', evil: true }).success).toBe(
      false
    )
  })

  // Referrer is informational, not a security boundary. The field accepts
  // any string up to 2048 chars — including the empty-string default for
  // direct navigation and non-http(s) schemes Chrome uses on Android
  // (android-app://, intent://, chrome-extension://, etc.) — because the
  // value is stored for aggregation and never rendered as an href.
  it('accepts empty-string referrer (document.referrer default)', () => {
    expect(viewTrackingSchema.safeParse({ type: 'blog', slug: 'x', referrer: '' }).success).toBe(
      true
    )
  })

  it('accepts non-http(s) referrer schemes (Android app, browser extension)', () => {
    expect(
      viewTrackingSchema.safeParse({
        type: 'blog',
        slug: 'x',
        referrer: 'android-app://com.google.android.googlequicksearchbox/',
      }).success
    ).toBe(true)
    expect(
      viewTrackingSchema.safeParse({
        type: 'blog',
        slug: 'x',
        referrer: 'chrome-extension://abcdefghijklmnop/popup.html',
      }).success
    ).toBe(true)
  })

  it('rejects referrer over 2048 chars (DoS cap)', () => {
    expect(
      viewTrackingSchema.safeParse({ type: 'blog', slug: 'x', referrer: 'a'.repeat(2049) }).success
    ).toBe(false)
  })
})

// ============================================================================
// paginationSchema
// ============================================================================

describe('paginationSchema', () => {
  it('applies defaults when fields absent', () => {
    const r = paginationSchema.safeParse({})
    expect(r.success).toBe(true)
    if (r.success) expect(r.data).toEqual({ page: 1, limit: 10 })
  })

  it('coerces string values from URL params', () => {
    const r = paginationSchema.safeParse({ page: '5', limit: '25' })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.page).toBe(5)
  })

  it('rejects limit > 100', () => {
    expect(paginationSchema.safeParse({ limit: 101 }).success).toBe(false)
  })

  it('rejects page < 1', () => {
    expect(paginationSchema.safeParse({ page: 0 }).success).toBe(false)
  })

  it('does NOT reject extra unknown fields (not strict)', () => {
    expect(paginationSchema.safeParse({ utm_source: 'twitter' }).success).toBe(true)
  })
})

// ============================================================================
// Response wrapper schemas
// ============================================================================

describe('apiResponseSchema', () => {
  const wrapped = apiResponseSchema(z.object({ id: z.string() }))

  it('accepts a valid wrapped success', () => {
    expect(wrapped.safeParse({ success: true, data: { id: 'x' } }).success).toBe(true)
  })

  it('rejects when data fails inner schema', () => {
    expect(wrapped.safeParse({ success: true, data: { id: 123 } }).success).toBe(false)
  })

  it('rejects missing success', () => {
    expect(wrapped.safeParse({ data: { id: 'x' } }).success).toBe(false)
  })
})

describe('paginatedResponseSchema', () => {
  const wrapped = paginatedResponseSchema(z.object({ id: z.string() }))

  it('accepts a valid paginated response', () => {
    expect(
      wrapped.safeParse({
        success: true,
        data: [{ id: 'a' }],
        pagination: {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          hasNext: false,
          hasPrev: false,
        },
      }).success
    ).toBe(true)
  })

  it('rejects missing pagination', () => {
    expect(wrapped.safeParse({ success: true, data: [] }).success).toBe(false)
  })
})

// ============================================================================
// ValidationError + validate + safeValidate
// ============================================================================

describe('ValidationError.fromZodError', () => {
  it('flattens issues into details record keyed by path', () => {
    const schema = z.object({ name: z.string().min(2), age: z.number() })
    const result = schema.safeParse({ name: 'A', age: 'oops' })
    expect(result.success).toBe(false)
    if (!result.success) {
      const ve = ValidationError.fromZodError(result.error)
      expect(ve).toBeInstanceOf(ValidationError)
      expect(ve.message).toBe('Validation failed')
      expect(ve.details?.name?.length).toBeGreaterThan(0)
      expect(ve.details?.age?.length).toBeGreaterThan(0)
    }
  })

  it('keys top-level issues as "root"', () => {
    const schema = z.string()
    const result = schema.safeParse(123)
    expect(result.success).toBe(false)
    if (!result.success) {
      const ve = ValidationError.fromZodError(result.error)
      expect(ve.details?.root?.length).toBeGreaterThan(0)
    }
  })
})

describe('validate', () => {
  it('returns parsed data on success', () => {
    const r = validate(z.string(), 'ok')
    expect(r).toBe('ok')
  })

  it('throws ValidationError on failure', () => {
    expect(() => validate(z.string(), 123)).toThrow(ValidationError)
  })
})

describe('safeValidate', () => {
  it('returns success result with data', () => {
    const r = safeValidate(z.string(), 'ok')
    expect(r).toEqual({ success: true, data: 'ok' })
  })

  it('returns failure result with ZodError', () => {
    const r = safeValidate(z.string(), 123)
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(r.error).toBeInstanceOf(z.ZodError)
    }
  })
})

const F1_META =
  'I spent six years in the Texas Army National Guard as an Information Technology Specialist, including a deployment to Iraq. I learned quickly that when equ...'
const F2_META =
  'I spent six years in the Texas Army National Guard as an Information Technology Specialist. That service included a deployment to Iraq. In the military, am...'
const F3_META =
  'I spent six years as an IT Specialist in the Texas Army National Guard, including a deployment to Iraq. Soldiers don’t have the luxury of guessing. If your...'
const C_META =
  'Seven ways CRM pipeline data drifts from reality, the reports that catch each one, and the systems, metrics and weekly inspection that keep pipeline accurate.'

describe('blog metaDescription accepts a bio opener (the routes normalize it)', () => {
  const base = {
    title: 'Hello World',
    content: 'This is content with at least one word.',
    authorId: 'cm1234567890abcdefghijklm',
  }
  const OPENER = 'I served in the National Guard for six years before moving into RevOps.'

  it.each([
    F1_META,
    F2_META,
    F3_META,
    `**${OPENER}**`,
    `&#73; spent six years in the Army National Guard and more`,
    C_META,
    '',
    null,
    undefined,
  ])('create and update accept %j', (metaDescription) => {
    for (const result of [
      createBlogPostSchema.safeParse({ ...base, metaDescription }),
      updateBlogPostSchema.safeParse({ metaDescription }),
    ]) {
      expect(result.success).toBe(true)
    }
  })

  it.each([161, 1000, 5000, 100_001])(
    'accepts a %i-character meta on every schema (never rejected)',
    (length) => {
      const meta = 'x'.repeat(length)
      const expected = 'x'.repeat(Math.min(length, 100_000))
      const results = [
        createBlogPostSchema.safeParse({ ...base, metaDescription: meta }),
        updateBlogPostSchema.safeParse({ metaDescription: meta }),
        createTagSchema.safeParse({ name: 'Tag', metaDescription: meta }),
        createCategorySchema.safeParse({ name: 'Cat', metaDescription: meta }),
      ]
      for (const result of results) {
        expect(result.success).toBe(true)
        if (result.success) {
          expect((result.data as { metaDescription?: string | null }).metaDescription).toBe(
            expected
          )
        }
      }
    }
  )

  it('still turns an empty meta into null', () => {
    const result = createTagSchema.safeParse({ name: 'Tag', metaDescription: '' })
    expect(result.success && result.data.metaDescription).toBeNull()
  })
})

describe('W3: SEO and descriptive text is normalized, never rejected', () => {
  const base = { title: 'Test post', content: 'Some content', authorId: validCuid }
  const long = 'x'.repeat(5000)
  const keywords = [...Array.from({ length: 14 }, (_, i) => `kw${i}`), 'k'.repeat(70)]
  const textFields = [
    'excerpt',
    'ogTitle',
    'ogDescription',
    'twitterTitle',
    'twitterDescription',
    'featuredImageAlt',
  ] as const
  const overLong = Object.fromEntries(textFields.map((f) => [f, long]))

  it('accepts over-long text and keywords on create and update', () => {
    expect(createBlogPostSchema.safeParse({ ...base, ...overLong, keywords }).success).toBe(true)
    const upd = updateBlogPostSchema.safeParse({ ...overLong, keywords })
    expect(upd.success).toBe(true)
    if (upd.success) expect(upd.data.keywords).toHaveLength(10)
  })

  it('fits a huge keyword list instead of rejecting it', () => {
    const huge = 'k'.repeat(200_000)
    const many = ['first', ...Array<string>(50_000).fill(huge)]
    const upd = updateBlogPostSchema.safeParse({ keywords: many })
    expect(upd.success).toBe(true)
    if (upd.success) {
      expect(upd.data.keywords).toHaveLength(10)
      expect(upd.data.keywords?.[0]).toBe('first')
      expect(upd.data.keywords?.[1]).toBe('k'.repeat(50))
    }
  })

  it('still rejects a non-string keyword', () => {
    expect(updateBlogPostSchema.safeParse({ keywords: ['ok', 5] }).success).toBe(false)
  })

  it('accepts over-long tag and category descriptions and keywords', () => {
    expect(createTagSchema.safeParse({ name: 'Tag', description: long }).success).toBe(true)
    const cat = createCategorySchema.safeParse({ name: 'Cat', description: long, keywords })
    expect(cat.success).toBe(true)
    if (cat.success) expect(cat.data.keywords.length).toBeLessThanOrEqual(10)
  })

  it('still rejects identity and invalid input', () => {
    expect(createBlogPostSchema.safeParse({ ...base, title: 'a'.repeat(201) }).success).toBe(false)
    expect(createTagSchema.safeParse({ name: 'a'.repeat(61) }).success).toBe(false)
    expect(createCategorySchema.safeParse({ name: 'a'.repeat(61) }).success).toBe(false)
    expect(createCategorySchema.safeParse({ name: 'Cat', icon: 'a'.repeat(51) }).success).toBe(
      false
    )
    expect(createBlogPostSchema.safeParse({ ...base, rogue: 1 }).success).toBe(false)
    expect(createBlogPostSchema.safeParse({ ...base, keywords: [1] }).success).toBe(false)
  })
})
