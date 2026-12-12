import { BlogFeaturedImage } from '@/components/blog/blog-featured-image'

/**
 * The 16:10 cover of a /blog or /blog/category card. The first row (3 columns on desktop)
 * is above the fold and holds the LCP candidate, so those covers are not lazy-loaded.
 */
export function BlogCardCover({
  post,
  index,
}: {
  post: { slug: string; title: string; featuredImage: string }
  index: number
}) {
  return (
    <div className="relative aspect-16/10 overflow-hidden">
      <BlogFeaturedImage
        src={post.featuredImage}
        alt={post.title}
        postSlug={post.slug}
        fallbackVariant="card"
        fill
        loading={index < 3 ? 'eager' : 'lazy'}
        fetchPriority={index === 0 ? 'high' : undefined}
        className="object-cover transition-transform duration-300 ease-out group-hover:scale-105"
        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
      />
    </div>
  )
}
