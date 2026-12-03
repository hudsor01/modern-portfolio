/**
 * The six Postgres enum value lists, in database order. The single source for the
 * Drizzle pgEnums (src/db/schema.ts) and the Zod enum schemas (src/lib/schemas.ts).
 * Dependency-free on purpose: client code imports src/lib/schemas.ts, and this module
 * must never pull Drizzle into a client bundle. It imports nothing.
 */

export const POST_STATUS_VALUES = [
  'DRAFT',
  'REVIEW',
  'SCHEDULED',
  'PUBLISHED',
  'ARCHIVED',
  'DELETED',
] as const

export const CONTENT_TYPE_VALUES = ['MARKDOWN', 'HTML', 'RICH_TEXT'] as const

export const INTERACTION_TYPE_VALUES = [
  'LIKE',
  'SHARE',
  'COMMENT',
  'BOOKMARK',
  'SUBSCRIBE',
  'DOWNLOAD',
] as const

export const SUBMISSION_STATUS_VALUES = [
  'NEW',
  'READ',
  'IN_PROGRESS',
  'RESPONDED',
  'ARCHIVED',
  'SPAM',
] as const

export const SECURITY_EVENT_TYPE_VALUES = [
  'RATE_LIMIT_EXCEEDED',
  'CSRF_VALIDATION_FAILED',
  'INVALID_INPUT',
  'SUSPICIOUS_ACTIVITY',
  'BOT_DETECTED',
  'BRUTE_FORCE_ATTEMPT',
  'BLOCKED_REQUEST',
  'AUTH_FAILURE',
  'SQL_INJECTION_ATTEMPT',
  'XSS_ATTEMPT',
  'UNAUTHORIZED_ACCESS',
] as const

export const SECURITY_SEVERITY_VALUES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const
