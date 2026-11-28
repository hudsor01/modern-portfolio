import Link from 'next/link'
import { and, desc, eq, isNull, ne } from 'drizzle-orm'
import { db } from '@/lib/db'
import { blogPosts } from '@/db/schema'
import { BLOG_CONTENT_HEAD_EXTRAS } from '@/lib/blog-content-head'
import { resolveExcerpt } from '@/lib/blog-excerpt'
import { displayPostTitle } from '@/lib/brand'
import { createContextLogger } from '@/lib/logger'
import { Card } from '@/components/ui/card'
import { selectRelatedPosts, type RelatedPostInput } from './related-posts-utils'

const logger = createContextLogger('RelatedPosts')

interface RelatedPostsProps {
  currentSlug: string
  currentTags: string[]
  limit?: number
}

export async function RelatedPosts({ currentSlug, currentTags, limit = 3 }: RelatedPostsProps) {
  const safeLimit = Math.min(limit, 3)

  type PostRow = {
    slug: string
    title: string
    excerpt: string | null
    publishedAt: Date | null
    contentHead?: string | null
    tags: { tag: { name: string } }[]
  }
  let posts: PostRow[]
  try {
    posts = await db.query.blogPosts.findMany({
      where: and(
        eq(blogPosts.status, 'PUBLISHED'),
        isNull(blogPosts.deletedAt),
        ne(blogPosts.slug, currentSlug)
      ),
      extras: BLOG_CONTENT_HEAD_EXTRAS,
      columns: {
        slug: true,
        title: true,
        excerpt: true,
        publishedAt: true,
      },
      with: {
        tags: {
          columns: {},
          with: { tag: { columns: { name: true } } },
        },
      },
      orderBy: desc(blogPosts.publishedAt),
      limit: 50,
    })
  } catch (error) {
    logger.error(
      'RelatedPosts DB query failed; rendering nothing',
      error instanceof Error ? error : new Error(String(error)),
      { currentSlug }
    )
    return null
  }

  const candidates: (RelatedPostInput & { excerpt: string | null })[] = posts.map((p) => ({
    slug: p.slug,
    // A stored brand suffix never shows on a visible title.
    title: displayPostTitle(p.title),
    tags: (p.tags ?? []).map((t) => t?.tag?.name).filter((n): n is string => !!n),
    publishedAt: p.publishedAt?.toISOString() ?? '1970-01-01',
    excerpt: resolveExcerpt({ excerpt: p.excerpt, content: p.contentHead }) || null,
  }))

  const current: RelatedPostInput & { excerpt: string | null } = {
    slug: currentSlug,
    title: '',
    tags: currentTags,
    publishedAt: '',
    excerpt: null,
  }
  const related = selectRelatedPosts(candidates, current, safeLimit)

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
            variant="interactive"
            padding="md"
            className="group flex h-full flex-col"
          >
            <Link
              data-track="Post Click"
              data-track-location="blog-related"
              href={`/blog/${post.slug}`}
            >
              <h3 className="mb-2 transition-colors">{post.title}</h3>
              {post.excerpt && <p className="line-clamp-2">{post.excerpt}</p>}
            </Link>
          </Card>
        ))}
      </div>
    </aside>
  )
}
