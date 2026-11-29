/**
 * Scroll containment for wide blog content.
 *
 * Wide tables render inside a keyboard-focusable horizontal scroll region and
 * every raw `<pre>` is a tab stop (WCAG 2.1.1; axe scrollable-region-focusable),
 * so wide content scrolls inside its own box and never widens the page.
 *
 * Every outermost table gets the region, even one that fits: whether it
 * overflows depends on the viewport, and a region that is only sometimes
 * focusable would make the tab order change with the window size. Several
 * narrow tables therefore add several "Table N" landmarks; that is deliberate.
 *
 * Dependency-free on purpose: e2e specs import this module without loading
 * `marked`, and the server has no DOM. BlogPostArticle's sanitizer keeps only
 * the attributes emitted here (tabindex="0" on PRE and on a div.table-scroll
 * with a TABLE child, role="region" on that div).
 *
 * How it stays correct. The rewrite does not model the HTML tree builder. It runs
 * a spec-accurate tokenizer for the HTML data state (tags, attributes, comments,
 * bogus comments, and the raw-text/RCDATA elements script, style, textarea,
 * title, xmp, iframe, noembed and noframes), and it only rewrites documents
 * whose tree construction is fully determined by that token stream:
 *
 * - Bail-out: the input is returned byte-identical when it contains a start tag
 *   for svg, math, template, noscript, plaintext, select or frameset (foreign
 *   content, template contents, scripting-dependent parsing and tokenizer
 *   switches this scanner does not follow), a script whose content holds `<!--`
 *   (script escape states), a tag cut off by the end of the input (on the page
 *   the markup after the body completes it, so it is a real tag there), or, for
 *   wrapTables, any table structure it does not
 *   model: a `<table>` start tag while a table is open (nested, or a sibling
 *   reopen the tree builder resolves), a stray `</table>`, or a table with no
 *   matching `</table>`.
 * - Otherwise every table is outermost and flat, and is opened and closed in
 *   "in body" mode. A `<div>` start tag there behaves exactly like the
 *   `<table>` start tag after it (both close an open `<p>` in button scope;
 *   pages are no-quirks, `<!DOCTYPE html>`), nothing inside the table can pop
 *   the div (every scope check stops at the table), and the `</div>` right after
 *   `</table>` closes it. Content the parser foster-parents out of the table
 *   lands in the wrapper, before the table, instead of in the table's parent.
 *
 * src/lib/__tests__/table-scroll.parser.test.ts checks this against the real
 * parser (jsdom/parse5) on generated tag soup and every review repro.
 *
 * Trust model. Stored bodies are trusted admin content, and a hard load serves
 * them unsanitized (see BlogPostArticle). Removing stored `table-scroll` classes
 * (wrapTables, non-bail documents only) and the sanitizer's keep-hook are defence
 * in depth for the soft-navigation path, not a security boundary.
 *
 * Both functions run once per render on the stored body. They are not meant to
 * be fed their own output: wrapTables strips every stored `table-scroll` class
 * token, so a second pass would demote its own wrappers.
 */

export const TABLE_SCROLL_CLASS = 'table-scroll'

export function tableScrollLabel(n: number): string {
  return `Table ${n}`
}

export function tableScrollOpen(n: number): string {
  return `<div class="${TABLE_SCROLL_CLASS}" tabindex="0" role="region" aria-label="${tableScrollLabel(n)}">`
}

export const TABLE_SCROLL_CLOSE = '</div>'

/** Elements whose content the tokenizer reads as text up to the matching end tag. */
const RAW_TEXT = new Set([
  'script',
  'style',
  'textarea',
  'title',
  'xmp',
  'iframe',
  'noembed',
  'noframes',
])

/** Start tags whose presence makes the document one this scanner does not rewrite. */
const BAIL_TAGS = new Set([
  'svg',
  'math',
  'template',
  'noscript',
  'plaintext',
  'select',
  'frameset',
])

interface Attr {
  /** Lower-cased attribute name. */
  name: string
  /** Offset of the first character of the name. */
  start: number
  /** Offset just past the attribute (past the closing quote when quoted). */
  end: number
  /** Raw (undecoded) value text, or null for a bare attribute. */
  value: string | null
  /** Quote character around the value: `"`, `'` or `''` for unquoted. */
  quote: string
}

interface Tag {
  kind: 'start' | 'end'
  /** Lower-cased tag name. */
  name: string
  /** Offset of `<`. */
  start: number
  /** Offset just past the tag name. */
  nameEnd: number
  /** Offset just past `>`. */
  end: number
  attrs: Attr[]
}

interface Edit {
  from: number
  to: number
  text: string
}

function isSpace(c: string | undefined): boolean {
  return c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r'
}

function isAlpha(c: string | undefined): boolean {
  if (c === undefined) return false
  const k = c.charCodeAt(0) | 32
  return k >= 97 && k <= 122
}

/** End of a comment whose `<!--` ends just before `p` (abrupt `<!-->`/`<!--->` included). */
function commentEnd(html: string, p: number): number {
  if (html[p] === '>') return p + 1
  if (html[p] === '-' && html[p + 1] === '>') return p + 2
  const a = html.indexOf('-->', p)
  const b = html.indexOf('--!>', p)
  if (a === -1 && b === -1) return html.length
  if (b === -1 || (a !== -1 && a < b)) return a + 3
  return b + 4
}

/** End of a bogus comment or doctype (`<!…>`, `<?…>`, `</ …>`): the next `>`. */
function bogusCommentEnd(html: string, p: number): number {
  const i = html.indexOf('>', p)
  return i === -1 ? html.length : i + 1
}

/** Offset of the `<` of the end tag that closes raw-text element `name`, or the input length. */
function rawTextEnd(html: string, p: number, name: string): number {
  let at = p
  for (;;) {
    const i = html.indexOf('</', at)
    if (i === -1) return html.length
    const after = html[i + 2 + name.length]
    if (
      html.slice(i + 2, i + 2 + name.length).toLowerCase() === name &&
      (isSpace(after) || after === '/' || after === '>')
    ) {
      return i
    }
    at = i + 2
  }
}

/**
 * Read a start or end tag whose name begins at `nameStart`. Returns null when the
 * input ends inside the tag (the tokenizer drops such a tag).
 */
function readTag(html: string, lt: number, nameStart: number, kind: Tag['kind']): Tag | null {
  const n = html.length
  let p = nameStart
  while (p < n && !isSpace(html[p]) && html[p] !== '/' && html[p] !== '>') p++
  const tag: Tag = {
    kind,
    name: html.slice(nameStart, p).toLowerCase(),
    start: lt,
    nameEnd: p,
    end: 0,
    attrs: [],
  }
  for (;;) {
    // Whitespace separates attributes; a `/` not followed by `>` acts as whitespace.
    while (p < n && (isSpace(html[p]) || html[p] === '/')) p++
    if (p >= n) return null
    if (html[p] === '>') {
      tag.end = p + 1
      return tag
    }
    // Attribute name. Its first character is never a separator (a leading `=` is
    // part of the name), so it is always consumed.
    const start = p
    p++
    while (p < n && !isSpace(html[p]) && html[p] !== '/' && html[p] !== '>' && html[p] !== '=') p++
    const name = html.slice(start, p).toLowerCase()
    let q = p
    while (q < n && isSpace(html[q])) q++
    if (html[q] !== '=') {
      tag.attrs.push({ name, start, end: p, value: null, quote: '' })
      p = q
      continue
    }
    q++
    while (q < n && isSpace(html[q])) q++
    if (q >= n) return null
    const c = html[q]
    if (c === '"' || c === "'") {
      const close = html.indexOf(c, q + 1)
      if (close === -1) return null
      tag.attrs.push({ name, start, end: close + 1, value: html.slice(q + 1, close), quote: c })
      p = close + 1
    } else if (c === '>') {
      // `name=>`: missing value; the `>` closes the tag on the next turn.
      tag.attrs.push({ name, start, end: q, value: '', quote: '' })
      p = q
    } else {
      let r = q
      while (r < n && !isSpace(html[r]) && html[r] !== '>') r++
      tag.attrs.push({ name, start, end: r, value: html.slice(q, r), quote: '' })
      p = r
    }
  }
}

interface Scan {
  /** Every start and end tag outside comments and raw-text content, in document order. */
  tags: Tag[]
  /** The document holds something this scanner does not model (see the header). */
  bail: boolean
}

/** One pass of the data-state tokenizer. Raw-text elements contribute their own tags only. */
function scanTags(html: string): Scan {
  const n = html.length
  const tags: Tag[] = []
  let i = 0
  while (i < n) {
    const lt = html.indexOf('<', i)
    if (lt === -1) break
    const next = html[lt + 1]
    if (next === '!') {
      i = html.startsWith('<!--', lt) ? commentEnd(html, lt + 4) : bogusCommentEnd(html, lt + 2)
      continue
    }
    if (next === '?') {
      i = bogusCommentEnd(html, lt + 1)
      continue
    }
    if (next === '/') {
      const c = html[lt + 2]
      if (isAlpha(c)) {
        const tag = readTag(html, lt, lt + 2, 'end')
        if (!tag) return { tags, bail: true }
        tags.push(tag)
        i = tag.end
      } else if (c === '>') {
        i = lt + 3
      } else if (c === undefined) {
        break
      } else {
        i = bogusCommentEnd(html, lt + 2)
      }
      continue
    }
    if (isAlpha(next)) {
      const tag = readTag(html, lt, lt + 1, 'start')
      if (!tag) return { tags, bail: true }
      tags.push(tag)
      if (BAIL_TAGS.has(tag.name)) return { tags, bail: true }
      if (RAW_TEXT.has(tag.name)) {
        i = rawTextEnd(html, tag.end, tag.name)
        if (tag.name === 'script' && html.slice(tag.end, i).includes('<!--')) {
          return { tags, bail: true }
        }
      } else {
        i = tag.end
      }
      continue
    }
    i = lt + 1
  }
  return { tags, bail: false }
}

function applyEdits(html: string, edits: Edit[]): string {
  let out = ''
  let last = 0
  for (const e of edits) {
    out += html.slice(last, e.from) + e.text
    last = e.to
  }
  return out + html.slice(last)
}

// Sticky: matched at `lastIndex` in place, so no `&` copies the rest of the value.
const NUMERIC_REF = /&#(?:[xX]([0-9a-fA-F]+)|([0-9]+));?/y
const NAMED_SPACE_REF = /&(?:Tab|NewLine);/y

/**
 * Split a raw attribute value into class tokens the way the parser would see
 * them: numeric references and the two named whitespace references are decoded
 * before splitting (no other named reference yields ASCII whitespace, a letter
 * or `-`). Each token keeps its raw text so it can be written back unchanged.
 */
function classTokens(raw: string): { raw: string; decoded: string }[] {
  const tokens: { raw: string; decoded: string }[] = []
  let rawStart = -1
  let decoded = ''
  let p = 0
  const flush = (end: number) => {
    if (rawStart !== -1) tokens.push({ raw: raw.slice(rawStart, end), decoded })
    rawStart = -1
    decoded = ''
  }
  while (p < raw.length) {
    let ch = raw[p] as string
    let width = 1
    if (ch === '&') {
      NUMERIC_REF.lastIndex = p
      const num = NUMERIC_REF.exec(raw)
      NAMED_SPACE_REF.lastIndex = p
      const named = num ? null : NAMED_SPACE_REF.exec(raw)
      if (num) {
        const code = Number.parseInt(num[1] ?? num[2] ?? '', num[1] ? 16 : 10)
        ch = code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '�'
        width = num[0].length
      } else if (named) {
        ch = named[0] === '&Tab;' ? '\t' : '\n'
        width = named[0].length
      }
    }
    if (isSpace(ch)) flush(p)
    else {
      if (rawStart === -1) rawStart = p
      decoded += ch
    }
    p += width
  }
  flush(raw.length)
  return tokens
}

/**
 * The edits that remove the `table-scroll` token from a tag's class, keeping every
 * other token. Only the first `class` attribute counts (the parser drops
 * duplicates); when it carries the token, later duplicates are removed too, so
 * none of them takes effect once the first is edited or gone. The attribute
 * itself goes when no token is left. Only the attribute's own span is removed:
 * the separator in front of it stays, because the tokenizer accepts a quoted
 * value glued to the next attribute (`class="x"id="y"`), so that separator may
 * be the only thing between the tag name and what follows.
 */
function stripTableScrollClass(tag: Tag): Edit[] {
  const classes = tag.attrs.filter((a) => a.name === 'class')
  const first = classes[0]
  if (first?.value === null || first === undefined) return []
  const tokens = classTokens(first.value)
  const kept = tokens.filter((t) => t.decoded !== TABLE_SCROLL_CLASS)
  if (kept.length === tokens.length) return []
  const edits: Edit[] = []
  if (kept.length === 0) edits.push({ from: first.start, to: first.end, text: '' })
  else {
    const value = kept.map((t) => t.raw).join(' ')
    const text =
      first.quote === "'" ? `class='${value}'` : `class="${value.replace(/"/g, '&quot;')}"`
    edits.push({ from: first.start, to: first.end, text })
  }
  for (const dup of classes.slice(1)) edits.push({ from: dup.start, to: dup.end, text: '' })
  return edits
}

/**
 * Wrap each `<table>` in a labelled scroll region, numbered 1, 2, … in document
 * order, and remove the `table-scroll` class from every stored element, so the
 * only `.table-scroll` elements are the generated ones and every label is unique.
 * Returns the input unchanged for a bail-out document (see the header), nested
 * tables, a stray `</table>` or a table without its `</table>` included.
 */
export function wrapTables(html: string): string {
  const { tags, bail } = scanTags(html)
  if (bail) return html

  let open = false
  for (const tag of tags) {
    if (tag.name !== 'table') continue
    if (tag.kind === 'start') {
      if (open) return html
      open = true
    } else {
      if (!open) return html
      open = false
    }
  }
  if (open) return html

  const edits: Edit[] = []
  let n = 0
  for (const tag of tags) {
    if (tag.name === 'table' && tag.kind === 'end') {
      edits.push({ from: tag.end, to: tag.end, text: TABLE_SCROLL_CLOSE })
      continue
    }
    if (tag.kind !== 'start') continue
    if (tag.name === 'table') {
      n += 1
      edits.push({ from: tag.start, to: tag.start, text: tableScrollOpen(n) })
    }
    edits.push(...stripTableScrollClass(tag))
  }
  return applyEdits(html, edits)
}

/**
 * Add tabindex="0" to every `<pre>` start tag that has no tabindex attribute
 * (any value, any case). An existing tabindex is the author's and is kept.
 * Returns the input unchanged for a document holding a bail-out start tag or a
 * script with `<!--` (see the header); table structure does not matter here,
 * because adding an attribute changes no tree.
 */
export function focusablePre(html: string): string {
  const { tags, bail } = scanTags(html)
  if (bail) return html
  const edits: Edit[] = []
  for (const tag of tags) {
    if (tag.kind !== 'start' || tag.name !== 'pre') continue
    if (tag.attrs.some((a) => a.name === 'tabindex')) continue
    edits.push({ from: tag.nameEnd, to: tag.nameEnd, text: ' tabindex="0"' })
  }
  return applyEdits(html, edits)
}
