import { SECTION_RHYTHM } from '@/lib/section-rhythm'
import { cn } from '@/lib/utils'
import type { Metadata } from 'next'
import { cache } from 'react'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { Navbar } from '@/components/layout/navbar'
import { BlogFeaturedImage } from '@/components/blog/blog-featured-image'
import { BlogCategoryJsonLd } from '@/components/seo/blog-json-ld'
import { BreadcrumbListJsonLd } from '@/components/seo/json-ld/breadcrumb-json-ld'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { CONTROL_HOVER, LINK_HIT_AREA } from '@/components/ui/control'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { db } from '@/lib/db'
import { blogPosts, categories } from '@/db/schema'
import { createContextLogger } from '@/lib/logger'
import { canonicalUrl, ogImageUrl, SITE_ORIGIN } from '@/lib/absolute-url'
import { displayPostTitle } from '@/lib/brand'
import { resolveSeoTitle, seoTitleMetadata } from '@/lib/post-title'
import { BLOG_CONTENT_HEAD_EXTRAS } from '@/lib/blog-content-head'
import { resolveExcerpt } from '@/lib/blog-excerpt'
import { CATEGORY_CHIP_CLASSES, resolveListCovers } from '@/lib/blog-list'
import { formatDate } from '@/lib/data-formatters'
import { DecorativeBlob } from '@/components/ui/decorative-blob'

// Force runtime rendering — see /blog/[slug]/page.tsx for the rationale.
// notFound() inside ISR-rendered Server Components ships HTTP 200 with a
// 404 body, which Google flags as Soft 404. force-dynamic gets reliable
// HTTP 404 for unknown categories.
export const dynamic = 'force-dynamic'

const logger = createContextLogger('BlogCategoryPage')

interface BlogCategoryPageProps {
  params: Promise<{ slug: string }>
}

interface CategoryWithPosts {
  id: string
  name: string
  slug: string
  description: string | null
  postCount: number
  posts: Array<{
    id: string
    slug: string
    title: string
    excerpt: string | null
    featuredImage: string | null
    publishedAt: Date | null
    contentHead?: string | null
    tags: Array<{ tag: { id: string; name: string } }>
  }>
}

const getCategoryWithPosts = cache(async (slug: string): Promise<CategoryWithPosts | null> => {
  try {
    const category = await db.query.categories.findFirst({
      where: eq(categories.slug, slug),
      with: {
        posts: {
          where: and(eq(blogPosts.status, 'PUBLISHED'), isNull(blogPosts.deletedAt)),
          orderBy: desc(blogPosts.publishedAt),
          extras: BLOG_CONTENT_HEAD_EXTRAS,
          columns: {
            id: true,
            slug: true,
            title: true,
            excerpt: true,
            featuredImage: true,
            publishedAt: true,
          },
          with: {
            tags: {
              columns: {},
              with: { tag: { columns: { id: true, name: true } } },
            },
          },
        },
      },
    })
    if (!category) return null
    return category as CategoryWithPosts
  } catch (error) {
    // Distinguish "not found" (null) from "query failed" (re-throw).
    // Returning null on DB errors would trigger notFound() → cached 404.
    // Re-throw lets error.tsx ship 500, which Vercel does not cache.
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      logger.error(
        'Blog category query failed',
        error instanceof Error ? error : new Error(String(error)),
        { slug }
      )
    }
    throw error
  }
})

export async function generateMetadata({ params }: BlogCategoryPageProps): Promise<Metadata> {
  const { slug } = await params
  const category = await getCategoryWithPosts(slug)

  // Commit to 404 from the metadata phase. Returning fake metadata (even
  // with robots:noindex) shipped HTTP 200 with a Soft-404 body — same
  // Search Console verdict fixed on /blog/[slug]. Symmetric fix.
  if (!category) {
    notFound()
  }

  // Same budgeted rule as post titles (src/lib/post-title.ts): branded when it
  // fits with the brand, the full title alone when it fits only without it,
  // else a whole-word cut, so a long category name can't overrun 60 chars.
  const { title, shareTitle } = seoTitleMetadata(
    resolveSeoTitle(null, `${category.name}: Articles`)
  )
  const base =
    category.description ||
    `Articles about ${category.name} from Richard Hudson's revenue operations blog.`
  // The stored descriptions run ~100 chars; the count and author make the
  // snippet specific without passing Google's ~160-char truncation.
  const n = category.posts.length
  const withCount = `${base} ${n} ${n === 1 ? 'article' : 'articles'} by Richard Hudson.`
  const description = withCount.length <= 160 ? withCount : base
  const ogImage = ogImageUrl({
    title: `${category.name} Articles`,
    subtitle: 'Richard Hudson Blog',
  })

  return {
    title,
    description,
    openGraph: {
      title: shareTitle,
      description,
      url: canonicalUrl(`/blog/category/${category.slug}`),
      siteName: 'Richard Hudson',
      type: 'website',
      images: [{ url: ogImage, width: 1200, height: 630, alt: `${category.name} Articles` }],
    },
    twitter: {
      card: 'summary_large_image',
      title: shareTitle,
      description,
      images: [ogImage],
    },
    alternates: {
      canonical: canonicalUrl(`/blog/category/${category.slug}`),
    },
  }
}

function formatPublishedDate(value: Date | null): string {
  if (!value) return ''
  return formatDate(value, { month: 'long' })
}

export default async function BlogCategoryPage({ params }: BlogCategoryPageProps) {
  const { slug } = await params
  const category = await getCategoryWithPosts(slug)

  if (!category) {
    notFound()
  }

  const cards = resolveListCovers(
    category.posts.map((p) => ({
      id: p.id,
      slug: p.slug,
      // A stored brand suffix never shows on a visible title.
      title: displayPostTitle(p.title),
      featuredImage: p.featuredImage,
      publishedAt: p.publishedAt,
      excerpt: resolveExcerpt({ excerpt: p.excerpt, content: p.contentHead }) || null,
    })),
    () => category.name
  )

  const nonce = (await headers()).get('x-nonce')

  return (
    <>
      <BlogCategoryJsonLd
        nonce={nonce}
        category={{
          name: category.name,
          slug: category.slug,
          description: category.description ?? undefined,
        }}
        posts={category.posts}
      />
      <BreadcrumbListJsonLd
        nonce={nonce}
        items={[
          { name: 'Home', url: SITE_ORIGIN },
          { name: 'Blog', url: canonicalUrl('/blog') },
          {
            name: category.name,
            url: canonicalUrl(`/blog/category/${category.slug}`),
          },
        ]}
      />

      <div className="min-h-screen bg-background">
        <Navbar />
        <main id="main-content" tabIndex={-1} className="relative overflow-x-clip">
          <DecorativeBlob position="top-right" />
          <DecorativeBlob position="bottom-left" />

          <div className={cn('relative', SECTION_RHYTHM.top)} data-rhythm="top">
            <div className="max-w-7xl mx-auto px-6 lg:px-8">
              <div className="mb-12">
                <Link
                  href="/blog"
                  className={cn(
                    'text-sm text-muted-foreground',
                    LINK_HIT_AREA,
                    CONTROL_HOVER.navText
                  )}
                >
                  ← All articles
                </Link>
                <h1 className="mt-4 mb-4">{category.name} Articles</h1>
                {category.description && <p className="max-w-3xl">{category.description}</p>}
                <p className="mt-4">
                  {category.posts.length} {category.posts.length === 1 ? 'article' : 'articles'}
                </p>
              </div>

              {category.posts.length > 0 ? (
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {cards.map((post, index) => (
                    <Link
                      key={post.id}
                      data-track="Post Click"
                      data-track-location="blog-category"
                      href={`/blog/${post.slug}`}
                      className="group block h-full rounded-card"
                    >
                      <Card lift className="h-full overflow-hidden">
                        {post.featuredImage && (
                          <div className="relative aspect-16/10 overflow-hidden">
                            <BlogFeaturedImage
                              src={post.featuredImage}
                              alt={post.title}
                              postTitle={post.title}
                              postCategory={category.name}
                              fallbackVariant="card"
                              fill
                              // First row (3 columns on desktop) holds the LCP candidate.
                              loading={index < 3 ? 'eager' : 'lazy'}
                              fetchPriority={index === 0 ? 'high' : undefined}
                              className="object-cover transition-transform duration-300 ease-out group-hover:scale-105"
                              sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                            />
                          </div>
                        )}
                        <CardHeader>
                          <span className={`${CATEGORY_CHIP_CLASSES} mb-2`}>{category.name}</span>
                          <CardTitle as="h2" className="line-clamp-3 transition-colors">
                            {post.title}
                          </CardTitle>
                          {post.excerpt && (
                            <CardDescription className="line-clamp-3">
                              {post.excerpt}
                            </CardDescription>
                          )}
                        </CardHeader>
                        <CardContent>
                          <time
                            className="text-sm text-muted-foreground"
                            dateTime={post.publishedAt?.toISOString()}
                          >
                            {formatPublishedDate(post.publishedAt)}
                          </time>
                        </CardContent>
                      </Card>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="py-16 text-center">
                  <p>No articles published in this category yet.</p>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    </>
  )
}
