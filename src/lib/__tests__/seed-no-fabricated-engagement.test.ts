// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { scannedSources, stripComments } from './source-scan'

const ENGAGEMENT_TABLES = 'postViews|postInteractions'
const COUNTERS = 'viewCount|likeCount|shareCount|commentCount'

/** Local names bound to an engagement table: `const pv = schema.postViews`, `import { postViews as pv }`. */
function tableAliases(code: string): string[] {
  const aliases: string[] = []
  const bindings = new RegExp(
    `\\b(?:const|let|var)\\s+([\\w$]+)\\s*=\\s*(?:[\\w$]+\\.)*(?:${ENGAGEMENT_TABLES})\\b(?!\\s*[.(\\[])`,
    'g'
  )
  for (const m of code.matchAll(bindings)) aliases.push(m[1] as string)
  for (const m of code.matchAll(
    new RegExp(`\\b(?:${ENGAGEMENT_TABLES})\\s+as\\s+([\\w$]+)`, 'g')
  )) {
    aliases.push(m[1] as string)
  }
  return aliases
}

/** Fabricated engagement in a seed source: invented randomness, view/interaction rows, non-zero counters. */
function fabricationHits(source: string): string[] {
  const code = stripComments(source)
  const hits: string[] = []
  for (const m of code.matchAll(
    /\b(Math\.random|randomInt|randomBytes|getRandomValues|faker)\b/g
  )) {
    hits.push(m[1] as string)
  }
  const targets = [ENGAGEMENT_TABLES, ...tableAliases(code)].join('|')
  // Any insert target that is (or is qualified to, or aliases) an engagement table.
  for (const m of code.matchAll(
    new RegExp(`\\.insert\\(\\s*(?:[\\w$]+\\.)*(${targets})\\s*\\)`, 'g')
  )) {
    hits.push(`insert ${m[1]}`)
  }
  // Raw SQL inserts, quoted or schema-qualified.
  for (const m of code.matchAll(
    /\binsert\s+into\s+(?:"?public"?\.)?"?(post_views|post_interactions)"?/gi
  )) {
    hits.push(`insert ${m[1]}`)
  }
  // `viewCount: <anything but 0>`, also with a quoted key.
  for (const m of code.matchAll(
    new RegExp(`(?:\\b|['"])(${COUNTERS})['"]?\\s*:(?!\\s*0\\s*[,}\\n])`, 'g')
  )) {
    hits.push(`engagement ${m[1]}`)
  }
  // Shorthand `{ viewCount }` / `{ a, likeCount, … }`: a value from elsewhere.
  for (const m of code.matchAll(new RegExp(`[{,]\\s*(${COUNTERS})\\s*(?=[,}])`, 'g'))) {
    hits.push(`engagement ${m[1]}`)
  }
  return hits
}

describe('seed fabricates no engagement (D-05)', () => {
  it.each([
    [
      'randomised views',
      'viewCount: Math.floor(Math.random() * 1000)',
      ['Math.random', 'engagement viewCount'],
    ],
    ['view rows', 'await db.insert(postViews).values({})', ['insert postViews']],
    [
      'interaction rows',
      'await db.insert( postInteractions ).values({})',
      ['insert postInteractions'],
    ],
    ['a variable counter', 'shareCount: n,', ['engagement shareCount']],
    [
      'a schema-qualified insert',
      'await db.insert(schema.postViews).values({})',
      ['insert postViews'],
    ],
    [
      'an aliased insert',
      'const pv = schema.postInteractions\nawait db.insert(pv).values({})',
      ['insert pv'],
    ],
    [
      'an import alias',
      "import { postViews as views } from '@/db/schema'\nawait db.insert(views).values({})",
      ['insert views'],
    ],
    [
      'raw SQL',
      'await db.execute(sql`INSERT INTO "post_views" (id) VALUES (1)`)',
      ['insert post_views'],
    ],
    [
      'raw qualified SQL',
      "sql`insert into public.post_interactions values ('x')`",
      ['insert post_interactions'],
    ],
    ['a quoted counter key', "'viewCount': 500,", ['engagement viewCount']],
    [
      'a shorthand counter',
      'const viewCount = 500\nrows.push({ title, viewCount })',
      ['engagement viewCount'],
    ],
    ['crypto.randomInt', 'likeCount: crypto.randomInt(50),', ['randomInt', 'engagement likeCount']],
    ['getRandomValues', 'crypto.getRandomValues(buf)', ['getRandomValues']],
  ])('flags %s', (_label, source, expected) => {
    expect(fabricationHits(source)).toEqual(expected)
  })

  it.each([
    ['zero like count', 'likeCount: 0,'],
    ['zero comment count at object end', 'commentCount: 0 }'],
    ['a sum read', 'sum(blogPosts.viewCount)'],
    ['a totals update', '.set({ totalViews })'],
    ['a commented random', '// Math.random() was here\nconst a = 1'],
    ['a quoted zero', "'shareCount': 0,"],
    ['a counter used in ordering', 'orderBy(desc(blogPosts.viewCount), desc(blogPosts.likeCount))'],
    ['an engagement table read', 'db.select().from(postViews)'],
    ['an unrelated insert', 'await db.insert(blogPosts).values(rows)'],
  ])('passes %s', (_label, source) => {
    expect(fabricationHits(source)).toEqual([])
  })

  it('scans the seed and the seed route, and finds no hits', () => {
    const sources = scannedSources(['drizzle', 'src/app/api/seed'])
    const paths = sources.map((f) => f.path)
    expect(paths).toContain('drizzle/seed.ts')
    expect(paths).toContain('src/app/api/seed/route.ts')
    const offenders = sources.flatMap(({ path, source }) =>
      fabricationHits(source).map((hit) => `${path}: ${hit}`)
    )
    expect(offenders).toEqual([])
  })

  it('has no view or interaction row writer anywhere in src, scripts or drizzle', () => {
    const offenders = scannedSources(['src', 'scripts', 'drizzle']).flatMap(({ path, source }) =>
      fabricationHits(source)
        .filter((hit) => hit.startsWith('insert '))
        .map((hit) => `${path}: ${hit}`)
    )
    expect(offenders).toEqual([])
  })
})
