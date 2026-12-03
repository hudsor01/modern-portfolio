import type { vi } from 'vitest'

// Factory bodies for the `vi.mock(...)` calls the blog page tests (post page, category page, blog
// index) repeat. The `vi.mock` call and its path stay in each test file (hoisted per file); the
// file passes `async () => (await import('@/lib/__tests__/_shared/blog-page-mocks')).notFoundModule()`
// and so on. This module imports nothing from src, so a mock factory can load it without a cycle.

// `next/navigation` where `notFound()` throws like the real one does.
export function notFoundModule() {
  return {
    notFound: () => {
      throw new Error('NEXT_NOT_FOUND')
    },
  }
}

// A `db.query.<table>` whose reads are the given mocks.
export function dbQueryModule(table: string, reads: Record<string, ReturnType<typeof vi.fn>>) {
  return { db: { query: { [table]: reads } } }
}

// A module of components that render nothing, one export per name.
export function nullComponents(...names: string[]) {
  return Object.fromEntries(names.map((name) => [name, () => null]))
}
