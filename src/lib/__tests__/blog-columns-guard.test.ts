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

/** Each balanced `{...}` whose opening brace ends a match of the global `opener`, with its index. */
function bracedArgsAt(source: string, opener: RegExp): Array<{ at: number; text: string }> {
  const out: Array<{ at: number; text: string }> = []
  for (const match of source.matchAll(opener)) {
    out.push(bracedFrom(source, (match.index ?? 0) + match[0].length - 1))
  }
  return out
}

/** The balanced `{...}` that opens at `start`. */
function bracedFrom(source: string, start: number): { at: number; text: string } {
  let depth = 0
  let i = start
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}' && --depth === 0) break
  }
  return { at: start, text: source.slice(start, i + 1) }
}

function bracedArgs(source: string, opener: RegExp): string[] {
  return bracedArgsAt(source, opener).map((arg) => arg.text)
}

/** The `{...}` argument of each `db.query.<table>.findFirst/findMany(` call, with its index. */
function relationalReads(source: string, table = 'blogPosts', methods = 'First|Many') {
  return bracedArgsAt(
    source,
    new RegExp(`\\.query\\.${table}\\s*\\.find(?:${methods})\\(\\s*\\{`, 'g')
  )
}

/** The `{...}` argument of each `db.query.blogPosts.findFirst/findMany(` call. */
function relationalArgs(source: string, methods = 'First|Many'): string[] {
  return relationalReads(source, 'blogPosts', methods).map((arg) => arg.text)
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

/** The comma-separated entries at an object literal's own top level, trimmed, empty ones dropped. */
function topLevelEntries(literal: string): string[] {
  const entries: string[] = []
  let from = 1
  for (const i of topLevelIndexes(literal)) {
    if (literal[i] !== ',') continue
    entries.push(literal.slice(from, i))
    from = i + 1
  }
  entries.push(literal.slice(from, literal.length - 1))
  return entries.map((entry) => entry.trim()).filter(Boolean)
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
 * The only `columns` preset a list read may name. Its value, an exclusion of
 * `content` and `searchVector`, is pinned in src/lib/blog-columns.ts below.
 */
const BODY_FREE_PRESETS = new Set(['BLOG_LIST_COLUMNS'])
/** The only `extras` a list read may name: the bounded body head. */
const BODY_FREE_EXTRAS = new Set(['BLOG_CONTENT_HEAD_EXTRAS'])

/** The `{...}` initializer of `const <name> = {...}` in `source`, or undefined. */
function sameFileLiteral(source: string, name: string): string | undefined {
  if (!/^\w+$/.test(name)) return undefined
  return bracedArgs(source, new RegExp(`\\bconst ${name}\\s*=\\s*\\{`, 'g'))[0]
}

/**
 * A `columns` value that cannot select the body: BLOG_LIST_COLUMNS, or an
 * inclusion literal (inline, or a `const` in the same file) whose every entry
 * is `<field>: true` and names no `content`. Exclusion literals (any `false`),
 * spreads, shorthand entries and every other identifier fail: in Drizzle's
 * exclusion mode `{ searchVector: false }` still selects the body.
 */
function columnsAreBodyFree(value: string, source: string): boolean {
  if (BODY_FREE_PRESETS.has(value)) return true
  const literal = value.startsWith('{') ? value : sameFileLiteral(source, value)
  if (literal === undefined) return false
  return topLevelEntries(literal).every(
    (entry) => /^\w+\s*:\s*true$/.test(entry) && !/^content\b/.test(entry)
  )
}

/**
 * Deny by default: true unless the read's own top-level `columns` is body free,
 * any `extras` is BLOG_CONTENT_HEAD_EXTRAS, and no spread could replace either
 * (a spread is allowed only before both an explicit `columns` and an explicit
 * `extras`, the way listBlogPosts spreads its where/order/limit query).
 */
function listReadMaySelectBody(arg: string, source: string): boolean {
  const entries = topLevelEntries(arg)
  const lastAt = (key: string) => entries.findLastIndex((e) => new RegExp(`^${key}\\s*:`).test(e))
  const columnsAt = lastAt('columns')
  const extrasAt = lastAt('extras')
  const lastSpreadAt = entries.findLastIndex((e) => e.startsWith('...'))
  if (columnsAt === -1 || lastSpreadAt > columnsAt) return true
  if (lastSpreadAt !== -1 && lastSpreadAt > extrasAt) return true
  if (extrasAt !== -1 && !BODY_FREE_EXTRAS.has(topLevelValue(arg, 'extras') ?? '')) return true
  return !columnsAreBodyFree(topLevelValue(arg, 'columns') ?? '', source)
}

/**
 * The admin branch of the `isAdmin ? db.query.blogPosts.findMany({ ...x,
 * columns: BLOG_POST_COLUMNS` ternary in listBlogPosts (src/lib/api-blog.ts),
 * the only sanctioned full-body list read. Anchored so `!isAdmin`, `! isAdmin`,
 * `notIsAdmin` or `x.isAdmin` never match.
 */
const ADMIN_BRANCH =
  /(?<!!\s*)(?<![\w.$])isAdmin\s*\?\s*db\.query\.blogPosts\s*\.findMany\(\{\s*\.\.\.\w+,\s*columns:\s*BLOG_POST_COLUMNS\b/g

/** Index of the `{` that opens each admin-branch read's argument. */
function adminBranchStarts(source: string): Set<number> {
  return new Set(
    [...source.matchAll(ADMIN_BRANCH)].map((m) => (m.index ?? 0) + m[0].indexOf('({') + 1)
  )
}

/** Each `post:` / `posts:` relation nested in any relational read: blog post rows reached by `with`. */
function nestedPostRelations(source: string): string[] {
  return relationalReads(source, '\\w+').flatMap(({ text }) =>
    [...text.matchAll(/\bposts?\s*:\s*/g)].map((m) => {
      const valueAt = (m.index ?? 0) + m[0].length
      return text[valueAt] === '{'
        ? bracedFrom(text, valueAt).text
        : (/^[^,}\s]+/.exec(text.slice(valueAt))?.[0] ?? '')
    })
  )
}

/**
 * List reads must never select the post body for anonymous callers (BLOG-02,
 * AUD-12, D-10). Counts every `db.query.blogPosts.findMany` read, except the
 * admin branch, and every `post(s):` relation nested in any relational read,
 * that listReadMaySelectBody does not clear. A relation given as `true` or an
 * identifier counts too.
 */
function anonymousBodyReads(source: string): number {
  const admin = adminBranchStarts(source)
  const lists = relationalReads(source, 'blogPosts', 'Many').filter(
    ({ at, text }) => !admin.has(at) && listReadMaySelectBody(text, source)
  ).length
  const relations = nestedPostRelations(source).filter(
    (value) => !value.startsWith('{') || listReadMaySelectBody(value, source)
  ).length
  return lists + relations
}

/** The bounded body head, the one sanctioned spelling (BLOG_CONTENT_HEAD_EXTRAS). */
const BOUNDED_HEAD = 'left($' + '{blogPosts.content}, $' + '{sql.raw(String(CONTENT_HEAD_CHARS))})'

/** True when `text` names `blogPosts.content` anywhere but inside the bounded head. */
function namesWholeBody(text: string): boolean {
  return /\bblogPosts\.content\b/.test(text.replaceAll(BOUNDED_HEAD, ''))
}

/** Index of the backtick that closes the template literal whose body starts at `i`. */
function templateEnd(source: string, i: number): number {
  while (i < source.length && source[i] !== '`') {
    if (source[i] === '\\') i += 2
    else if (source.startsWith('${', i)) i = interpolationEnd(source, i + 2) + 1
    else i++
  }
  return i
}

/** Index of the `}` that closes the interpolation whose expression starts at `i`. */
function interpolationEnd(source: string, i: number): number {
  let depth = 0
  for (; i < source.length; i++) {
    const ch = source[i]
    if (ch === '`') i = templateEnd(source, i + 1)
    else if (ch === '{') depth++
    else if (ch === '}' && depth-- === 0) return i
  }
  return i
}

/** The body span of every sql`…` template (nested ones too), interpolations kept. */
function sqlTemplates(source: string): Range[] {
  return [...source.matchAll(/\bsql(?:<[^>`]*>)?`/g)].map((m) => {
    const start = (m.index ?? 0) + m[0].length
    return [start, templateEnd(source, start)]
  })
}

/** A `[start, end)` span of a source file. */
type Range = readonly [number, number]

const matchRange = (m: RegExpExecArray): Range => [m.index, m.index + m[0].length]

/**
 * A raw statement that reads the body: it interpolates `blogPosts.content`
 * outside the bounded head, or it names the blog_posts table and its static
 * SQL names the `content` column (raw `left(content, N)` included).
 */
function rawSqlReadsBody(template: string): boolean {
  if (namesWholeBody(template)) return true
  if (!/\bblog_posts\b|\$\{blogPosts\}/.test(template)) return false
  return /(?<![\w.$])"?content"?(?!\w)/.test(staticSql(template))
}

/** A template body with each interpolation blanked to a space. */
function staticSql(template: string): string {
  let out = ''
  for (let i = 0; i < template.length; ) {
    if (template.startsWith('${', i)) {
      i = interpolationEnd(template, i + 2) + 1
      out += ' '
    } else {
      out += template[i++]
    }
  }
  return out
}

/**
 * List/aggregate reads outside the relational API must not ship the post body
 * either (D-10): select-builder field lists (`select`, `selectDistinct`,
 * `selectDistinctOn`), a field list given as an identifier, any
 * `getTableColumns(blogPosts)`, and raw sql templates. Only the bounded head
 * (BLOG_CONTENT_HEAD_EXTRAS, or BOUNDED_HEAD verbatim) may touch the body.
 * Single-post reads (findFirst, the [slug] routes and the post page) keep the
 * full body by design and are excluded by BODY_READ_EXEMPT.
 */
function selectBodyReads(source: string): number {
  const hits: Range[] = [
    ...bracedArgsAt(source, SELECT_FIELD_LIST)
      .filter(({ text }) => namesWholeBody(text))
      .map(({ at, text }): Range => [at, at + text.length]),
    ...[...source.matchAll(SELECT_IDENTIFIER)].map(matchRange),
    ...[...source.matchAll(/\bgetTableColumns\(\s*blogPosts\s*\)/g)].map(matchRange),
    ...sqlTemplates(source).filter(([start, end]) => rawSqlReadsBody(source.slice(start, end))),
  ]
  // One read per outermost hit: a body template inside a flagged field list is the same read.
  const inside = ([s, e]: Range, [os, oe]: Range) => os <= s && e <= oe && (os < s || e < oe)
  return hits.filter((hit) => !hits.some((other) => inside(hit, other))).length
}

const SELECT_OPENER = String.raw`\.select(?:Distinct(?:On)?)?\(\s*(?:\[[^\]]*\],\s*)?`
const SELECT_FIELD_LIST = new RegExp(`${SELECT_OPENER}\\{`, 'g')
const SELECT_IDENTIFIER = new RegExp(`${SELECT_OPENER}(?![\\s{)[])`, 'g')

function selectFieldLists(source: string): string[] {
  return bracedArgs(source, SELECT_FIELD_LIST)
}

/** Path prefixes where one post's full body is the page or response. */
const SINGLE_POST_PATHS = [
  'src/app/blog/[slug]/', // the post page renders the body
  'src/app/api/blog/[slug]/', // GET/PUT/DELETE one post return it
]

/** Files selectBodyReads skips, each with its reason. */
const BODY_READ_EXEMPT = [
  ...SINGLE_POST_PATHS,
  // The generated search_vector expression: DDL that Postgres evaluates, never a read.
  'src/db/schema.ts',
]

/**
 * `source` with its comments blanked, so prose in a comment (commas, "posts:")
 * cannot split or fake an entry of a query argument. String and template
 * contents are kept; an escaped character is never read as a delimiter, and a
 * quote string ends at a newline so a quote inside a regex literal cannot
 * swallow the rest of the file.
 */
function stripComments(source: string): string {
  let out = ''
  let quote = ''
  for (let i = 0; i < source.length; i++) {
    const ch = source[i] ?? ''
    if (ch === '\\') {
      out += source.slice(i, i + 2)
      i++
    } else if (quote) {
      out += ch
      if (ch === quote || (ch === '\n' && quote !== '`')) quote = ''
    } else if (source.startsWith('//', i)) {
      const end = source.indexOf('\n', i)
      i = (end === -1 ? source.length : end) - 1
    } else if (source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2)
      i = (end === -1 ? source.length : end + 2) - 1
      out += ' '
    } else {
      if (ch === "'" || ch === '"' || ch === '`') quote = ch
      out += ch
    }
  }
  return out
}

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
  // A sql template hole, written without a literal template hole in a plain string.
  const hole = (expr: string) => `$${'{'}${expr}}`
  const many = (arg: string) => `db.query.blogPosts.findMany(${arg})`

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

  it('topLevelEntries splits only at the top level', () => {
    expect(topLevelEntries('{ a: f(1, 2), ...q, b: { c: 1, d: 2 }, }')).toEqual([
      'a: f(1, 2)',
      '...q',
      'b: { c: 1, d: 2 }',
    ])
    expect(topLevelEntries('{}')).toEqual([])
  })

  it('anonymousBodyReads clears only the known body-free shapes', () => {
    for (const arg of [
      '{ ...query, columns: BLOG_LIST_COLUMNS, extras: BLOG_CONTENT_HEAD_EXTRAS, with: R }',
      '{ columns: BLOG_LIST_COLUMNS }',
      '{ where: x, columns: { slug: true, excerpt: true }, extras: BLOG_CONTENT_HEAD_EXTRAS }',
      '{ columns: {}, with: R }',
    ]) {
      expect(anonymousBodyReads(many(arg)), arg).toBe(0)
    }
    const local = 'const CARD = { id: true, slug: true } as const'
    expect(anonymousBodyReads(`${local}\n${many('{ columns: CARD }')}`)).toBe(0)
    // Single-post reads keep the body by design.
    expect(anonymousBodyReads('db.query.blogPosts.findFirst({ columns: BLOG_POST_COLUMNS })')).toBe(
      0
    )
  })

  // WR-01: each read below selects the body and used to pass, or would.
  it.each([
    ['the full preset', '{ ...q, columns: BLOG_POST_COLUMNS }'],
    ['content named in an inclusion literal', '{ columns: { slug: true, content: true } }'],
    ['shorthand content', '{ columns: { slug: true, content } }'],
    ['an exclusion literal', '{ columns: { searchVector: false } }'],
    ['an exclusion literal that also drops content', '{ columns: { content: false } }'],
    ['a spread-only read (the preset carries columns)', '{ where, ...POST_WITH_RELATIONS }'],
    ['no columns at all', '{ where: x, limit: 5 }'],
    ['an unknown preset', '{ columns: SOME_OTHER_PRESET }'],
    ['an alias of the full preset', '{ columns: ALL_COLUMNS }'],
    ['a spread inside the columns literal', '{ columns: { ...BLOG_LIST_COLUMNS, slug: true } }'],
    ['a spread after columns', '{ columns: BLOG_LIST_COLUMNS, ...extra }'],
    ['a spread with no explicit extras', '{ ...preset, columns: BLOG_LIST_COLUMNS }'],
    ['body extras', '{ columns: BLOG_LIST_COLUMNS, extras: { body: B } }'],
  ])('anonymousBodyReads flags %s', (_label, arg) => {
    expect(anonymousBodyReads(many(arg))).toBe(1)
  })

  it('anonymousBodyReads resolves a same-file preset and flags one naming content', () => {
    const local = 'const CARD = { id: true, content: true } as const'
    expect(anonymousBodyReads(`${local}\n${many('{ columns: CARD }')}`)).toBe(1)
    const alias = 'const ALL_COLUMNS = BLOG_POST_COLUMNS'
    expect(anonymousBodyReads(`${alias}\n${many('{ columns: ALL_COLUMNS }')}`)).toBe(1)
  })

  // WR-02: only the admin branch of a positive `isAdmin ?` ternary is exempt.
  it('anonymousBodyReads exempts only the admin branch of the ternary', () => {
    const branches = (cond: string) =>
      `${cond} ? db.query.blogPosts.findMany({ ...q, columns: BLOG_POST_COLUMNS, with: R }) : db.query.blogPosts.findMany({ ...q, columns: BLOG_LIST_COLUMNS, extras: BLOG_CONTENT_HEAD_EXTRAS, with: R })`
    expect(anonymousBodyReads(branches('isAdmin'))).toBe(0)
    expect(anonymousBodyReads(`return ${branches('isAdmin')}`)).toBe(0)
    for (const cond of ['!isAdmin', '! isAdmin', 'notIsAdmin', 'user.isAdmin']) {
      expect(anonymousBodyReads(branches(cond)), cond).toBe(1)
    }
    // The anonymous branch is still checked on its own.
    expect(
      anonymousBodyReads(
        'isAdmin ? db.query.blogPosts.findMany({ ...q, columns: BLOG_POST_COLUMNS }) : db.query.blogPosts.findMany({ ...q, columns: BLOG_POST_COLUMNS })'
      )
    ).toBe(1)
  })

  it('anonymousBodyReads checks post relations nested in any relational read', () => {
    const relation = (value: string) =>
      `db.query.categories.findFirst({ where: x, with: { posts: ${value} } })`
    expect(
      anonymousBodyReads(
        relation('{ where: y, extras: BLOG_CONTENT_HEAD_EXTRAS, columns: { slug: true } }')
      )
    ).toBe(0)
    for (const value of ['true', 'PRESET', '{ where: y }', '{ columns: { content: true } }']) {
      expect(anonymousBodyReads(relation(value)), value).toBe(1)
    }
    expect(
      anonymousBodyReads(
        'db.query.postViews.findMany({ columns: { id: true }, with: { post: true } })'
      )
    ).toBe(1)
  })

  it('selectBodyReads allows only the bounded head', () => {
    expect(
      selectBodyReads(
        'db.select({ slug: blogPosts.slug, content: blogPosts.content }).from(blogPosts)'
      )
    ).toBe(1)
    expect(selectBodyReads(`db.select({ body: sql\`${hole('blogPosts.content')}\` })`)).toBe(1)
    const bounded = `left(${hole('blogPosts.content')}, ${hole('sql.raw(String(CONTENT_HEAD_CHARS))')})`
    expect(bounded).toBe(BOUNDED_HEAD)
    expect(selectBodyReads(`db.select({ head: sql\`${bounded}\` }).from(blogPosts)`)).toBe(0)
    expect(selectBodyReads('db.select({ slug: blogPosts.slug }).from(blogPosts)')).toBe(0)
    expect(
      selectBodyReads('db.select({ head: BLOG_CONTENT_HEAD_EXTRAS.contentHead }).from(blogPosts)')
    ).toBe(0)
    expect(selectBodyReads('db.query.blogPosts.findFirst({ columns: BLOG_POST_COLUMNS })')).toBe(0)
  })

  // WR-03: each read below selects the body and used to pass.
  it.each([
    ['an unbounded left()', `db.select({ h: sql\`left(${hole('blogPosts.content')}, 1000000)\` })`],
    ['selectDistinct', 'db.selectDistinct({ c: blogPosts.content }).from(blogPosts)'],
    [
      'selectDistinctOn',
      'db.selectDistinctOn([blogPosts.slug], { c: blogPosts.content }).from(blogPosts)',
    ],
    ['getTableColumns', 'db.select({ ...getTableColumns(blogPosts) }).from(blogPosts)'],
    ['a field list given as an identifier', 'db.select(FIELDS).from(blogPosts)'],
    ['raw SQL naming the column', 'db.execute(sql`select slug, content from blog_posts`)'],
    ['raw SQL quoting the column', 'db.execute(sql`SELECT "content" FROM blog_posts LIMIT 5`)'],
    ['a raw left() of any length', 'db.execute(sql`select left(content, 4000) from blog_posts`)'],
    [
      'raw SQL over the interpolated table',
      `db.execute(sql\`select content from ${hole('blogPosts')}\`)`,
    ],
    [
      'raw SQL interpolating the column',
      `db.execute(sql\`select ${hole('blogPosts.content')} from x\`)`,
    ],
  ])('selectBodyReads flags %s', (_label, source) => {
    expect(selectBodyReads(source)).toBe(1)
  })

  it('raw SQL that never reads the body passes', () => {
    expect(
      selectBodyReads(
        "db.execute(sql`SELECT id, slug, 'x' as \"content_head\" FROM blog_posts WHERE status = 'PUBLISHED'`)"
      )
    ).toBe(0)
    // A content column of another table is not the post body.
    expect(selectBodyReads('db.execute(sql`select content from notes`)')).toBe(0)
    // Nested templates are read through, not cut at their inner backticks.
    const join = `sql.join(ids.map((i) => sql\`${hole('i')}\`), sql\`, \`)`
    const nested = `db.execute(sql\`select id from blog_posts where id in (${hole(join)}) and content is null\`)`
    expect(selectBodyReads(nested)).toBe(1)
  })
})

describe('blogPosts column discipline', () => {
  const files = DIRS.flatMap((d) => sourceFiles(join(ROOT, d)))
  const sources = files.map(
    (f) => [relative(ROOT, f), stripComments(readFileSync(f, 'utf8'))] as const
  )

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

  it('no select-builder, raw-SQL or getTableColumns read selects the post body', () => {
    const scanned = sources.filter(([file]) => !BODY_READ_EXEMPT.some((p) => file.startsWith(p)))
    const offenders = scanned.filter(([, s]) => selectBodyReads(s) !== 0).map(([file]) => file)
    expect(offenders).toEqual([])
    const fieldLists = sources.reduce((n, [, s]) => n + selectFieldLists(s).length, 0)
    expect(fieldLists).toBeGreaterThanOrEqual(10)
  })
})
