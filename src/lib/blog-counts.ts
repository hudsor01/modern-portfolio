import { db } from '@/lib/db'
import { createContextLogger } from '@/lib/logger'
import { recomputePostCounts, type TaxonomyCountTable } from '@/lib/taxonomy-count-sql'

// BLOG-01 / owner decision D-01: categories.postCount and tags.postCount are recomputed from
// PUBLISHED, non-deleted posts after every app write (POST/PUT/DELETE /api/blog*, the
// publish-scheduled cron, seed), replacing incremental +1/-1 writes, so drift from the n8n
// pipeline's own +1 or a hand edit self-heals at the next app write (D-02). The statements live
// in src/lib/taxonomy-count-sql.ts, shared with drizzle/seed.ts. They are not atomic with the
// post write (neon-http has no cross-request transaction), which is acceptable because each is
// idempotent.

const logger = createContextLogger('BlogCounts')

async function run(table: TaxonomyCountTable): Promise<boolean> {
  try {
    await recomputePostCounts(db, table)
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
  const categoriesOk = await run('categories')
  const tagsOk = await run('tags')
  return categoriesOk && tagsOk
}
