'use client'

import type { ImageProps } from 'next/image'
import { ImageWithFallback } from '@/components/ui/image-with-fallback'
import { coverForPost, ogPostUrl } from '@/lib/blog-cover-url'

interface BlogFeaturedImageProps extends Omit<ImageProps, 'src' | 'onError'> {
  src: string
  /**
   * Post slug: the only thing the generated card is keyed by. The `/api/og` route
   * reads the post's own title and category from the database (D-06), so no request
   * text is ever drawn.
   */
  postSlug: string
  /**
   * `card` selects the large-type 16:10 cover built for /blog card thumbnails; the
   * default is the 1200x630 share card.
   */
  fallbackVariant?: 'card'
}

/**
 * Blog-flavoured wrapper over `<ImageWithFallback>`. The fallback (primary src
 * 404s, Unsplash yanks the photo, CDN burp) is the post's key-only card. A stored
 * `/api/og` cover, which the pipeline writes when its photo pool runs out, is
 * mapped to the same card at read time (D-08), with this surface's variant.
 */
export function BlogFeaturedImage({
  postSlug,
  fallbackVariant,
  alt,
  src,
  ...rest
}: BlogFeaturedImageProps) {
  return (
    <ImageWithFallback
      {...rest}
      src={coverForPost(src, postSlug, fallbackVariant)}
      alt={alt}
      fallbackSrc={ogPostUrl(postSlug, fallbackVariant)}
    />
  )
}
