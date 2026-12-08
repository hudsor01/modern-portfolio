import { and, desc, eq, isNull, ne, sql, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db'
import { blogPosts, postTags } from '@/db/schema'
import { BLOG_CONTENT_HEAD_EXTRAS } from '@/lib/blog-content-head'

/**
 * BLOG-03 / D-11..D-13. One statement ranks every published post (no candidate
 * cap) by shared tags, then same category, then recency, with the id as the
 * final tie-break. `publishedAt` orders the rows but is not selected: nothing
 * renders it.
 *
 * Only the bounded content head is read, never `content` or `search_vector`
 * (Neon egress). Tag ids are expanded with `sql.join` (CLAUDE.md array rule: a
 * bound JS array becomes a row list, not a Postgres array).
 *
 * A constant ORDER BY key is never emitted: Postgres reads a bare integer as an
 * output-column position. An empty tag list or a missing category therefore
 * drops its key, which orders the same because that key would be equal for
 * every row. The category key is a CASE so a NULL category never sorts first
 * under DESC.
 */
export async function getRelatedPostRows(input: {
  currentId: string
  categoryId?: string | null
  tagIds: readonly string[]
  limit: number
}) {
  const { currentId, categoryId, tagIds, limit } = input

  const keys: SQL[] = []
  if (tagIds.length > 0) {
    keys.push(
      sql`(select count(*) from ${postTags} where ${postTags.postId} = ${blogPosts.id} and ${postTags.tagId} in (${sql.join(
        tagIds.map((id) => sql`${id}`),
        sql`, `
      )})) desc`
    )
  }
  if (categoryId) {
    keys.push(sql`case when ${blogPosts.categoryId} = ${categoryId} then 1 else 0 end desc`)
  }
  keys.push(sql`${blogPosts.publishedAt} desc nulls last`, desc(blogPosts.id))

  return db
    .select({
      slug: blogPosts.slug,
      title: blogPosts.title,
      excerpt: blogPosts.excerpt,
      contentHead: BLOG_CONTENT_HEAD_EXTRAS.contentHead,
    })
    .from(blogPosts)
    .where(
      and(
        eq(blogPosts.status, 'PUBLISHED'),
        isNull(blogPosts.deletedAt),
        ne(blogPosts.id, currentId)
      )
    )
    .orderBy(...keys)
    .limit(limit)
}
