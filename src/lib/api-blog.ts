import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import { NextResponse } from 'next/server'
import type { ZodError, ZodType } from 'zod'
import { db } from '@/lib/db'
import { blogPosts, postTags, type BlogPost } from '@/db/schema'
import { BLOG_LIST_COLUMNS, BLOG_POST_COLUMNS } from '@/lib/blog-columns'
import { BLOG_CONTENT_HEAD_EXTRAS } from '@/lib/blog-content-head'
import { resolveExcerpt } from '@/lib/blog-excerpt'
import type { BlogPostWithRelations } from '@/types/blog'
import { generateSlug } from './slug'
import type {
  BlogPostFilters,
  BlogPostSort,
  BlogPostData,
  BlogPostListItem,
  BlogCategoryData,
  BlogTagData,
  ApiResponse,
} from '@/types/api'

// Re-export so existing `import { BlogPostWithRelations } from '@/lib/api-blog'`
// callers keep working; the canonical definition lives in @/types/blog.
export type { BlogPostWithRelations }

// generateSlug lives in the dependency-free @/lib/slug so it can also be used
// from Node CLI scripts (which can't import this module — it pulls in the
// `server-only`-gated db client). Re-exported here for existing callers.
export { generateSlug }

export function createErrorResponse(message: string): ApiResponse<never> {
  return {
    data: undefined as never,
    success: false,
    error: message,
  }
}

/**
 * The 400 message for a rejected blog mutation body, naming every failing
 * field so an API caller (the publishing pipeline) can see why it failed.
 * Shared by POST /api/blog and PUT /api/blog/[slug] so both report alike.
 */
export function invalidBodyMessage(error: ZodError): string {
  const details = error.issues.map((issue) =>
    issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message
  )
  return details.length > 0 ? `Invalid request body: ${details.join('; ')}` : 'Invalid request body'
}

/**
 * The schema step shared by the POST /api/blog/categories and /api/blog/tags
 * handlers: a 400 for a rejected body, else the parsed body and its slug.
 * Rate-limit, admin and CSRF checks stay in each route, in that order, and the
 * route reads the JSON itself so a malformed body still reaches its catch.
 */
export function parseTaxonomyBody<T extends { name: string }>(
  schema: ZodType<T>,
  raw: unknown
): { body: T; slug: string } | NextResponse {
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json(createErrorResponse('Invalid request body'), { status: 400 })
  }
  return { body: parsed.data, slug: generateSlug(parsed.data.name) }
}

export function transformToCategoryData(category: {
  id: string
  name: string
  slug: string
  description: string | null
  color: string | null
  icon: string | null
  postCount: number
  totalViews: number
  createdAt: Date
}): BlogCategoryData {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    description: category.description ?? undefined,
    color: category.color ?? undefined,
    icon: category.icon ?? undefined,
    postCount: category.postCount,
    totalViews: category.totalViews,
    createdAt: category.createdAt.toISOString(),
  }
}

export function transformToTagData(tag: {
  id: string
  name: string
  slug: string
  description: string | null
  color: string | null
  postCount: number
  totalViews: number
  createdAt: Date
}): BlogTagData {
  return {
    id: tag.id,
    name: tag.name,
    slug: tag.slug,
    description: tag.description ?? undefined,
    color: tag.color ?? undefined,
    postCount: tag.postCount,
    totalViews: tag.totalViews,
    createdAt: tag.createdAt.toISOString(),
  }
}

/**
 * Drizzle WHERE clause builder. Returns `undefined` when no filters apply so
 * callers can pass it straight into `where:` without conditional checks.
 */
export function buildBlogWhereClause(filters?: BlogPostFilters): SQL | undefined {
  if (!filters) return undefined

  const conditions: SQL[] = []

  if (filters.status) {
    const statuses = Array.isArray(filters.status) ? filters.status : [filters.status]
    conditions.push(inArray(blogPosts.status, statuses as BlogPost['status'][]))
  }

  if (filters.authorId) {
    conditions.push(eq(blogPosts.authorId, filters.authorId))
  }

  if (filters.categoryId) {
    conditions.push(eq(blogPosts.categoryId, filters.categoryId))
  }

  if (filters.tagIds && filters.tagIds.length > 0) {
    // Posts whose id appears in the set of postIds that have any of the
    // requested tag ids. inArray(column, subquery) compiles to
    // `WHERE id IN (SELECT postId FROM post_tags WHERE tagId IN (...))`,
    // which neon-http handles correctly. Earlier attempts with
    // `sql\`... IN ${filters.tagIds}\`` and `exists()` both 500'd against
    // the live driver — this non-correlated form works.
    conditions.push(
      inArray(
        blogPosts.id,
        db
          .select({ id: postTags.postId })
          .from(postTags)
          .where(inArray(postTags.tagId, filters.tagIds))
      )
    )
  }

  if (filters.search) {
    const term = `%${filters.search}%`
    const searchOr = or(
      ilike(blogPosts.title, term),
      ilike(blogPosts.excerpt, term),
      ilike(blogPosts.content, term),
      sql`${filters.search} = ANY(${blogPosts.keywords})`
    )
    if (searchOr) conditions.push(searchOr)
  }

  if (filters.dateRange?.from) {
    conditions.push(gte(blogPosts.publishedAt, new Date(filters.dateRange.from)))
  }
  if (filters.dateRange?.to) {
    conditions.push(lte(blogPosts.publishedAt, new Date(filters.dateRange.to)))
  }

  if (filters.published !== undefined) {
    if (filters.published) {
      // Public visibility: PUBLISHED status AND not soft-deleted. Both
      // conditions are required so that an admin who soft-deletes a post via
      // (future) admin UI immediately removes it from public listings.
      conditions.push(eq(blogPosts.status, 'PUBLISHED'))
      conditions.push(isNull(blogPosts.deletedAt))
    } else {
      conditions.push(ne(blogPosts.status, 'PUBLISHED'))
    }
  }

  if (conditions.length === 0) return undefined
  return conditions.length === 1 ? conditions[0] : and(...conditions)
}

type BlogOrderClause = SQL | ReturnType<typeof desc> | ReturnType<typeof asc>

/** The column a sort field names, or undefined for none or an unknown field. */
function sortColumn(field?: string) {
  switch (field) {
    case 'title':
      return blogPosts.title
    case 'createdAt':
      return blogPosts.createdAt
    case 'updatedAt':
      return blogPosts.updatedAt
    case 'publishedAt':
      return blogPosts.publishedAt
    case 'viewCount':
      return blogPosts.viewCount
    case 'likeCount':
      return blogPosts.likeCount
    default:
      return undefined
  }
}

/**
 * Drizzle ORDER BY builder: the requested column (publishedAt desc when none or
 * an unknown field is given), then `id` in the same direction. The `id`
 * tie-break keeps LIMIT/OFFSET pages from overlapping or skipping posts that
 * tie on the sort column, as posts stamped by the same pipeline run do.
 */
export function buildBlogOrderBy(sort?: BlogPostSort): BlogOrderClause[] {
  const column = sortColumn(sort?.field)
  const dir = column && sort?.order === 'asc' ? asc : desc
  return [dir(column ?? blogPosts.publishedAt), dir(blogPosts.id)]
}

/**
 * The fields every list or post response shares, with the caller's own view of
 * the author (the full row for admin and single-post responses, the public
 * profile for anonymous lists).
 */
function blogPostFields<Author>(
  post: Omit<BlogPostWithRelations, 'content' | 'author'>,
  author: Author
) {
  return {
    id: post.id,
    title: post.title,
    slug: post.slug,
    excerpt: post.excerpt ?? undefined,
    contentType: post.contentType,
    status: post.status,
    metaTitle: post.metaTitle ?? undefined,
    metaDescription: post.metaDescription ?? undefined,
    keywords: post.keywords,
    canonicalUrl: post.canonicalUrl ?? undefined,
    featuredImage: post.featuredImage ?? undefined,
    featuredImageAlt: post.featuredImageAlt ?? undefined,
    readingTime: post.readingTime ?? undefined,
    wordCount: post.wordCount ?? undefined,
    publishedAt: post.publishedAt?.toISOString(),
    scheduledAt: post.scheduledAt?.toISOString(),
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    authorId: post.authorId,
    author,
    categoryId: post.categoryId ?? undefined,
    category: post.category
      ? {
          id: post.category.id,
          name: post.category.name,
          slug: post.category.slug,
          description: post.category.description ?? undefined,
          color: post.category.color ?? undefined,
          icon: post.category.icon ?? undefined,
          postCount: post.category.postCount,
          totalViews: post.category.totalViews,
          createdAt: post.category.createdAt.toISOString(),
        }
      : undefined,
    tags: post.tags.map((pt) => ({
      id: pt.tag.id,
      name: pt.tag.name,
      slug: pt.tag.slug,
      description: pt.tag.description ?? undefined,
      color: pt.tag.color ?? undefined,
      postCount: pt.tag.postCount,
      totalViews: pt.tag.totalViews,
      createdAt: pt.tag.createdAt.toISOString(),
    })),
    viewCount: post.viewCount,
    likeCount: post.likeCount,
    shareCount: post.shareCount,
    commentCount: post.commentCount,
  }
}

export function transformToBlogPostData(post: BlogPostWithRelations): BlogPostData {
  const { author } = post
  return {
    ...blogPostFields(
      post,
      author
        ? {
            id: author.id,
            name: author.name,
            email: author.email,
            slug: author.slug,
            bio: author.bio ?? undefined,
            avatar: author.avatar ?? undefined,
            website: author.website ?? undefined,
            totalPosts: author.totalPosts,
            totalViews: author.totalViews,
            createdAt: author.createdAt.toISOString(),
          }
        : undefined
    ),
    content: post.content,
  }
}

/** The author columns an anonymous list item carries (IN-04): the public profile only. */
const PUBLIC_AUTHOR_COLUMNS = { id: true, name: true, slug: true, avatar: true } as const

type PublicAuthorRow = Pick<
  NonNullable<BlogPostWithRelations['author']>,
  keyof typeof PUBLIC_AUTHOR_COLUMNS
>

type BlogPostListRow = Omit<BlogPostWithRelations, 'content' | 'author'> & {
  author: PublicAuthorRow | null
  contentHead: string | null
}

function transformToBlogListItem(row: BlogPostListRow): BlogPostListItem {
  const { author } = row
  return {
    ...blogPostFields(
      row,
      author
        ? {
            id: author.id,
            name: author.name,
            slug: author.slug,
            avatar: author.avatar ?? undefined,
          }
        : undefined
    ),
    excerpt: resolveExcerpt({ excerpt: row.excerpt, content: row.contentHead }) || undefined,
  }
}

const BLOG_POST_RELATIONS = {
  author: true,
  category: true,
  tags: { with: { tag: true } },
} as const

const BLOG_LIST_RELATIONS = {
  ...BLOG_POST_RELATIONS,
  author: { columns: PUBLIC_AUTHOR_COLUMNS },
} as const

/**
 * The only place the admin/anonymous split for blog post lists lives. Admin
 * rows carry the full content (admin GET /api/blog, private no-store).
 * Anonymous rows never select the body or the search index; their excerpt is
 * resolved from a bounded body prefix (BLOG-02, D-07; guard:
 * blog-columns-guard.test.ts), and their author carries only its public
 * profile, never the email. The excerpt differs on purpose: admin rows return
 * the stored excerpt as written, anonymous rows the resolved card excerpt.
 */
export function listBlogPosts(
  query: {
    where?: SQL
    orderBy?: BlogOrderClause | BlogOrderClause[]
    offset?: number
    limit: number
  },
  isAdmin: boolean
): Promise<BlogPostData[] | BlogPostListItem[]> {
  return isAdmin
    ? db.query.blogPosts
        .findMany({ ...query, columns: BLOG_POST_COLUMNS, with: BLOG_POST_RELATIONS })
        .then((rows) => rows.map(transformToBlogPostData))
    : db.query.blogPosts
        .findMany({
          ...query,
          columns: BLOG_LIST_COLUMNS,
          extras: BLOG_CONTENT_HEAD_EXTRAS,
          with: BLOG_LIST_RELATIONS,
        })
        .then((rows) => rows.map(transformToBlogListItem))
}
