/**
 * The one builder for post card URLs (`/api/og?post=<slug>`, optionally the 1200x750
 * blog cover `variant=card`). Zero imports on purpose: a `'use client'` component
 * imports it, and the card route resolves the slug server-side (D-06, D-08).
 */
export function ogPostUrl(slug: string, variant?: 'card'): string {
  return `/api/og?${new URLSearchParams({ post: slug, ...(variant ? { variant } : {}) }).toString()}`
}
