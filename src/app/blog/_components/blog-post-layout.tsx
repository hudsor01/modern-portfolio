import Link from 'next/link'
import { BlogFeaturedImage } from '@/components/blog/blog-featured-image'
import { ArrowLeft, CalendarDays, Clock } from 'lucide-react'
import type { BlogPostData } from '@/types/api'
import { BlogPostBody, sanitizedBodyParts } from './blog-post-body'
import { InlineMarkdown } from '@/components/blog/inline-markdown'
import { formatDate } from '@/lib/data-formatters'
import { formatReads } from '@/lib/format-reads'
import type { ContentType } from '@/types/blog'
import { Badge } from '@/components/ui/badge'
import { CATEGORY_CHIP_CLASSES } from '@/lib/blog-list'
import { normalizePostTitle, normalizeTitle } from '@/lib/markdown'
import { displayPostTitle } from '@/lib/brand'
import { plainPostTitle } from '@/lib/post-title'
import { Card } from '@/components/ui/card'
import { CONTROL_HOVER, LINK_HIT_AREA } from '@/components/ui/control'
import { cn } from '@/lib/utils'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ReadComplete } from '@/components/analytics/read-complete'
import { ViewBeacon } from '@/components/blog/view-beacon'
import { TocCard } from '@/components/blog/toc-card'
import { TocDisclosure } from '@/components/blog/toc-list'
import { postToc } from '@/lib/blog-toc'

interface PostLayoutProps {
  post: BlogPostData
}

function getAuthorInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

export function BlogPostLayout({ post }: PostLayoutProps) {
  // The visible title never shows a stored brand suffix.
  const title = displayPostTitle(post.title)
  const publishedDate = post.publishedAt ? formatDate(post.publishedAt, { month: 'long' }) : null
  const wordCount = post.wordCount ?? post.content.split(/\s+/).filter(Boolean).length
  const readingTime = post.readingTime ?? Math.max(1, Math.ceil(wordCount / 200))
  const authorName = post.author?.name ?? 'Richard Hudson'
  const authorImage = post.author?.avatar ?? '/images/richard.jpg'
  const authorInitials = getAuthorInitials(authorName)
  // A caption that only repeats the title is a third copy of it above the fold.
  const showCaption =
    Boolean(post.featuredImageAlt) &&
    normalizeTitle(post.featuredImageAlt ?? '') !== normalizePostTitle(title)

  // One render + sanitize per request: the table of contents is read from the same
  // sanitized parts the body serves, so every link targets a heading that exists.
  const bodyParts = sanitizedBodyParts({
    content: post.content,
    contentType: post.contentType as ContentType,
    title,
  })
  const toc = postToc(bodyParts)

  // Build detail items, filtering out nulls
  const detailItems: Array<{ label: string; value: string }> = []
  if (wordCount) detailItems.push({ label: 'Word count', value: wordCount.toLocaleString() })

  return (
    <article className="portfolio-container pb-10 lg:pb-14">
      {/* Back Link */}
      <Link
        href="/blog"
        className={cn('gap-2 text-muted-foreground', LINK_HIT_AREA, CONTROL_HOVER.navText)}
      >
        <ArrowLeft className="size-4" />
        Back to Blog
      </Link>

      <div className="mt-8 grid gap-12 lg:grid-cols-[minmax(0,1fr)_280px]">
        {/* min-w-0: below lg the grid has one implicit auto track sized by this
            child's min-content, so a long word, code block or table widened the page (25.1). */}
        <div className="min-w-0">
          {/* Header */}
          <Card asChild padding="lg" className="relative overflow-hidden">
            <header>
              <div className="relative">
                {/* Category + Date */}
                <div className="flex flex-wrap items-center gap-3 text-(length:--font-size-sm) md:text-(length:--font-size-base) font-normal leading-(--line-height-relaxed) text-muted-foreground">
                  {post.category && (
                    <Link
                      href={`/blog/category/${post.category.slug}`}
                      className={cn(CATEGORY_CHIP_CLASSES, CONTROL_HOVER.pill)}
                    >
                      {post.category.name}
                    </Link>
                  )}
                  {publishedDate && (
                    <span className="inline-flex items-center gap-2">
                      <CalendarDays className="size-4" />
                      <time dateTime={post.publishedAt}>{publishedDate}</time>
                    </span>
                  )}
                  {readingTime > 0 && (
                    <span className="inline-flex items-center gap-2">
                      <Clock className="size-4" />
                      {readingTime} min read
                    </span>
                  )}
                </div>

                {/* Title */}
                <h1 className="mt-6 mb-4 py-2">
                  <InlineMarkdown value={title} />
                </h1>

                {/* Excerpt: resolveExcerpt output (getBlogPost), already plain text, so it
                  renders as text. A markdown pass could only misread literal characters. */}
                {post.excerpt && (
                  <p
                    data-slot="post-lede"
                    className="text-(length:--font-size-lg) md:text-(length:--font-size-xl) font-normal leading-(--line-height-relaxed) text-muted-foreground"
                  >
                    {post.excerpt}
                  </p>
                )}

                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-12 w-12 ring-2 ring-border/60">
                      <AvatarImage src={authorImage} alt={authorName} />
                      <AvatarFallback className="text-sm font-semibold">
                        {authorInitials}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <p>{authorName}</p>
                    </div>
                  </div>
                </div>
              </div>
            </header>
          </Card>

          {/* Featured Image */}
          {post.featuredImage && (
            <figure className="relative mt-10 aspect-video overflow-hidden rounded-md border border-border shadow-sm">
              <BlogFeaturedImage
                src={post.featuredImage}
                alt={post.featuredImageAlt || plainPostTitle(post.title)}
                postSlug={post.slug}
                fill
                className="object-cover"
                fetchPriority="high"
                sizes="(max-width: 768px) 100vw, 960px"
              />
              {showCaption && <div className="absolute inset-0 bg-black/20" />}
              {showCaption && (
                <figcaption className="absolute bottom-4 left-4 rounded-md bg-background/80 px-3 py-1 text-xs text-foreground shadow-sm">
                  {post.featuredImageAlt}
                </figcaption>
              )}
            </figure>
          )}

          {/* Content */}
          <div className="mt-10">
            {toc.length > 0 && (
              <div className="lg:hidden mb-10">
                <TocDisclosure entries={toc} />
              </div>
            )}
            <BlogPostBody parts={bodyParts} />
            <ReadComplete />
            <ViewBeacon slug={post.slug} />
          </div>

          {/* Tags */}
          {post.tags && post.tags.length > 0 && (
            <div className="mt-10 pt-8 border-t border-border">
              <div className="flex flex-wrap gap-2">
                {post.tags.map((tag) => (
                  <Badge key={tag.id} variant="outline" className="text-xs">
                    {tag.name}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {/* Back to Blog */}
          <div className="mt-12 pt-8 border-t border-border">
            <Link
              href="/blog"
              className={cn('gap-2 text-primary', LINK_HIT_AREA, CONTROL_HOVER.primaryText)}
            >
              <ArrowLeft className="size-4" />
              Back to all posts
            </Link>
          </div>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-24 self-start">
          {toc.length > 0 && (
            <div className="hidden lg:block">
              <TocCard entries={toc} />
            </div>
          )}
          <Card padding="md" className="flex flex-col gap-6">
            <p className="uppercase tracking-wide">Post details</p>
            <div className="mt-3 space-y-3 text-base">
              {detailItems.map((detail) => (
                <div key={detail.label} className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">{detail.label}</span>
                  <span className="font-semibold text-foreground">{detail.value}</span>
                </div>
              ))}
              <p data-post-reads className="text-base text-muted-foreground">
                {formatReads(post.viewCount)}
              </p>
            </div>
          </Card>

          {post.author?.bio && (
            <Card padding="md" className="flex flex-col gap-6">
              <p className="uppercase tracking-wide">About {authorName}</p>
              <p className="mt-3">{post.author.bio}</p>
            </Card>
          )}
        </aside>
      </div>
    </article>
  )
}
