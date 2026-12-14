import { resolveExcerpt } from '@/lib/blog-excerpt'
import { displayPostTitle } from '@/lib/brand'
import { createContextLogger } from '@/lib/logger'
import { getRelatedPostRows } from '@/lib/related-posts-query'
import { Card } from '@/components/ui/card'
import { CardLink, STRETCHED_CARD } from '@/components/ui/card-link'
import { InlineMarkdown } from '@/components/blog/inline-markdown'
import { cn } from '@/lib/utils'

const logger = createContextLogger('RelatedPosts')

interface RelatedPostsProps {
  currentId: string
  categoryId?: string | null
  tagIds: readonly string[]
  limit?: number
}

export async function RelatedPosts({
  currentId,
  categoryId,
  tagIds,
  limit = 3,
}: RelatedPostsProps) {
  const safeLimit = Math.min(limit, 3)

  let rows: Awaited<ReturnType<typeof getRelatedPostRows>>
  try {
    rows = await getRelatedPostRows({ currentId, categoryId, tagIds, limit: safeLimit })
  } catch (error) {
    logger.error(
      'RelatedPosts DB query failed; rendering nothing',
      error instanceof Error ? error : new Error(String(error)),
      { currentId }
    )
    return null
  }

  const related = rows.map((p) => ({
    slug: p.slug,
    // A stored brand suffix never shows on a visible title.
    title: displayPostTitle(p.title),
    excerpt: resolveExcerpt({ excerpt: p.excerpt, content: p.contentHead }) || null,
  }))

  if (related.length === 0) return null

  return (
    <aside className="mt-0 border-t border-border pt-10" aria-labelledby="related-posts-heading">
      <h2 id="related-posts-heading" className="mb-6">
        Related reading
      </h2>
      <div className="grid items-stretch gap-6 md:grid-cols-3">
        {related.map((post) => (
          <Card
            key={post.slug}
            asChild
            lift
            padding="md"
            className={cn(STRETCHED_CARD, 'flex h-full flex-col')}
          >
            <article>
              <h3 className="mb-2 transition-colors">
                <CardLink
                  data-track="Post Click"
                  data-track-location="blog-related"
                  href={`/blog/${post.slug}`}
                >
                  <InlineMarkdown value={post.title} />
                </CardLink>
              </h3>
              {post.excerpt && <p className="line-clamp-2">{post.excerpt}</p>}
            </article>
          </Card>
        ))}
      </div>
    </aside>
  )
}
