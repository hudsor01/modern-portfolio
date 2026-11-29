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
 * the attributes emitted here (tabindex="0" on PRE and div.table-scroll,
 * role="region" on div.table-scroll).
 *
 * The rewrite runs on a single pass of a small HTML tag scanner, never on
 * regexes over the raw string. The scanner follows the HTML tokenizer's
 * boundaries: comments, raw-text elements and quoted or unquoted attribute
 * values are recognised, so `<table`/`<pre` in a comment, in `<script>`/
 * `<textarea>` content or inside an attribute value is never treated as a tag.
 * Anything the rewrite does not change is copied byte for byte. It does not
 * model tree construction (foreign content, script escape states, implied
 * end tags), which no blog body relies on.
 *
 * Both functions run once per render on the stored body. They are not meant to
 * be fed their own output: wrapTables strips every stored `table-scroll` class
 * token (see below), so a second pass would demote its own wrappers.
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
  'noscript',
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

/** End of a bogus comment (`<!…>`, `<?…>`, `</ …>`): the next `>`. */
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

/**
 * Every start and end tag outside comments and raw-text content, in document
 * order. Raw-text elements contribute their own start and end tags only.
 */
function scanTags(html: string): Tag[] {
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
        if (!tag) break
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
      if (!tag) break
      tags.push(tag)
      if (tag.name === 'plaintext') break
      i = RAW_TEXT.has(tag.name) ? rawTextEnd(html, tag.end, tag.name) : tag.end
      continue
    }
    i = lt + 1
  }
  return tags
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

const NUMERIC_REF = /^&#(?:[xX]([0-9a-fA-F]+)|([0-9]+));?/
const NAMED_SPACE_REF = /^&(?:Tab|NewLine);/

/**
 * Split a raw attribute value into class tokens the way the parser would see
 * them: numeric references and the two named whitespace references are decoded
 * before splitting. Each token keeps its raw text so it can be written back
 * unchanged.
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
      const rest = raw.slice(p)
      const num = NUMERIC_REF.exec(rest)
      const named = num ? null : NAMED_SPACE_REF.exec(rest)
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
 * The edit that removes the `table-scroll` token from a class attribute, keeping
 * every other token; the attribute itself goes when no token is left. Null when
 * the attribute carries no such token.
 */
function stripTableScrollClass(attr: Attr): Edit | null {
  if (attr.name !== 'class' || attr.value === null) return null
  const tokens = classTokens(attr.value)
  const kept = tokens.filter((t) => t.decoded !== TABLE_SCROLL_CLASS)
  if (kept.length === tokens.length) return null
  // Remove only the attribute's own span. The separator in front of it stays: the
  // tokenizer accepts a quoted value glued to the next attribute (`class="x"id="y"`), so
  // that separator may be the only thing between the tag name and what follows.
  if (kept.length === 0) return { from: attr.start, to: attr.end, text: '' }
  const value = kept.map((t) => t.raw).join(' ')
  const text = attr.quote === "'" ? `class='${value}'` : `class="${value.replace(/"/g, '&quot;')}"`
  return { from: attr.start, to: attr.end, text }
}

/**
 * Wrap each outermost `<table>` in a labelled scroll region, numbered 1, 2, …
 * in document order. A nested table stays inside its parent's region, and a
 * table with no matching `</table>` is left unwrapped, so the wrapper's `</div>`
 * is only ever emitted where the outer table has closed.
 *
 * Stored content cannot impersonate the wrapper: the `table-scroll` class token
 * is removed from every element in the input, so the only `.table-scroll`
 * elements are the ones generated here and every label is unique.
 */
export function wrapTables(html: string): string {
  const tags = scanTags(html)

  // Pair each depth-0 table start tag with the end tag that brings depth back to 0.
  const closes = new Map<number, number>()
  let depth = 0
  let open = -1
  tags.forEach((tag, index) => {
    if (tag.name !== 'table') return
    if (tag.kind === 'start') {
      if (depth === 0) open = index
      depth++
    } else if (depth > 0) {
      depth--
      if (depth === 0) closes.set(open, index)
    }
  })
  const closing = new Set(closes.values())

  const edits: Edit[] = []
  let n = 0
  tags.forEach((tag, index) => {
    if (closing.has(index)) edits.push({ from: tag.end, to: tag.end, text: TABLE_SCROLL_CLOSE })
    if (tag.kind !== 'start') return
    if (closes.has(index)) {
      n += 1
      edits.push({ from: tag.start, to: tag.start, text: tableScrollOpen(n) })
    }
    for (const attr of tag.attrs) {
      const edit = stripTableScrollClass(attr)
      if (edit) edits.push(edit)
    }
  })
  return applyEdits(html, edits)
}

/**
 * Add tabindex="0" to every `<pre>` start tag that has no tabindex attribute
 * (any value, any case). An existing tabindex is the author's and is kept.
 */
export function focusablePre(html: string): string {
  const edits: Edit[] = []
  for (const tag of scanTags(html)) {
    if (tag.kind !== 'start' || tag.name !== 'pre') continue
    if (tag.attrs.some((a) => a.name === 'tabindex')) continue
    edits.push({ from: tag.nameEnd, to: tag.nameEnd, text: ' tabindex="0"' })
  }
  return applyEdits(html, edits)
}
