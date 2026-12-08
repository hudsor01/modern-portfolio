import { sql, type SQL } from 'drizzle-orm'
import { blogPosts, categories, postTags, tags } from '../db/schema'

// The one rule for categories.postCount and tags.postCount (BLOG-01, D-01): the number of
// PUBLISHED, non-deleted posts. Dependency-free (no `server-only`, no logger, relative imports) so
// the app helper (src/lib/blog-counts.ts) and drizzle/seed.ts, which runs outside Next, run the
// same statements. One statement per table, correlated-subquery form: an UPDATE ... FROM join
// would skip rows with no published posts, which must become 0. updatedAt is deliberately not
// touched. The SET target cannot be table-qualified in Postgres, so it is the schema column's own
// name rather than a hand-typed identifier.

const STATEMENTS = {
  categories: sql`update ${categories} set ${sql.identifier(categories.postCount.name)} = (select count(*)::int from ${blogPosts} where ${blogPosts.categoryId} = ${categories.id} and ${blogPosts.status} = 'PUBLISHED' and ${blogPosts.deletedAt} is null)`,
  tags: sql`update ${tags} set ${sql.identifier(tags.postCount.name)} = (select count(*)::int from ${postTags} inner join ${blogPosts} on ${blogPosts.id} = ${postTags.postId} where ${postTags.tagId} = ${tags.id} and ${blogPosts.status} = 'PUBLISHED' and ${blogPosts.deletedAt} is null)`,
} as const satisfies Record<string, SQL>

export type TaxonomyCountTable = keyof typeof STATEMENTS

/** Anything that runs a raw statement: the app's `db` and a script's `createScriptDb()` client. */
interface SqlRunner {
  execute(query: SQL): PromiseLike<unknown>
}

/**
 * Sets every row's postCount in `table` to its PUBLISHED, non-deleted post count, through the
 * given client. Rejects when the statement fails; src/lib/blog-counts.ts catches and logs.
 */
export function recomputePostCounts(
  db: SqlRunner,
  table: TaxonomyCountTable
): PromiseLike<unknown> {
  return db.execute(STATEMENTS[table])
}
