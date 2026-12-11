// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { EmailService } from '@/lib/email-service'

const { valuesMock, insertMock, loggerErrorMock, loggerWarnMock, loggerInfoMock } = vi.hoisted(
  () => {
    const valuesMock = vi.fn()
    return {
      valuesMock,
      insertMock: vi.fn(() => ({ values: valuesMock })),
      loggerErrorMock: vi.fn(),
      loggerWarnMock: vi.fn(),
      loggerInfoMock: vi.fn(),
    }
  }
)
vi.mock('@/lib/db', () => ({ db: { insert: insertMock } }))

vi.mock('@/lib/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
  },
  createContextLogger: () => ({
    debug: vi.fn(),
    info: loggerInfoMock,
    warn: loggerWarnMock,
    error: loggerErrorMock,
  }),
}))

const { rateCheckMock } = vi.hoisted(() => ({ rateCheckMock: vi.fn() }))
vi.mock('@/lib/rate-limiter/helpers', () => ({
  checkContactFormRateLimit: rateCheckMock,
}))

const { sendMock } = vi.hoisted(() => ({ sendMock: vi.fn() }))
vi.mock('resend', () => ({
  Resend: class MockResend {
    emails = { send: sendMock }
  },
}))

const { envMock } = vi.hoisted(() => ({
  envMock: {
    RESEND_API_KEY: 're_real_key',
    FROM_EMAIL: 'from@example.com',
    TO_EMAIL: 'to@example.com',
    NODE_ENV: 'production',
  },
}))
vi.mock('@/lib/env-validation', () => ({
  env: envMock,
}))

vi.mock('@/emails/contact-notification', () => ({
  ContactNotificationEmail: () => null,
}))
vi.mock('@/emails/auto-reply', () => ({
  AutoReplyEmail: () => null,
}))

const validData = {
  name: 'Jane Doe',
  email: 'jane@example.com',
  message: 'Hello, I would like to discuss a project opportunity.',
}

// Loads a fresh EmailService (the module is re-imported after vi.resetModules()).
async function loadService() {
  const { EmailService } = await import('@/lib/email-service')
  return new EmailService()
}

async function sendContact(...args: Parameters<EmailService['sendContactEmail']>) {
  return (await loadService()).sendContactEmail(...args)
}

// Queues a successful owner notification followed by a successful auto-reply.
function mockBothSendsOk(contactId: string, replyId: string) {
  sendMock
    .mockResolvedValueOnce({ data: { id: contactId }, error: null })
    .mockResolvedValueOnce({ data: { id: replyId }, error: null })
}

beforeEach(() => {
  rateCheckMock.mockReset()
  sendMock.mockReset()
  rateCheckMock.mockReturnValue({ allowed: true })
  valuesMock.mockReset().mockResolvedValue(undefined)
  insertMock.mockClear()
  loggerErrorMock.mockClear()
  loggerWarnMock.mockClear()
  loggerInfoMock.mockClear()
  // Reset env between tests
  envMock.RESEND_API_KEY = 're_real_key'
  envMock.NODE_ENV = 'production'
})

afterEach(() => {
  vi.resetModules()
})

// Asserts a successful send whose notification id is `contactId`.
function expectDelivered(r: Awaited<ReturnType<typeof sendContact>>, contactId: string) {
  expect(r.success).toBe(true)
  expect(r.data?.contactEmailId).toBe(contactId)
}

describe('EmailService.sendContactEmail — rate limit', () => {
  it('returns failure when rate limit blocks', async () => {
    rateCheckMock.mockReturnValue({
      allowed: false,
      blocked: true,
      retryAfter: 60_000,
    })
    const r = await sendContact(validData)
    expect(r.success).toBe(false)
    expect(r.error).toMatch(/blocked/i)
    expect(r.retryAfter).toBe(60_000)
    expect(sendMock).not.toHaveBeenCalled()
    expect(insertMock).not.toHaveBeenCalled()
  })

  it('returns "Rate limit exceeded" when not blocked but disallowed', async () => {
    rateCheckMock.mockReturnValue({
      allowed: false,
      blocked: false,
      retryAfter: 1_000,
    })
    const r = await sendContact(validData)
    expect(r.success).toBe(false)
    expect(r.error).toBe('Rate limit exceeded')
    expect(insertMock).not.toHaveBeenCalled()
  })
})

describe('EmailService.sendContactEmail — happy path', () => {
  it('sends contact + auto-reply via Resend on success', async () => {
    mockBothSendsOk('contact-1', 'reply-1')
    const r = await sendContact(validData)
    expectDelivered(r, 'contact-1')
    expect(r.data?.autoReplyEmailId).toBe('reply-1')
    expect(sendMock).toHaveBeenCalledTimes(2)
  })

  it('still succeeds when auto-reply fails (non-critical)', async () => {
    sendMock
      .mockResolvedValueOnce({ data: { id: 'contact-1' }, error: null })
      .mockResolvedValueOnce({ data: null, error: 'auto-reply failed' })
    const r = await sendContact(validData)
    expectDelivered(r, 'contact-1')
    expect(r.data?.autoReplyEmailId).toBeUndefined()
  })

  it('skips auto-reply when option is false', async () => {
    sendMock.mockResolvedValueOnce({ data: { id: 'contact-1' }, error: null })
    const r = await sendContact(validData, undefined, { autoReply: false })
    expect(r.success).toBe(true)
    expect(sendMock).toHaveBeenCalledTimes(1)
  })
})

describe('EmailService.sendContactEmail — Resend error', () => {
  it('returns failure when contact email send returns error', async () => {
    sendMock.mockResolvedValueOnce({ data: null, error: 'send failed' })
    const r = await sendContact(validData)
    expect(r.success).toBe(false)
    expect(r.error).toMatch(/Failed to send/i)
  })
})

describe('EmailService.sendContactEmail — validation', () => {
  it('returns validation errors map for invalid input', async () => {
    const r = await sendContact({ name: 'A', email: 'nope', message: 'short' })
    expect(r.success).toBe(false)
    expect(r.error).toBe('Validation error')
    expect(r.validationErrors).toBeDefined()
    expect(Object.keys(r.validationErrors!).length).toBeGreaterThan(0)
    expect(insertMock).not.toHaveBeenCalled()
  })

  // MODERN-PORTFOLIO-12: one malformed email from a visitor became an error issue.
  it('maps each invalid field to its messages and reports nothing to Sentry', async () => {
    const r = await sendContact({ ...validData, email: 'jane@example' })
    expect(r).toEqual({
      success: false,
      error: 'Validation error',
      validationErrors: { email: ['Please enter a valid email address'] },
    })
    expect(sendMock).not.toHaveBeenCalled()
    expect(loggerErrorMock).not.toHaveBeenCalled()
    expect(loggerWarnMock).not.toHaveBeenCalled()
  })

  it('keeps the rate limit ahead of validation', async () => {
    rateCheckMock.mockReturnValue({ allowed: false, blocked: false, retryAfter: 1_000 })
    const r = await sendContact({ name: 'A', email: 'nope', message: 'short' })
    expect(r.error).toBe('Rate limit exceeded')
    expect(r.validationErrors).toBeUndefined()
  })
})

describe('EmailService — mock mode (no API key)', () => {
  it('returns mock IDs in development without RESEND_API_KEY', async () => {
    envMock.RESEND_API_KEY = undefined as unknown as string
    envMock.NODE_ENV = 'development'
    vi.resetModules()
    const r = await sendContact(validData)
    expectDelivered(r, 'mock-contact-id')
    expect(sendMock).not.toHaveBeenCalled()
    expect(insertMock).not.toHaveBeenCalled()
  })

  it('returns failure (not throw) in production without RESEND_API_KEY', async () => {
    envMock.RESEND_API_KEY = undefined as unknown as string
    envMock.NODE_ENV = 'production'
    vi.resetModules()
    const r = await sendContact(validData)
    expect(r.success).toBe(false)
    expect(r.error).toMatch(/not available/i)
    expect(insertMock).not.toHaveBeenCalled()
  })

  it('treats placeholder "mock_api_key_for_development" as missing key', async () => {
    envMock.RESEND_API_KEY = 'mock_api_key_for_development'
    envMock.NODE_ENV = 'development'
    vi.resetModules()
    const r = await sendContact(validData)
    expectDelivered(r, 'mock-contact-id')
  })
})

describe('EmailService.sendContactEmail — storage', () => {
  it('stores a delivered submission once with delivery status', async () => {
    mockBothSendsOk('contact-1', 'reply-1')
    const r = await (await loadService()).sendContactEmail(validData)
    expect(r.success).toBe(true)
    expect(insertMock).toHaveBeenCalledTimes(1)
    expect(valuesMock).toHaveBeenCalledTimes(1)
    expect(valuesMock.mock.calls[0]![0]).toMatchObject({
      name: 'Jane Doe',
      email: 'jane@example.com',
      emailSent: true,
      emailId: 'contact-1',
      emailError: null,
    })
    expect(sendMock).toHaveBeenCalledTimes(2)
  })

  it('still succeeds when the DB insert fails after delivery', async () => {
    valuesMock.mockRejectedValue(new Error('db down'))
    mockBothSendsOk('contact-1', 'reply-1')
    const r = await (await loadService()).sendContactEmail(validData)
    expect(r.success).toBe(true)
    expect(loggerErrorMock).toHaveBeenCalledTimes(1)
    expect(loggerErrorMock.mock.calls[0]![0]).toBe('Failed to store contact submission')
    expect(sendMock).toHaveBeenCalledTimes(2)
  })

  it('still succeeds and stores one row when the auto-reply send rejects', async () => {
    sendMock
      .mockResolvedValueOnce({ data: { id: 'contact-1' }, error: null })
      .mockRejectedValueOnce(new Error('ECONNRESET for jane@example.com'))
    const r = await (await loadService()).sendContactEmail(validData)
    expectDelivered(r, 'contact-1')
    expect(r.data?.autoReplyEmailId).toBeUndefined()
    expect(insertMock).toHaveBeenCalledTimes(1)
    expect(valuesMock.mock.calls[0]![0]).toMatchObject({ emailSent: true, emailId: 'contact-1' })
    expect(sendMock).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(loggerWarnMock.mock.calls)).not.toContain('jane@example.com')
  })

  it('stores emailSent=false on a Resend error object and skips auto-reply', async () => {
    sendMock.mockResolvedValueOnce({ data: null, error: { message: 'boom', name: 'x' } })
    const r = await (await loadService()).sendContactEmail(validData)
    expect(r.success).toBe(false)
    expect(r.error).toMatch(/Failed to send/)
    expect(insertMock).toHaveBeenCalledTimes(1)
    expect(valuesMock.mock.calls[0]![0]).toMatchObject({
      emailSent: false,
      emailId: null,
      emailError: 'x',
    })
    expect(sendMock).toHaveBeenCalledTimes(1)
  })

  it('does not throw when email fails and DB is down', async () => {
    valuesMock.mockRejectedValue(new Error('db down'))
    sendMock.mockResolvedValueOnce({ data: null, error: { message: 'boom' } })
    const r = await (await loadService()).sendContactEmail(validData)
    expect(r.success).toBe(false)
  })

  it('stores a thrown network error as emailError', async () => {
    sendMock.mockRejectedValueOnce(new Error('ECONN'))
    const r = await (await loadService()).sendContactEmail(validData)
    expect(r.success).toBe(false)
    expect(r.error).toBe('Failed to send notification email')
    expect(insertMock).toHaveBeenCalledTimes(1)
    expect(valuesMock.mock.calls[0]![0]).toMatchObject({ emailSent: false, emailError: 'Error' })
  })

  it('stores a string Resend error as an opaque "unknown"', async () => {
    sendMock.mockResolvedValueOnce({ data: null, error: 'send failed to jane@example.com' })
    await (await loadService()).sendContactEmail(validData)
    expect(valuesMock.mock.calls[0]![0]).toMatchObject({ emailError: 'unknown' })
  })

  it('stores empty company and phone as null', async () => {
    sendMock.mockResolvedValueOnce({ data: { id: 'c' }, error: null })
    await (await loadService()).sendContactEmail(
      { ...validData, company: '', phone: '' },
      undefined,
      {
        autoReply: false,
      }
    )
    expect(valuesMock.mock.calls[0]![0]).toMatchObject({ company: null, phone: null })
  })

  it('stores exactly once with autoReply false', async () => {
    sendMock.mockResolvedValueOnce({ data: { id: 'c' }, error: null })
    await (await loadService()).sendContactEmail(validData, undefined, { autoReply: false })
    expect(insertMock).toHaveBeenCalledTimes(1)
  })

  it('never logs Resend error text that echoes the visitor address (WR-04)', async () => {
    const echo = { name: 'validation_error', statusCode: 422, message: `bad ${validData.email}` }
    const service = await loadService()
    // Owner notification returns an echoing error object.
    sendMock.mockResolvedValueOnce({ data: null, error: echo })
    await service.sendContactEmail(validData)
    // Owner notification throws an echoing error.
    sendMock.mockRejectedValueOnce(new Error(`network ${validData.email}`))
    await service.sendContactEmail(validData)
    // Auto-reply returns an echoing error object.
    sendMock
      .mockResolvedValueOnce({ data: { id: 'contact-1' }, error: null })
      .mockResolvedValueOnce({ data: null, error: echo })
    await service.sendContactEmail(validData)

    const logged = JSON.stringify(
      [...loggerErrorMock.mock.calls, ...loggerWarnMock.mock.calls].map((args) =>
        args.map((a: unknown) => (a instanceof Error ? a.message : a))
      )
    )
    expect(loggerErrorMock).toHaveBeenCalled()
    expect(loggerWarnMock).toHaveBeenCalled()
    expect(logged).not.toContain(validData.email)
  })
})

describe('contact submission storage privacy', () => {
  const sample = { ...validData, subject: 'Secret subject' }

  it('binds only id/updatedAt defaults and leaves PII-adjacent columns default', async () => {
    const { buildContactSubmissionRow } = await import('@/lib/email-service')
    const { contactSubmissions } = await import('@/db/schema')
    const { drizzle } = await import('drizzle-orm/pg-proxy')
    const client = drizzle(async () => ({ rows: [] }))
    const q = client
      .insert(contactSubmissions)
      .values(buildContactSubmissionRow(sample, { emailSent: true, emailId: 'x' }))
      .toSQL()
    const cols = q.sql
      .match(/\(([^)]*)\) values/)![1]!
      .split(',')
      .map((c) => c.trim().replace(/"/g, ''))
    const vals = q.sql
      .match(/values \((.*)\)$/)![1]!
      .split(/,\s*(?![^(]*\))/)
      .map((v) => v.trim())
    const at = (c: string) => vals[cols.indexOf(c)]
    for (const c of ['id', 'updatedAt']) {
      expect(at(c)).toMatch(/^\$\d+$/)
      expect(q.params[Number(at(c)!.slice(1)) - 1]).toBeTruthy()
    }
    for (const c of [
      'ipAddress',
      'userAgent',
      'referrer',
      'subject',
      'notes',
      'status',
      'createdAt',
    ]) {
      expect(cols).toContain(c)
      expect(at(c)).toBe('default')
    }
  })

  it('row has exactly the minimal keys', async () => {
    const { buildContactSubmissionRow } = await import('@/lib/email-service')
    expect(Object.keys(buildContactSubmissionRow(sample, { emailSent: true })).sort()).toEqual(
      ['company', 'email', 'emailError', 'emailId', 'emailSent', 'message', 'name', 'phone'].sort()
    )
  })

  it('never logs submission content from a DrizzleQueryError', async () => {
    const { DrizzleQueryError } = await import('drizzle-orm')
    valuesMock.mockRejectedValue(
      new DrizzleQueryError(
        'insert into "contact_submissions" ...',
        ['Jane Doe', 'jane@example.com', 'secret message text'],
        Object.assign(new Error('null value violates'), { code: '23502' })
      )
    )
    mockBothSendsOk('c', 'r')
    await sendContact(validData)
    expect(loggerErrorMock).toHaveBeenCalledTimes(1)
    const args = loggerErrorMock.mock.calls[0]!
    const err = args[1] as Error
    expect(err.message).toContain('23502')
    const dump = args.map((a) => String(a)).join('|') + err.message + (err.stack ?? '')
    for (const pii of ['jane@example.com', 'Jane Doe', 'secret message text']) {
      expect(dump).not.toContain(pii)
    }
    expect(args).toHaveLength(2)
  })

  it('logs the class name for a plain Error', async () => {
    valuesMock.mockRejectedValue(new Error('x jane@example.com'))
    mockBothSendsOk('c', 'r')
    await sendContact(validData)
    expect((loggerErrorMock.mock.calls[0]![1] as Error).message).toBe(
      'contact_submissions insert failed (Error)'
    )
  })

  it('stores name, statusCode and code but never the Resend message', async () => {
    sendMock.mockResolvedValueOnce({
      data: null,
      error: {
        name: 'validation_error',
        statusCode: 422,
        message: 'Invalid `to` field: jane@example.com',
      },
    })
    await sendContact(validData)
    const stored = (valuesMock.mock.calls[0]![0] as { emailError: string }).emailError
    expect(stored).toBe('validation_error 422')
    expect(stored).not.toContain('jane@example.com')
  })

  it('caps the stored error summary at 100 chars', async () => {
    sendMock.mockResolvedValueOnce({ data: null, error: { name: 'a'.repeat(2000) } })
    await sendContact(validData)
    expect((valuesMock.mock.calls[0]![0] as { emailError: string }).emailError).toHaveLength(100)
  })
})

describe('emailService singleton', () => {
  it('module exposes a default singleton instance', async () => {
    const { emailService, EmailService } = await import('@/lib/email-service')
    expect(emailService).toBeInstanceOf(EmailService)
  })
})

describe('EmailService.sendContactEmail — honeypot', () => {
  const botData = { ...validData, honeypot: 'bot-filled' }

  // Info (a breadcrumb), never warn/error: a tripped trap is the defence working,
  // not an incident (MODERN-PORTFOLIO-S).
  function expectNoPii() {
    expect(loggerInfoMock).toHaveBeenCalledTimes(1)
    expect(loggerWarnMock).not.toHaveBeenCalled()
    expect(loggerErrorMock).not.toHaveBeenCalled()
    const args = loggerInfoMock.mock.calls[0] ?? []
    expect(String(args[0])).toContain('honeypot')
    const dump = JSON.stringify(args)
    expect(dump).not.toContain(validData.email)
    expect(dump).not.toContain(validData.name)
    expect(dump).not.toContain(validData.message)
  }

  function expectSilentDiscard(r: unknown, expected: unknown) {
    expect(r).toEqual(expected)
    expect(sendMock).not.toHaveBeenCalled()
    expect(insertMock).not.toHaveBeenCalled()
    expectNoPii()
  }

  it('returns a silent success with no send and no insert when filled', async () => {
    expectSilentDiscard(await sendContact(botData), { success: true })
  })

  it('discards before the mock-mode branch when no API key is set', async () => {
    envMock.RESEND_API_KEY = ''
    expectSilentDiscard(await sendContact(botData), { success: true })
  })

  it('follows the normal send path when the honeypot is empty', async () => {
    mockBothSendsOk('contact-1', 'reply-1')
    const r = await sendContact({ ...validData, honeypot: '' })
    expect(r.success).toBe(true)
    expect(sendMock).toHaveBeenCalledTimes(2)
    expect(insertMock).toHaveBeenCalledTimes(1)
    expect(loggerWarnMock).not.toHaveBeenCalled()
  })

  it('keeps the rate limit first for a filled honeypot', async () => {
    rateCheckMock.mockReturnValue({ allowed: false, blocked: false, retryAfter: 1_000 })
    const r = await sendContact(botData)
    expect(r.success).toBe(false)
    expect(r.error).toBe('Rate limit exceeded')
  })
})
