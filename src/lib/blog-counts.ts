import { sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { blogPosts, categories, postTags, tags } from '@/db/schema'
import { db } from '@/lib/db'
import { createContextLogger } from '@/lib/logger'

// BLOG-01 / owner decision D-01: categories.postCount and tags.postCount are recomputed from
// PUBLISHED, non-deleted posts after every app write (POST/PUT/DELETE /api/blog*, the
// publish-scheduled cron, seed), replacing incremental +1/-1 writes, so drift from the n8n
// pipeline's own +1 or a hand edit self-heals at the next app write (D-02). One statement per
// table, correlated-subquery form: an UPDATE ... FROM join would skip rows with no published
// posts, which must become 0. The two statements are not atomic with the post write (neon-http
// has no cross-request transaction), which is acceptable because each is idempotent. updatedAt
// is deliberately not touched.

const logger = createContextLogger('BlogCounts')

const CATEGORY_COUNTS = sql`update ${categories} set "postCount" = (select count(*)::int from ${blogPosts} where ${blogPosts.categoryId} = ${categories.id} and ${blogPosts.status} = 'PUBLISHED' and ${blogPosts.deletedAt} is null)`

const TAG_COUNTS = sql`update ${tags} set "postCount" = (select count(*)::int from ${postTags} inner join ${blogPosts} on ${blogPosts.id} = ${postTags.postId} where ${postTags.tagId} = ${tags.id} and ${blogPosts.status} = 'PUBLISHED' and ${blogPosts.deletedAt} is null)`

async function run(table: 'categories' | 'tags', statement: SQL): Promise<boolean> {
  try {
    await db.execute(statement)
    return true
  } catch (error) {
    logger.error(
      'Taxonomy count recompute failed',
      error instanceof Error ? error : new Error(String(error)),
      { table }
    )
    return false
  }
}

/**
 * Sets every category's and tag's postCount to its PUBLISHED, non-deleted post count.
 * Never throws: callers await it after their write and ignore the result (D-03).
 */
export async function recomputeTaxonomyCounts(): Promise<boolean> {
  const categoriesOk = await run('categories', CATEGORY_COUNTS)
  const tagsOk = await run('tags', TAG_COUNTS)
  return categoriesOk && tagsOk
}
