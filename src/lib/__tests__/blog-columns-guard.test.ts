// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Every blogPosts read names its columns, so the generated `search_vector`
 * (about as large as the post body) never crosses the Neon HTTP driver. See
 * src/lib/blog-columns.ts for why that transfer mattered.
 */
const ROOT = process.cwd()
const DIRS = ['src', 'drizzle', 'scripts']

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      return name === '__tests__' || name === 'migrations' ? [] : sourceFiles(path)
    }
    return /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

/** Each balanced `{...}` whose opening brace ends a match of the global `opener`. */
function bracedArgs(source: string, opener: RegExp): string[] {
  const out: string[] = []
  for (const match of source.matchAll(opener)) {
    let depth = 0
    let i = (match.index ?? 0) + match[0].length - 1
    const start = i
    for (; i < source.length; i++) {
      if (source[i] === '{') depth++
      else if (source[i] === '}' && --depth === 0) break
    }
    out.push(source.slice(start, i + 1))
  }
  return out
}

/** The `{...}` argument of each `db.query.blogPosts.findFirst/findMany(` call. */
function relationalArgs(source: string, methods = 'First|Many'): string[] {
  return bracedArgs(
    source,
    new RegExp(`\\.query\\.blogPosts\\s*\\.find(?:${methods})\\(\\s*\\{`, 'g')
  )
}

/** Indexes of the characters of an object literal that sit at its own top level. */
function* topLevelIndexes(arg: string): Generator<number> {
  let depth = 0
  for (let i = 0; i < arg.length; i++) {
    const ch = arg[i]
    if (ch === '{' || ch === '(' || ch === '[') depth++
    else if (ch === '}' || ch === ')' || ch === ']') depth--
    else if (depth === 1) yield i
  }
}

/** True when the object literal sets `columns` at its own top level (or spreads a preset). */
function hasTopLevelColumns(arg: string): boolean {
  for (const i of topLevelIndexes(arg)) {
    if (arg.startsWith('columns:', i) || arg.startsWith('...', i)) return true
  }
  return false
}

/** The text of a top-level `key: value` property of an object literal, or undefined. */
function topLevelValue(arg: string, key: string): string | undefined {
  for (const i of topLevelIndexes(arg)) {
    if (!arg.startsWith(`${key}:`, i)) continue
    let depth = 0
    let end = i + key.length + 1
    for (; end < arg.length; end++) {
      const ch = arg[end]
      if (ch === '{' || ch === '(' || ch === '[') depth++
      else if (ch === ')' || ch === ']') depth--
      else if (ch === '}') {
        if (depth === 0) break
        depth--
      } else if (ch === ',' && depth === 0) break
    }
    return arg.slice(i + key.length + 1, end).trim()
  }
  return undefined
}

/**
 * List reads must never select the post body for anonymous callers (BLOG-02,
 * AUD-12). Counts `findMany` reads whose `columns` is BLOG_POST_COLUMNS or a
 * literal with `content: true`, minus the admin branch of the
 * `isAdmin ? db.query.blogPosts.findMany({ ...x, columns: BLOG_POST_COLUMNS`
 * ternary in listBlogPosts (src/lib/api-blog.ts), the only sanctioned
 * full-body list read. Not floored at 0: an extra admin match can never hide
 * an anonymous read.
 */
function anonymousBodyReads(source: string): number {
  const bodyReads = relationalArgs(source, 'Many').filter((arg) => {
    const columns = topLevelValue(arg, 'columns')
    return columns === 'BLOG_POST_COLUMNS' || /\bcontent:\s*true\b/.test(columns ?? '')
  }).length
  return bodyReads - (source.match(ADMIN_BRANCH) ?? []).length
}

const ADMIN_BRANCH =
  /isAdmin\s*\?\s*db\.query\.blogPosts\s*\.findMany\(\{\s*\.\.\.\w+,\s*columns:\s*BLOG_POST_COLUMNS\b/g

/**
 * List/aggregate reads built with the select builder must not ship the post
 * body either (D-10): only the bounded head, `left(${blogPosts.content}, …)`
 * (BLOG_CONTENT_HEAD_EXTRAS), is allowed. Single-post reads (findFirst, the
 * [slug] routes and the post page) keep the full body by design and are
 * excluded by SINGLE_POST_PATHS.
 */
function selectBodyReads(source: string): number {
  return selectFieldLists(source).filter((arg) =>
    [...arg.matchAll(/blogPosts\.content/g)].some((m) => !arg.slice(0, m.index).endsWith('left(${'))
  ).length
}

function selectFieldLists(source: string): string[] {
  return bracedArgs(source, /\.select\(\s*\{/g)
}

/** Path prefixes where one post's full body is the page or response. */
const SINGLE_POST_PATHS = [
  'src/app/blog/[slug]/', // the post page renders the body
  'src/app/api/blog/[slug]/', // GET/PUT/DELETE one post return it
]

/** A bare `.returning()` or `select().from(blogPosts)` returns whole rows. */
function wholeRowWrites(source: string): string[] {
  const hits: string[] = []
  for (const m of source.matchAll(
    /\.(insert|update|delete)\(blogPosts\)[\s\S]*?\.returning\(\s*\)/g
  )) {
    const between = m[0]
    if (!/\.(insert|update|delete)\((?!blogPosts)/.test(between.slice(1))) hits.push(m[1] ?? '')
  }
  if (/\.select\(\s*\)\s*\.from\(blogPosts\)/.test(source)) hits.push('select')
  return hits
}

describe('detectors', () => {
  it('flags a relational read with no columns and passes one with columns', () => {
    const bad =
      'db.query.blogPosts.findFirst({ where: x, with: { author: { columns: { name: true } } } })'
    const good = 'db.query.blogPosts.findMany({ where: x, columns: BLOG_POST_COLUMNS, with: {} })'
    expect(relationalArgs(bad).map(hasTopLevelColumns)).toEqual([false])
    expect(relationalArgs(good).map(hasTopLevelColumns)).toEqual([true])
  })

  it('flags whole-row returning and select on blogPosts only', () => {
    expect(wholeRowWrites('db.insert(blogPosts).values(v).returning()')).toEqual(['insert'])
    expect(
      wholeRowWrites('db.insert(blogPosts).values(v).returning({ id: blogPosts.id })')
    ).toEqual([])
    expect(wholeRowWrites('db.select().from(blogPosts)')).toEqual(['select'])
    expect(wholeRowWrites('db.insert(tags).values(v).returning()')).toEqual([])
  })
})

describe('anonymous body detectors', () => {
  it('topLevelValue reads only the top-level property', () => {
    expect(
      topLevelValue(
        '{ where: x, columns: BLOG_LIST_COLUMNS, with: { a: { columns: { b: true } } } }',
        'columns'
      )
    ).toBe('BLOG_LIST_COLUMNS')
    expect(topLevelValue('{ columns: { slug: true, content: true }, x: 1 }', 'columns')).toBe(
      '{ slug: true, content: true }'
    )
    expect(topLevelValue('{ ...q, columns: BLOG_POST_COLUMNS, with: R }', 'columns')).toBe(
      'BLOG_POST_COLUMNS'
    )
    expect(topLevelValue('{ where: x }', 'columns')).toBeUndefined()
  })

  it('anonymousBodyReads allows only the admin branch of the ternary', () => {
    const ternary =
      'isAdmin ? db.query.blogPosts.findMany({ ...query, columns: BLOG_POST_COLUMNS, with: R }) : db.query.blogPosts.findMany({ ...query, columns: BLOG_LIST_COLUMNS, extras: E, with: R })'
    expect(anonymousBodyReads(ternary)).toBe(0)
    expect(
      anonymousBodyReads('db.query.blogPosts.findMany({ ...q, columns: BLOG_POST_COLUMNS })')
    ).toBe(1)
    expect(
      anonymousBodyReads('db.query.blogPosts.findMany({ columns: { slug: true, content: true } })')
    ).toBe(1)
    expect(
      anonymousBodyReads(
        'db.query.blogPosts.findMany({ columns: { slug: true, excerpt: true }, extras: E })'
      )
    ).toBe(0)
    expect(anonymousBodyReads('db.query.blogPosts.findFirst({ columns: BLOG_POST_COLUMNS })')).toBe(
      0
    )
  })

  it('selectBodyReads allows only the bounded head', () => {
    // The sql template placeholder, written without a literal template hole in a plain string.
    const hole = '$' + '{blogPosts.content}'
    expect(
      selectBodyReads(
        'db.select({ slug: blogPosts.slug, content: blogPosts.content }).from(blogPosts)'
      )
    ).toBe(1)
    expect(selectBodyReads(`db.select({ body: sql\`${hole}\` }).from(blogPosts)`)).toBe(1)
    expect(selectBodyReads(`db.select({ head: sql\`left(${hole}, 4000)\` }).from(blogPosts)`)).toBe(
      0
    )
    expect(selectBodyReads('db.select({ slug: blogPosts.slug }).from(blogPosts)')).toBe(0)
    expect(selectBodyReads('db.query.blogPosts.findFirst({ columns: BLOG_POST_COLUMNS })')).toBe(0)
  })
})

describe('blogPosts column discipline', () => {
  const files = DIRS.flatMap((d) => sourceFiles(join(ROOT, d)))
  const sources = files.map((f) => [relative(ROOT, f), readFileSync(f, 'utf8')] as const)

  it('finds the blogPosts queries it guards', () => {
    const count = sources.reduce((n, [, s]) => n + relationalArgs(s).length, 0)
    expect(count).toBeGreaterThan(8)
  })

  it('every db.query.blogPosts read declares columns', () => {
    const offenders = sources.flatMap(([file, s]) =>
      relationalArgs(s)
        .filter((arg) => !hasTopLevelColumns(arg))
        .map(() => file)
    )
    expect(offenders).toEqual([])
  })

  it('no whole-row returning() or select() on blogPosts', () => {
    const offenders = sources.flatMap(([file, s]) =>
      wholeRowWrites(s).map((op) => `${file}: ${op}`)
    )
    expect(offenders).toEqual([])
  })

  it('the preset spread into [slug] route queries carries columns', () => {
    const route = readFileSync(join(ROOT, 'src/app/api/blog/[slug]/route.ts'), 'utf8')
    expect(route).toMatch(/const POST_WITH_RELATIONS = \{\s*columns: BLOG_POST_COLUMNS,/)
  })

  it('no list read selects the post body on an anonymous path', () => {
    const offenders = sources.filter(([, s]) => anonymousBodyReads(s) !== 0).map(([file]) => file)
    expect(offenders).toEqual([])
  })

  it('the admin/anonymous split lives in listBlogPosts', () => {
    const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')
    const lib = read('src/lib/api-blog.ts')
    expect(lib.match(ADMIN_BRANCH)).toHaveLength(1)
    expect(lib).toContain('columns: BLOG_LIST_COLUMNS')
    expect(lib).toContain('extras: BLOG_CONTENT_HEAD_EXTRAS')
    for (const route of ['src/app/api/blog/route.ts', 'src/app/api/blog/analytics/route.ts']) {
      expect(read(route)).toContain('listBlogPosts(')
      expect(read(route)).not.toMatch(/\.query\.blogPosts\s*\.findMany/)
    }
  })

  it('BLOG_LIST_COLUMNS excludes body and search index', () => {
    const columns = readFileSync(join(ROOT, 'src/lib/blog-columns.ts'), 'utf8')
    expect(columns).toMatch(
      /export const BLOG_LIST_COLUMNS = \{ searchVector: false, content: false \} as const/
    )
  })

  it('no select-builder list read selects the post body', () => {
    const scanned = sources.filter(([file]) => !SINGLE_POST_PATHS.some((p) => file.startsWith(p)))
    const offenders = scanned.filter(([, s]) => selectBodyReads(s) !== 0).map(([file]) => file)
    expect(offenders).toEqual([])
    const fieldLists = sources.reduce((n, [, s]) => n + selectFieldLists(s).length, 0)
    expect(fieldLists).toBeGreaterThanOrEqual(10)
  })
})
