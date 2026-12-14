import { vi } from 'vitest'
import type { Mock } from 'vitest'

// Factory bodies for the `vi.mock(...)` calls every API route test repeats. The `vi.mock` call and
// its path stay in each test file (hoisted per file); the file passes
// `async () => (await import('@/lib/__tests__/_shared/api-mocks')).csrfModule()` and so on.
// This module imports nothing from src, so a mock factory can load it without a cycle.

function quietLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}

// `@/lib/logger`: the `logger` singleton plus `createContextLogger`, both silent. Every context
// logger is the singleton, so a test can import `logger` and assert on what the route logged.
export function contextLoggerModule() {
  const logger = quietLogger()
  return { logger, createContextLogger: () => logger }
}

// `@/lib/api-rate-limit`: never limits unless a test overrides the mock.
export function rateLimitModule() {
  return {
    checkRateLimitOrRespond: vi.fn(() => null),
    RateLimitPresets: { read: {}, write: {}, sensitive: {} },
  }
}

// `@/lib/api-csrf`: the CSRF guard passes unless a test overrides the mock.
export function csrfModule() {
  return { validateCSRFOrRespond: vi.fn(async () => null) }
}

// `@/lib/api-admin-auth`: `isAdminRequest` answers `admin` unless a test overrides the mock.
export function adminAuthModule(admin: boolean) {
  return { isAdminRequest: vi.fn(() => admin) }
}

// `@/lib/blog-counts`: the recompute succeeds unless a test overrides the mock.
export function blogCountsModule() {
  return { recomputeTaxonomyCounts: vi.fn(async () => true) }
}

// The `then`/`catch` pair of a Drizzle query builder, which is awaitable as well as chainable.
// `read` supplies the promise each time the builder is awaited.
export function thenableFrom(read: () => Promise<unknown>) {
  return {
    then: (...a: Parameters<Promise<unknown>['then']>) => read().then(...a),
    catch: (...a: Parameters<Promise<unknown>['catch']>) => read().catch(...a),
  }
}

// `@/lib/db` for routes and components that only read `db.query.blogPosts.findMany`.
export function blogPostsFindManyModule(findMany: Mock) {
  return { db: { query: { blogPosts: { findMany } } } }
}
