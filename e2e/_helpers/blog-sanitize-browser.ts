/**
 * Browser entry for e2e/blog-sanitize-parity.spec.ts: the shared blog sanitizer
 * and the fixtures' checker, bundled by Vite into one IIFE (`BlogSanitize`) that
 * the spec injects into a Chromium page. The same source the app ships, so the
 * browser runs the exact allow-lists and hooks the server runs over jsdom.
 */
export { createBlogPurifier, sanitizeBlogHtml } from '../../src/lib/blog-sanitize'
export { activeContent } from '../../src/lib/__tests__/blog-sanitize-fixtures'
