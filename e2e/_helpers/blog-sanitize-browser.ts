/**
 * Browser entry for e2e/blog-sanitize-parity.spec.ts: the client blog sanitizer
 * (src/lib/blog-sanitize.ts, DOMPurify) over the page's own window, exposed as
 * `window.__blogSanitize`. The spec bundles it with `bun build` and injects it.
 */
import { type BlogSanitizeMode, createBlogPurifier, sanitizeBlogHtml } from '../../src/lib/blog-sanitize'

declare global {
  interface Window {
    __blogSanitize?: (html: string, mode: BlogSanitizeMode) => string
  }
}

const purifier = createBlogPurifier(window)
window.__blogSanitize = (html, mode) => sanitizeBlogHtml(purifier, html, mode)
