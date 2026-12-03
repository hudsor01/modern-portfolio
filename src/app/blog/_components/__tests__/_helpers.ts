import { createElement } from 'react'
import { vi } from 'vitest'

// Factory bodies for the `vi.mock(...)` calls the blog-list tests share. The `vi.mock` call and its
// path stay in each test file (hoisted per file); the file passes
// `async () => (await import('./_helpers')).nuqsModule()` and so on.

// `nuqs` with no query string in the URL and a no-op setter.
export function nuqsModule() {
  return { useQueryState: () => ['', vi.fn()], debounce: () => undefined }
}

// `next/image` as a bare `<img alt="">`.
export function nextImageModule() {
  return { default: () => createElement('img', { alt: '' }) }
}
