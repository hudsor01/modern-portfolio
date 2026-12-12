/**
 * The one builder for post card URLs (`/api/og?post=<slug>`, optionally the 1200x750
 * blog cover `variant=card`). Zero imports on purpose: a `'use client'` component
 * imports it, and the card route resolves the slug server-side (D-06, D-08).
 */
export function ogPostUrl(slug: string, variant?: 'card'): string {
  return `/api/og?${new URLSearchParams({ post: slug, ...(variant ? { variant } : {}) }).toString()}`
}

/**
 * Read-time mapping for a stored cover (D-08). The n8n pipeline falls back to a
 * generated `/api/og?title=…&category=…` cover when its photo pool is exhausted; the
 * card route now draws only the post's own DB text, so any stored `/api/og` value
 * (legacy text-keyed or `?post=`) becomes this post's card with the surface's variant.
 * Photos pass through unchanged. No database write.
 */
export function coverForPost(src: string, slug: string, variant?: 'card'): string {
  return src.startsWith('/api/og') ? ogPostUrl(slug, variant) : src
}
