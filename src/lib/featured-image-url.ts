import { canonicalUrl, ogImageUrl } from '@/lib/absolute-url'
import { featuredImageSchema } from '@/lib/schemas'

interface SafeFeaturedImage {
  url: string
  /**
   * `true` when the returned URL is the post card `/api/og?post=<slug>`
   * (the stored value was null/empty or failed re-validation). Callers
   * use this to decide whether to emit the URL into Google's image
   * sitemap (`<image:loc>`) — fallback cards are placeholders, not
   * indexable per-post imagery, and polluting the image sitemap with
   * /api/og URLs dilutes image-search ranking. Also lets `<img alt>`
   * adapt: when the fallback card is served, the stored alt text
   * describes the absent hero image, not the placeholder card.
   */
  isFallback: boolean
}

/**
 * The fallback card is keyed by the post slug alone (D-06): `/api/og?post=<slug>`
 * draws the post's own title and category from the database, so no request text
 * reaches the card.
 */
interface FallbackOgParams {
  slug: string
}

/**
 * Re-validate a stored `featuredImage` value against `featuredImageSchema`
 * and return either its canonical URL (`isFallback: false`) or a
 * slug-keyed `/api/og?post=<slug>` card (`isFallback: true`).
 * A stored `/api/og?…` cover fails re-validation (the schema rejects a relative value
 * with a query string), so it lands on the post's own card too (D-08).
 *
 * Used by sitemap + BlogPostJsonLd + per-page generateMetadata + any
 * future surface that emits a featured image. Lives in its own module
 * so `absolute-url.ts` stays a pure URL primitive with zero
 * schema/zod dependencies (layering: schemas → featured-image-url →
 * absolute-url, never the reverse).
 *
 * Re-validation is necessary because legacy/Prisma-era rows never
 * went through `featuredImageSchema` on the write path; a bad value
 * (`//evil.com/x`, traversal token, off-allowlist host) would
 * otherwise ship verbatim into JSON-LD `image` and sitemap
 * `<image:loc>` output.
 */
export function safeFeaturedImageUrl(
  stored: string | null | undefined,
  fallback: FallbackOgParams
): SafeFeaturedImage {
  const parsed = stored ? featuredImageSchema.safeParse(stored) : null
  if (parsed?.success && parsed.data) {
    return { url: canonicalUrl(parsed.data), isFallback: false }
  }
  return { url: ogImageUrl({ post: fallback.slug }), isFallback: true }
}
