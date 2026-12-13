import { type NextRequest, NextResponse } from 'next/server'
import { count, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { createContextLogger } from '@/lib/logger'
import { db } from '@/lib/db'
import { authors, blogPosts, postTags } from '@/db/schema'
import type {
  PaginatedResponse,
  BlogPostData,
  BlogPostListItem,
  ApiResponse,
  BlogPostFilters,
  BlogPostSort,
} from '@/types/api'
import { checkRateLimitOrRespond, RateLimitPresets } from '@/lib/api-rate-limit'
import { validateCSRFOrRespond } from '@/lib/api-csrf'
import { isAdminRequest } from '@/lib/api-admin-auth'
import { parsePaginationParams, createPaginationMeta } from '@/lib/api-pagination'
import {
  transformToBlogPostData,
  listBlogPosts,
  buildBlogWhereClause,
  buildBlogOrderBy,
  createErrorResponse,
  generateSlug,
  invalidBodyMessage,
} from '@/lib/api-blog'
import { createBlogPostSchema, PostStatusSchema } from '@/lib/schemas'
import { SITE_ORIGIN, canonicalUrl } from '@/lib/absolute-url'
import { BLOG_POST_COLUMNS } from '@/lib/blog-columns'
import { recomputeTaxonomyCounts } from '@/lib/blog-counts'
import { resolveDateBound } from '@/lib/data-formatters'
import { normalizeSeoTitle } from '@/lib/post-title'
import { fitStoredText, normalizeStoredSeoText, STORED_TEXT_LIMITS } from '@/lib/blog-excerpt'

// POST/PUT contract asymmetry (kept here so a future admin client knows
// what to send):
//   - POST applies defaults: omitting `status` lands a row as DRAFT;
//     omitting `contentType` defaults to MARKDOWN; omitting `keywords`
//     defaults to []. See createBlogPostSchema in src/lib/schemas.ts.
//   - PUT applies no defaults (PATCH semantics): omitting a field
//     leaves the DB value unchanged. Sending `null` clears nullable
//     columns. See updateBlogPostSchema.
// If a future "clone post" UI POSTs the body of an existing post, it
// must pass `status` explicitly or the clone lands as DRAFT.

const logger = createContextLogger('BlogAPI')

/**
 * Blog API Route Handler
 * GET /api/blog - List blog posts with filtering and pagination
 * POST /api/blog - Create new blog post
 */

// GET /api/blog - List blog posts with filtering and pagination
export async function GET(request: NextRequest) {
  // Rate limiting using shared utility
  const rateLimitResponse = checkRateLimitOrRespond(
    request,
    RateLimitPresets.read,
    '/api/blog',
    'GET'
  )
  if (rateLimitResponse) return rateLimitResponse

  try {
    const { searchParams } = new URL(request.url)

    const isAdmin = isAdminRequest(request)

    // Parse pagination using shared utility. Anonymous list pages are capped
    // at 50 posts, admin keeps 100 (BLOG-02).
    const { page, limit, skip } = parsePaginationParams(searchParams, {
      maxLimit: isAdmin ? 100 : 50,
    })

    // Parse filters
    const filters: BlogPostFilters = {}

    const statusParam = searchParams.get('status')
    if (statusParam) {
      // Validate against the PostStatus enum before it reaches the Drizzle
      // inArray() clause. An invalid value would otherwise be cast straight into
      // the Postgres enum column and rejected at query time → a 500, when the
      // correct response to bad client input is a 400. Supports comma-separated
      // multi-status to match buildBlogWhereClause's array handling.
      const candidates = statusParam.split(',')
      if (candidates.some((s) => !PostStatusSchema.safeParse(s).success)) {
        return NextResponse.json(
          createErrorResponse(
            'Invalid status; must be one of DRAFT, REVIEW, SCHEDULED, PUBLISHED, ARCHIVED, DELETED'
          ),
          { status: 400 }
        )
      }
      filters.status = candidates
    }
    if (searchParams.get('authorId')) {
      filters.authorId = searchParams.get('authorId')!
    }
    if (searchParams.get('categoryId')) {
      filters.categoryId = searchParams.get('categoryId')!
    }
    if (searchParams.get('tagIds')) {
      filters.tagIds = searchParams.get('tagIds')!.split(',')
    }
    if (searchParams.get('search')) {
      filters.search = searchParams.get('search')!
    }
    if (searchParams.get('published')) {
      filters.published = searchParams.get('published') === 'true'
    }

    // Date bounds. Each is optional and independent: dateFrom alone is
    // publishedAt >= from, dateTo alone is publishedAt <= to. A date-only value
    // (YYYY-MM-DD) is an America/Chicago calendar day, the end bound inclusive
    // of its last millisecond; a full timestamp is the exact instant. An
    // unparseable or out-of-range bound (years 1-9999) or a reversed range is
    // a 400 before any DB read: an unparseable date throws RangeError when
    // Drizzle encodes the timestamp param, and years outside 1-9999 encode to
    // strings Postgres rejects. Nothing is logged on these 400s.
    const dateFrom = searchParams.get('dateFrom')
    const dateTo = searchParams.get('dateTo')
    const from = dateFrom ? resolveDateBound(dateFrom, 'start') : undefined
    const to = dateTo ? resolveDateBound(dateTo, 'end') : undefined
    if (from === null || to === null) {
      return NextResponse.json(
        createErrorResponse('Invalid dateFrom/dateTo; must be ISO 8601 dates in years 1-9999'),
        { status: 400 }
      )
    }
    if (from && to && from.getTime() > to.getTime()) {
      return NextResponse.json(createErrorResponse('dateFrom must be on or before dateTo'), {
        status: 400,
      })
    }
    if (from || to) {
      filters.dateRange = {
        ...(from && { from: from.toISOString() }),
        ...(to && { to: to.toISOString() }),
      }
    }

    // Public callers see only PUBLISHED, non-soft-deleted posts, whatever they
    // send: `status` and `published` are admin-only filters, so they are
    // overridden here, not just defaulted. Defaulting only when neither was
    // sent let an anonymous `?status=DRAFT` or `?published=false` list
    // unpublished posts, full content included. Admin-token holders can pass
    // `?status=DRAFT` (etc.) to see other states; if they pass neither, they
    // see everything (legacy admin behavior).
    if (!isAdmin) {
      filters.status = undefined
      filters.published = true
    }

    // Parse sorting
    let sort: BlogPostSort | undefined
    if (searchParams.get('sortBy')) {
      sort = {
        field: searchParams.get('sortBy') as BlogPostSort['field'],
        order: (searchParams.get('sortOrder') as 'asc' | 'desc') || 'desc',
      }
    }

    const where = buildBlogWhereClause(filters)
    const orderBy = buildBlogOrderBy(sort)

    const [posts, totalRows] = await Promise.all([
      listBlogPosts({ where, orderBy, offset: skip, limit }, isAdmin),
      db.select({ value: count() }).from(blogPosts).where(where),
    ])

    const total = totalRows[0]?.value ?? 0
    const data = posts
    const pagination = createPaginationMeta(page, limit, total)

    const response: PaginatedResponse<BlogPostData | BlogPostListItem> = {
      data,
      success: true,
      pagination,
    }

    return NextResponse.json(response, {
      headers: {
        // Same split as /api/blog/[slug]: an admin response can carry
        // unpublished posts, so it must never enter a shared/CDN cache.
        'Cache-Control': isAdmin
          ? 'private, no-store, max-age=0, must-revalidate'
          : 'public, max-age=60, s-maxage=300',
      },
    })
  } catch (error) {
    logger.error('Blog API Error:', error instanceof Error ? error : new Error(String(error)))
    return NextResponse.json(createErrorResponse('Failed to fetch blog posts'), { status: 500 })
  }
}

// POST /api/blog - Create new blog post
export async function POST(request: NextRequest) {
  // Rate limiting using shared utility
  const rateLimitResponse = checkRateLimitOrRespond(
    request,
    RateLimitPresets.sensitive,
    '/api/blog',
    'POST'
  )
  if (rateLimitResponse) return rateLimitResponse

  if (!isAdminRequest(request)) {
    logger.warn('Unauthorized blog mutation attempt', { route: '/api/blog', method: 'POST' })
    return NextResponse.json(createErrorResponse('Unauthorized'), { status: 401 })
  }

  // CSRF validation using shared utility
  const csrfResponse = await validateCSRFOrRespond(request, 'blog post creation')
  if (csrfResponse) return csrfResponse

  try {
    const raw = await request.json()
    const parsed = createBlogPostSchema.safeParse(raw)
    if (!parsed.success) {
      logger.warn('Blog POST validation failed', { issues: z.flattenError(parsed.error) })
      return NextResponse.json(createErrorResponse(invalidBodyMessage(parsed.error)), {
        status: 400,
      })
    }
    const body = parsed.data

    const slug = generateSlug(body.title)

    const existingPost = await db.query.blogPosts.findFirst({
      where: eq(blogPosts.slug, slug),
      columns: { id: true },
    })

    if (existingPost) {
      return NextResponse.json(createErrorResponse('A post with this slug already exists'), {
        status: 409,
      })
    }

    const wordCount = body.content.split(/\s+/).length
    const readingTime = Math.ceil(wordCount / 200)

    // An unusable excerpt or meta (bio opener, blank or markup-only, no letter
    // or number, or under MIN_SEO_TEXT_LENGTH once a trailing ellipsis is
    // dropped) is replaced by one derived from the body, and an over-long meta
    // is trimmed. Normalized, never rejected, so publishing can't fail.
    const seoText = normalizeStoredSeoText({
      excerpt: body.excerpt,
      metaDescription: body.metaDescription,
      content: body.content,
    })

    const insertedRows = await db
      .insert(blogPosts)
      .values({
        title: body.title,
        slug,
        excerpt: seoText.excerpt,
        content: body.content,
        contentType: body.contentType,
        status: body.status,
        // createBlogPostSchema coerces empty-string → null at parse
        // (via nullishText / featuredImageSchema), so no per-field
        // `|| null` coalesce is needed here. The DB always sees null
        // for cleared fields — single canonical state.
        // Stored so the rendered title fits search results (60 chars):
        // ≤ 43 chars for `<metaTitle> | Richard Hudson`, or the full post title
        // when it fits only without the brand; derived from the title when the
        // pipeline sends none or too long a one. Normalized, never rejected,
        // so publishing can't fail.
        metaTitle: normalizeSeoTitle(body.metaTitle, body.title),
        metaDescription: seoText.metaDescription,
        keywords: body.keywords,
        canonicalUrl: body.canonicalUrl,
        // ogTitle, ogDescription, twitterTitle and twitterDescription (and the
        // images) are stored for API round-tripping and normalized on write, but
        // intentionally not rendered: post pages derive every share surface from
        // the one canonical normalized title, meta description and image
        // (src/app/blog/[slug]/page.tsx), because separate per-surface values
        // were how three SEO surfaces disagreed before.
        ogTitle: fitStoredText(body.ogTitle, STORED_TEXT_LIMITS.ogTitle),
        ogDescription: fitStoredText(body.ogDescription, STORED_TEXT_LIMITS.ogDescription),
        ogImage: body.ogImage,
        twitterTitle: fitStoredText(body.twitterTitle, STORED_TEXT_LIMITS.twitterTitle),
        twitterDescription: fitStoredText(
          body.twitterDescription,
          STORED_TEXT_LIMITS.twitterDescription
        ),
        twitterImage: body.twitterImage,
        featuredImage: body.featuredImage,
        featuredImageAlt: fitStoredText(body.featuredImageAlt, STORED_TEXT_LIMITS.featuredImageAlt),
        readingTime,
        wordCount,
        publishedAt:
          body.status === 'PUBLISHED'
            ? new Date()
            : body.publishedAt
              ? new Date(body.publishedAt)
              : null,
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
        authorId: body.authorId,
        categoryId: body.categoryId ?? null,
      })
      .returning({ id: blogPosts.id })

    const insertedRow = insertedRows[0]
    if (!insertedRow) {
      throw new Error('Failed to insert blog post')
    }
    const insertedId = insertedRow.id

    // The post row is committed, so the counts must follow it even when the tag insert throws
    // (an unknown tag id fails the post_tags FK); that error still reaches the 500 below. Counts
    // are recomputed from published posts (D-01); a failure is logged inside and never fails
    // the 201 (D-03). Running it before the read-back makes the body's postCounts current.
    try {
      if (body.tagIds && body.tagIds.length > 0) {
        await db
          .insert(postTags)
          .values(body.tagIds.map((tagId) => ({ postId: insertedId, tagId })))
      }
    } finally {
      await recomputeTaxonomyCounts()
    }

    const newPost = await db.query.blogPosts.findFirst({
      where: eq(blogPosts.id, insertedId),
      columns: BLOG_POST_COLUMNS,
      with: {
        author: true,
        category: true,
        tags: { with: { tag: true } },
      },
    })

    if (!newPost) {
      throw new Error('Failed to read back inserted blog post')
    }

    await db
      .update(authors)
      .set({ totalPosts: sql`${authors.totalPosts} + 1` })
      .where(eq(authors.id, body.authorId))

    // IndexNow: notify search engines of new published content (per D-01)
    // Fire-and-forget: do NOT await — must not delay the 201 response (per D-04)
    if (newPost.status === 'PUBLISHED') {
      const indexNowKey = process.env.INDEXNOW_KEY
      if (!indexNowKey) {
        // Observability: silent no-op without a log would make a
        // missing env var (key rotation that forgot to update Vercel)
        // invisible — new posts would stop pinging Bing/Yandex with
        // no signal until SEO traffic dipped.
        logger.warn('IndexNow ping skipped: INDEXNOW_KEY env var is not set', {
          slug: newPost.slug,
          silentSkip: true,
        })
      } else {
        const postUrl = canonicalUrl(`/blog/${newPost.slug}`)
        // IndexNow `host` field is a bare hostname (no scheme). Derive
        // from SITE_ORIGIN so a future origin change updates here too.
        const indexNowHost = new URL(SITE_ORIGIN).host
        fetch('https://api.indexnow.org/indexnow', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify({
            host: indexNowHost,
            key: indexNowKey,
            keyLocation: canonicalUrl(`/${indexNowKey}.txt`),
            urlList: [postUrl],
          }),
          // Bound the un-awaited ping: a slow/hung IndexNow endpoint must not
          // keep the serverless instance alive past the already-sent 201.
          // Abort surfaces as an AbortError in the .catch below.
          signal: AbortSignal.timeout(3000),
        })
          .then((res) => {
            if (!res.ok) {
              logger.warn(`IndexNow ping failed: HTTP ${res.status} for ${postUrl}`)
            } else {
              logger.info(`IndexNow ping sent for ${postUrl}`)
            }
          })
          .catch((err) => {
            // Network failure must not surface — swallow and log (per D-04)
            logger.warn('IndexNow ping network error', {
              error: err instanceof Error ? err.message : String(err),
            })
          })
      }
    }

    const response: ApiResponse<BlogPostData> = {
      data: transformToBlogPostData(newPost),
      success: true,
      message: 'Blog post created successfully',
    }

    return NextResponse.json(response, {
      status: 201,
      headers: {
        'Cache-Control': 'no-cache',
      },
    })
  } catch (error) {
    logger.error('Blog Creation Error:', error instanceof Error ? error : new Error(String(error)))
    return NextResponse.json(createErrorResponse('Failed to create blog post'), { status: 500 })
  }
}
