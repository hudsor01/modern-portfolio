/**
 * Site origin used in SEO surfaces: canonical URLs, OG cards, JSON-LD
 * `image`/`url`, sitemap entries. Hardcoded to the production origin
 * because Search Console expects the production URL in `<link
 * rel="canonical">` even on preview deploys — varying by environment
 * would break the canonical contract.
 *
 * This module is deliberately a leaf — pure URL primitives with NO
 * schema or validation imports. The composed validate-then-build
 * helper (`safeFeaturedImageUrl`) lives in
 * `src/lib/featured-image-url.ts` so adding it never inverts the
 * dependency layering or drags `zod`/schemas into any new client
 * surface that just needs `SITE_ORIGIN`/`canonicalUrl()`.
 */
import type { OgPageKey } from '@/data/og-pages'
import { ogPostUrl } from '@/lib/blog-cover-url'

export const SITE_ORIGIN = 'https://richardwhudsonjr.com'

/**
 * Coerce a value into an absolute URL rooted at `SITE_ORIGIN`. Idempotent:
 * already-absolute `http://` or `https://` URLs pass through unchanged.
 *
 * Pinned to prod (`SITE_ORIGIN`) by design — it never reads
 * `NEXT_PUBLIC_SITE_URL` or `window.location`.
 *
 * Use this anywhere a value of mixed provenance (DB field, function
 * argument) is rendered into JSON-LD, OG `url`, sitemap `<loc>`, or
 * `<link rel="canonical">`. Without it, naked template-literal
 * interpolation (``${SITE_ORIGIN}${url}``) produces double-prefix bugs
 * the moment the value source switches from relative path to absolute
 * URL — exactly what produced the `https://richardwhudsonjr.comhttps://images.unsplash.com/...`
 * regression in BlogPosting structured data.
 */
export function canonicalUrl(pathOrUrl: string): string {
  return /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : `${SITE_ORIGIN}${pathOrUrl}`
}

/**
 * Canonical OG/Twitter card dimensions. Single source for the `width`/`height`
 * declared in every page's `openGraph.images[]` and the `/api/og` ImageResponse,
 * so resizing the card can never leave the declared metadata lying about the
 * served image.
 */
export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const

/**
 * Build the absolute URL for a dynamic OG card from a key only (D-06): a static
 * page registry key, a catalog project slug or a blog post slug. `/api/og` draws
 * text it owns for that key, so a caller can never ask it to render free text.
 */
export function ogImageUrl(
  key: { page: OgPageKey } | { project: string } | { post: string }
): string {
  if ('post' in key) return canonicalUrl(ogPostUrl(key.post))
  return canonicalUrl(`/api/og?${new URLSearchParams(key).toString()}`)
}
