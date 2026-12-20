import { isBioBoilerplate } from '@/lib/bio-boilerplate'
import { endsWithAbbreviation, SENTENCE_END } from '@/lib/sentence-boundary'
import { decodeTextEntities } from '@/lib/text-entities'
import { parseInlineEmphasis } from '@/lib/inline-emphasis'

/**
 * Excerpt helpers for blog cards. Pure, so they run on the server page and
 * are unit-tested without a database. Output is always plain text.
 */

const EXCERPT_MAX = 160
export const LEDE_MAX = 320
export const META_MAX = 160
/**
 * Floor for STORED excerpts and metas, in code points (D-07). Shorter stored
 * text is a fragment and is derived from the body instead. Derived paragraphs
 * keep MIN_PARAGRAPH_LENGTH.
 */
export const MIN_SEO_TEXT_LENGTH = 80
const MIN_PARAGRAPH_LENGTH = 40
/** Body prefix, in code points, that every lede and feed description is derived from. */
export const CONTENT_HEAD_CHARS = 4000

export { isBioBoilerplate }

// Escapes, code spans and emphasis are parsed by inline-emphasis.ts, shared
// with the title renderer (InlineMarkdown), so a title is styled and stripped
// by one parser.

// Inline images and links. The text may not contain a bracket. The destination
// allows a lone `]` and one level of balanced parentheses or brackets
// (`?a[]=1`, a `"title [1]"`); each item starts with a distinct character, so
// a failed match backtracks over at most one item at a time: linear on long
// runs of `[` or `[a](` (the old `[^\]]*` / `[^)]*` forms were quadratic).
const MD_DESTINATION = String.raw`\((?:[^()[]|\([^()[]*\)|\[[^()[\]]*\])*\)`
const MD_IMAGE = new RegExp(String.raw`!\[[^[\]]*\]` + MD_DESTINATION, 'g')
const MD_LINK = new RegExp(String.raw`\[([^[\]]*)\]` + MD_DESTINATION, 'g')

/**
 * Strip inline markdown to plain text, decode entities, collapse whitespace.
 * Code span contents are kept verbatim (no emphasis stripping, no entity
 * decoding); only their backticks are dropped.
 */
export function stripMarkdownToPlain(markdown: string): string {
  const runs = parseInlineEmphasis(markdown, (text) =>
    text.replace(MD_IMAGE, '').replace(MD_LINK, '$1')
  )
  // Entities decode across emphasis boundaries but never inside a code span, and
  // a decoded entity is never read as markup again.
  let plain = ''
  let pending = ''
  for (const run of runs) {
    if (run.code) {
      plain += decodeTextEntities(pending) + run.text
      pending = ''
    } else {
      pending += run.text
    }
  }
  plain += decodeTextEntities(pending)
  return plain.replace(/\s+/g, ' ').trim()
}

const FENCE_LINE = /^\s*(```|~~~)/
const NON_PROSE_START = /^(#|>|- |\* |\+ |\d+\. |\||!\[|<)/
const HORIZONTAL_RULE = /^([-*_])(\s*\1){2,}$/

const WHITESPACE = /\s/
const TRAILING_PUNCTUATION = /[,;:.…\-–—\s]+$/
const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u

/** `head` without trailing punctuation, plus one '…'; '' when nothing is left. */
function withEllipsis(head: string): string {
  const body = head.replace(TRAILING_PUNCTUATION, '')
  return body === '' ? '' : `${body}…`
}

/** `end`, moved back one unit if it would split a UTF-16 surrogate pair. */
function codePointCut(text: string, end: number): number {
  const code = text.charCodeAt(end - 1)
  return code >= 0xd800 && code <= 0xdbff ? end - 1 : end
}

const FINAL_TERMINATOR = /[.!?][”"’')\]]?$/
// A sentence that ends in an author's '...' (plus an optional closing quote or
// bracket): rendered as '…' at a cut, so no output ends in a run that reads as
// the pipeline's hard cut.
const FINAL_DOT_RUN = /\.{3,}([”"’')\]]?)$/

function endsWithSentence(text: string): boolean {
  const m = FINAL_TERMINATOR.exec(text)
  return m !== null && !endsWithAbbreviation(text.slice(0, m.index + 1))
}

/**
 * Locate the trailing run of ellipses: any mix of '…' and runs of three or more
 * '.', optionally separated by whitespace. Scans backwards once, so it is
 * linear in the input; a regex with `\.{3,}` nested in a repeated group
 * backtracks exponentially on a long dot run that is followed by more text.
 */
function trailingEllipsis(t: string): { start: number; hard: boolean; soft: boolean } {
  let start = t.length
  let hard = false
  let soft = false
  while (start > 0) {
    let j = start
    while (j > 0 && WHITESPACE.test(t[j - 1] as string)) j--
    if (j > 0 && t[j - 1] === '…') {
      soft = true
      start = j - 1
      continue
    }
    let k = j
    while (k > 0 && t[k - 1] === '.') k--
    if (j - k < 3) break
    hard = true
    start = k
  }
  return { start, hard, soft }
}

/**
 * Cut text to at most `max` characters. Prefers the last sentence end in the
 * second half of the window (no ellipsis); otherwise cuts at a word boundary
 * and appends exactly one '…'. A trailing ASCII '...' is the pipeline's hard
 * cut and may end mid-word, so its partial word is dropped; a stored '…' is an
 * author's ellipsis and is kept once. Output never ends in '...'; a dot run
 * inside the kept text is the author's and is returned as written. Text with
 * no letter or number returns '' so callers can fall back.
 */
export function truncateAtBoundary(text: string, max: number): string {
  let t = text.trim()
  const run = trailingEllipsis(t)
  const hardCut = run.hard
  const softEllipsis = !run.hard && run.soft
  t = t.slice(0, run.start).trimEnd()
  // Nothing but ellipses, punctuation or dashes: there is no text to keep, so
  // let the caller fall back instead of emitting a lone '…' or '—'.
  if (!LETTER_OR_NUMBER.test(t)) return ''
  if (!hardCut && !softEllipsis && t.length <= max) return t
  if (softEllipsis && t.length <= max - 1) return withEllipsis(t)
  // A hard cut that lands just after a finished sentence cut nothing mid-word:
  // keep that sentence whole rather than dropping its last word.
  if (hardCut && t.length <= max && endsWithSentence(t)) return t

  const minEnd = Math.ceil(max / 2)
  let sentenceEnd = -1
  for (const m of t.matchAll(SENTENCE_END)) {
    const end = m.index + m[0].length
    if (end > max) break
    if (end >= minEnd && !endsWithAbbreviation(t.slice(0, m.index + 1), t.slice(end)))
      sentenceEnd = end
  }
  if (sentenceEnd > 0) return t.slice(0, sentenceEnd).replace(FINAL_DOT_RUN, '…$1')

  let head: string
  if (hardCut && t.length <= max - 1) {
    const lastSpace = t.lastIndexOf(' ')
    head = lastSpace > 0 ? t.slice(0, lastSpace) : t
  } else {
    const lastSpace = t.slice(0, max).lastIndexOf(' ')
    head = lastSpace > 0 ? t.slice(0, lastSpace) : t.slice(0, codePointCut(t, max - 1))
  }
  return withEllipsis(head)
}

/**
 * The site's prose-block split (shared with the n8n Parse AI Response node,
 * which bundles it): trimmed blocks in order, fenced code (toggled per block by
 * an odd fence-line count), non-prose starts and horizontal rules skipped.
 */
export function proseParagraphs(content: string): string[] {
  return [...proseBlocks(content)]
}

/**
 * `proseParagraphs`, lazily: each block is fence-scanned, trimmed and tested
 * only when the caller asks for the next one, so `firstParagraph` stops at the
 * first lead instead of walking the whole body.
 */
function* proseBlocks(content: string): Generator<string> {
  let inFence = false
  for (const block of content.split(/\n\s*\n/)) {
    const fenceCount = block.split('\n').filter((line) => FENCE_LINE.test(line)).length
    if (inFence || fenceCount > 0) {
      if (fenceCount % 2 === 1) inFence = !inFence
      continue
    }
    const trimmed = block.trim()
    if (trimmed === '' || NON_PROSE_START.test(trimmed) || HORIZONTAL_RULE.test(trimmed)) continue
    yield trimmed
  }
}

/**
 * The paragraph floor on plain text (shared with the n8n Parse AI Response
 * node, which bundles it): at least MIN_PARAGRAPH_LENGTH UTF-16 units, not the
 * author bio (posts that carry the bio excerpt usually open their body with the
 * same bio paragraph, so it can never be the replacement), and a letter or
 * number (a paragraph of nothing but ellipses, punctuation or dashes has no
 * text to show).
 */
export function isLeadParagraph(plain: string): boolean {
  return (
    plain.length >= MIN_PARAGRAPH_LENGTH && !isBioBoilerplate(plain) && LETTER_OR_NUMBER.test(plain)
  )
}

function firstParagraph(content: string): string {
  for (const block of proseBlocks(content)) {
    const plain = stripMarkdownToPlain(block)
    if (isLeadParagraph(plain)) return plain
  }
  return ''
}

/**
 * The floor test on already-plain text: not a bio opener, and what
 * truncateAtBoundary would keep has a letter or number and at least
 * MIN_SEO_TEXT_LENGTH code points.
 */
function usablePlain(plain: string): boolean {
  if (plain === '' || isBioBoilerplate(plain)) return false
  // Measure what truncateAtBoundary keeps: a trailing ellipsis run is dropped,
  // and text with no letter or number renders as nothing.
  const core = plain.slice(0, trailingEllipsis(plain).start).trimEnd()
  if (!LETTER_OR_NUMBER.test(core)) return false
  if (core.length < MIN_SEO_TEXT_LENGTH) return false
  if (core.length >= 2 * MIN_SEO_TEXT_LENGTH) return true
  return Array.from(core).length >= MIN_SEO_TEXT_LENGTH
}

/**
 * Stored excerpt/meta text as every resolver renders it at `max`, or '' when it
 * is unusable. The one floor rule: `isUsableSeoText` and the resolvers both go
 * through it, so they cannot disagree.
 */
function storedSeoText(raw: string | null | undefined, max: number): string {
  // Bio detection runs on the plain text, so markup or a leading entity
  // (`**I spent…**`, `&nbsp;I spent…`) cannot hide the opener.
  const plain = stripMarkdownToPlain(raw ?? '')
  return usablePlain(plain) ? truncateAtBoundary(plain, max) : ''
}

/**
 * True when stored excerpt/meta text is usable as is: after markdown stripping,
 * entity decoding and whitespace collapsing it is not a bio opener, has a letter
 * or number, and keeps at least MIN_SEO_TEXT_LENGTH code points once a trailing
 * ellipsis run is dropped.
 */
export function isUsableSeoText(raw: string | null | undefined): boolean {
  return storedSeoText(raw, META_MAX) !== ''
}

/**
 * Keep a real excerpt (normalised to plain text and truncated like a derived
 * one, so metadata never carries raw markdown, numeric entities or the common
 * named ones); replace an unusable one (see `isUsableSeoText`) with the first
 * real paragraph of the body, or '' when none qualifies. `maxLength` defaults
 * to EXCERPT_MAX (cards, feeds); the post-page lede passes LEDE_MAX.
 */
export function resolveExcerpt(
  input: {
    excerpt: string | null | undefined
    content: string | null | undefined
  },
  opts: { maxLength?: number } = {}
): string {
  const max = opts.maxLength ?? EXCERPT_MAX
  // Unusable stored text (bio, blank, markup- or ellipsis-only, under the
  // floor) falls through to the body like an empty one.
  return (
    storedSeoText(input.excerpt, max) ||
    truncateAtBoundary(firstParagraph(input.content ?? ''), max)
  )
}

/**
 * The first CONTENT_HEAD_CHARS code points of a body, like Postgres
 * `left(content, 4000)` (which counts characters, not UTF-16 units). Never
 * splits a surrogate pair.
 */
export function contentHeadOf(content: string | null | undefined): string {
  if (!content) return ''
  if (content.length <= CONTENT_HEAD_CHARS) return content
  return Array.from(content).slice(0, CONTENT_HEAD_CHARS).join('')
}

/**
 * The post lede: stored excerpt, else the body's first real paragraph, else a
 * non-bio meta description, at LEDE_MAX. The post page holds the full row and
 * the RSS feed reads only `left(content, 4000)`; both resolve from the same
 * bounded prefix, so page lede and feed description are identical by
 * construction. The bound exists because whole-body feed reads caused the
 * 2026-11-24 Neon egress outage.
 */
export function resolvePostLede(input: {
  excerpt: string | null | undefined
  content: string | null | undefined
  metaDescription: string | null | undefined
}): string {
  const opts = { maxLength: LEDE_MAX }
  return (
    resolveExcerpt({ excerpt: input.excerpt, content: contentHeadOf(input.content) }, opts) ||
    resolveExcerpt({ excerpt: input.metaDescription, content: null }, opts)
  )
}

/**
 * Meta description: the stored one when it is usable (see `isUsableSeoText`),
 * as plain text within META_MAX; otherwise derived like an excerpt.
 */
export function resolveMetaDescription(input: {
  metaDescription: string | null | undefined
  excerpt: string | null | undefined
  content: string | null | undefined
}): string {
  return (
    storedSeoText(input.metaDescription, META_MAX) ||
    resolveExcerpt({ excerpt: input.excerpt, content: input.content }, { maxLength: META_MAX })
  )
}

/**
 * True for non-blank stored text the resolvers would discard (bio opener,
 * markup-only, no letter or number, or under MIN_SEO_TEXT_LENGTH). `undefined`
 * (field omitted) and `null` (cleared) are never "needs derivation": they pass
 * through as sent. A plain boolean, not a type guard: false does not mean
 * "not a string", so callers narrow with `typeof` where they need one.
 */
export function seoTextNeedsDerivation(raw: string | null | undefined): boolean {
  return typeof raw === 'string' && raw.trim() !== '' && !isUsableSeoText(raw)
}

function isOverLong(raw: string | null | undefined): boolean {
  return typeof raw === 'string' && raw.length > META_MAX
}

/**
 * Taxonomy (tag/category) meta as stored: returned as sent unless longer than
 * `META_MAX`, then trimmed on a sentence, else a word, boundary with one `…`
 * (`null` when it has no text). Taxonomy has no excerpt/body to fall back to.
 * No bio test: a tag or category description is the admin's own text, never
 * the post-body bio paragraph the excerpt resolvers skip, and a false
 * positive here would store NULL with nothing to derive from (PR #309 WR-08).
 * Only the tags and categories POST routes call it.
 */
export function fitMetaDescription(raw: string | null | undefined): string | null | undefined {
  if (typeof raw !== 'string' || !isOverLong(raw)) return raw
  return truncateAtBoundary(stripMarkdownToPlain(raw), META_MAX) || null
}

/**
 * SEO and descriptive text the admin API stores is normalized, never rejected,
 * so publishing cannot fail on it (same rule as `normalizeSeoTitle` and
 * `fitMetaDescription`). The limits match the DB columns (`ogDescription`
 * varchar(300), `twitterDescription` varchar(200)) or the long-standing API caps.
 */
export const STORED_TEXT_LIMITS = {
  excerpt: 500,
  ogTitle: 100,
  ogDescription: 300,
  twitterTitle: 100,
  twitterDescription: 200,
  featuredImageAlt: 200,
  taxonomyDescription: 500,
} as const

const KEYWORD_MAX = 50
const KEYWORDS_MAX = 10

/**
 * Stored text as sent when it fits `max` (`undefined` = omitted, `null` =
 * cleared); otherwise plain text cut on a sentence, else a word, boundary with
 * one `…` (`null` when it has no text).
 */
export function fitStoredText<T extends string | null | undefined>(
  raw: T,
  max: number
): T | string | null {
  if (typeof raw !== 'string' || raw.length <= max) return raw
  return truncateAtBoundary(stripMarkdownToPlain(raw), max) || null
}

/**
 * Keywords as stored: each trimmed, empties dropped, an item over 50 chars cut
 * to its longest whole-word prefix (a single over-long word is hard cut), the
 * first 10 kept in order. Keywords are tags, not prose, so no ellipsis. Items
 * after the 10th kept one are never read, so the cost is bounded by where the
 * first 10 non-empty items end, not by the list length.
 */
export function fitKeywords(items: readonly string[]): string[] {
  const out: string[] = []
  for (const raw of items) {
    let item = raw.trim()
    if (item.length > KEYWORD_MAX) {
      const window = item.slice(0, KEYWORD_MAX + 1)
      const boundary = WHITESPACE.test(window[KEYWORD_MAX] as string)
        ? KEYWORD_MAX
        : window.lastIndexOf(' ', KEYWORD_MAX - 1)
      item = item.slice(0, boundary > 0 ? boundary : codePointCut(item, KEYWORD_MAX)).trim()
    }
    if (item !== '') out.push(item)
    if (out.length === KEYWORDS_MAX) break
  }
  return out
}

/**
 * True when the stored meta must come from the excerpt/body: unusable text
 * (bio opener, markup-only, or under MIN_SEO_TEXT_LENGTH; never rejected), or
 * an over-long meta with no text of its own. PUT uses it to know when to read
 * the stored post.
 */
export function metaDescriptionNeedsDerivation(raw: string | null | undefined): boolean {
  return seoTextNeedsDerivation(raw) || (isOverLong(raw) && !isUsableSeoText(raw))
}

/**
 * SEO text as the admin API stores it: normalized, never rejected, so
 * publishing cannot fail on it (the same rule as `normalizeSeoTitle`). An
 * excerpt or meta description that is unusable (see `isUsableSeoText`) is
 * replaced by one derived from the body: the excerpt at `LEDE_MAX`, the meta at
 * `META_MAX` (from the kept or derived excerpt, else the body), each cut on a sentence,
 * else a word, boundary with one `…`; `null` when the body yields nothing.
 * A meta longer than `META_MAX` is trimmed the same way (markdown stripped, cut
 * on a sentence, else a word, boundary with one `…`), falling back to the
 * excerpt/body when it has no text of its own; it is never rejected.
 * Every other value, including `undefined` (field omitted on PUT) and `null`
 * (field cleared), is returned as sent.
 */
export function normalizeStoredSeoText<
  E extends string | null | undefined,
  M extends string | null | undefined,
>(input: {
  excerpt: E
  metaDescription: M
  content: string | null | undefined
  /** Excerpt the meta may be derived from when `excerpt` was omitted (PUT). */
  currentExcerpt?: string | null
}): { excerpt: E | string | null; metaDescription: M | string | null } {
  const excerpt = seoTextNeedsDerivation(input.excerpt)
    ? resolveExcerpt({ excerpt: null, content: input.content }, { maxLength: LEDE_MAX }) || null
    : fitStoredText(input.excerpt, STORED_TEXT_LIMITS.excerpt)
  const fallbackExcerpt = excerpt === undefined ? input.currentExcerpt : excerpt
  const metaDescription = seoTextNeedsDerivation(input.metaDescription)
    ? resolveMetaDescription({
        metaDescription: null,
        excerpt: fallbackExcerpt,
        content: input.content,
      }) || null
    : isOverLong(input.metaDescription)
      ? resolveMetaDescription({
          metaDescription: input.metaDescription,
          excerpt: fallbackExcerpt,
          content: input.content,
        }) || null
      : input.metaDescription
  return { excerpt, metaDescription }
}
