import { brandTitle, displayPostTitle, stripBrandSuffix } from '@/lib/brand'
import { stripInlineEmphasis } from '@/lib/inline-emphasis'

/**
 * Roughly what Google shows of a title before truncating (it measures pixels,
 * ~600px, which is about 60 characters of mixed-case text).
 */
export const TITLE_BUDGET = 60

/** Characters a title can use before the brand suffix pushes it past the budget (43). */
export const SEO_TITLE_MAX = TITLE_BUDGET - (brandTitle('x').length - 1)

const TRAILING_FILLER = new Set([
  'a',
  'an',
  'and',
  'the',
  'to',
  'of',
  'for',
  'with',
  'in',
  'on',
  'or',
  'at',
  'by',
  'as',
  'vs',
  'from',
  'into',
  'is',
  'are',
  'your',
  'that',
  'why',
  'how',
  'what',
  'when',
  '&',
  '+',
  '-',
  '—',
  '–',
])

// Created on first use and only where Intl.Segmenter exists, so importing this
// module can never throw (Firefox lacks Segmenter before 125). Without it the
// cut falls back to whole code points, which still never splits a surrogate pair.
let graphemes: Intl.Segmenter | null | undefined
function graphemeSegmenter(): Intl.Segmenter | null {
  if (graphemes === undefined) {
    graphemes =
      typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
        : null
  }
  return graphemes
}

/**
 * Longest prefix of whole user-perceived characters (grapheme clusters) at most
 * `max` UTF-16 units long, so a hard cut never splits a surrogate pair, an
 * emoji ZWJ sequence, a flag or a base letter from its combining mark. `max`
 * stays in UTF-16 units because that is what `.length` (and the budget) counts.
 * If not even the first cluster fits, falls back to whole code points.
 */
function graphemeCut(s: string, max: number): string {
  let end = 0
  const segmenter = graphemeSegmenter()
  if (segmenter !== null) {
    for (const { segment, index } of segmenter.segment(s)) {
      if (index + segment.length > max) break
      end = index + segment.length
    }
    if (end > 0) return s.slice(0, end)
  }
  for (const codePoint of s) {
    if (end + codePoint.length > max) break
    end += codePoint.length
  }
  return s.slice(0, end)
}

/**
 * Emphasis markers stripped to a fixed point. One pass can leave markers that a
 * second pass would read (`_a _b_._` -> `_a b._` -> `a b.`), and the title rule
 * must be idempotent on write; each pass that changes the text removes
 * characters, so the loop ends.
 */
function searchText(s: string): string {
  let previous = ''
  let current = s
  while (current !== previous) {
    previous = current
    current = stripInlineEmphasis(current)
  }
  return current
}

function tidy(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

/** Longest prefix of whole words within `max`, without dangling filler words or punctuation. */
function cutAtWord(s: string, max: number): string {
  const words = s.split(' ')
  const kept: string[] = []
  for (const w of words) {
    if ([...kept, w].join(' ').length > max) break
    kept.push(w)
  }
  // Only a single word longer than `max` leaves nothing whole to keep; that
  // one word is hard-cut, the only case where a word is ever split.
  if (kept.length === 0) return graphemeCut(s, max)
  while (kept.length > 1 && TRAILING_FILLER.has(kept[kept.length - 1]!.toLowerCase())) kept.pop()
  return kept.join(' ').replace(/[\s:;,.\-–—(&+]+$/, '') || graphemeCut(s, max)
}

/**
 * A resolved search-result title. `branded` titles render as
 * `<text> | Richard Hudson` (≤ TITLE_BUDGET); unbranded ones are the full post
 * title on its own (≤ TITLE_BUDGET), used when the title fits the budget alone
 * but not with the brand, so a search result never shows a word-cut title.
 */
export interface SeoTitle {
  text: string
  branded: boolean
}

/**
 * The single title rule, applied on write by POST/PUT /api/blog (and
 * categories) so whatever the publishing pipeline sends is stored compliant,
 * AND at read time for the post and category page <title>, og:title and
 * twitter:title so legacy stored values render compliant without a data
 * migration.
 *
 * In order: the given SEO title if it fits with the brand; else the post title
 * if it fits with the brand; else the full post title WITHOUT the brand if it
 * fits the budget alone; else (branded) the SEO title without a trailing
 * "(…)", its part before ": ", or a whole-word cut. A missing SEO title starts
 * from the post title. Idempotent: resolving the returned `text` against the
 * same post title yields the same result, so what the write path stores renders
 * unchanged.
 */
export function resolveSeoTitle(metaTitle: string | null | undefined, title: string): SeoTitle {
  const max = SEO_TITLE_MAX
  // A search title is text: emphasis markers go by the InlineMarkdown rules.
  const plain = tidy(searchText(stripBrandSuffix(title)))
  const seo = tidy(searchText(stripBrandSuffix(metaTitle || ''))) || plain
  const branded = (text: string): SeoTitle => ({ text, branded: true })
  if (seo.length <= max) return branded(seo)
  if (plain && plain.length <= max) return branded(plain)
  if (plain && plain.length <= TITLE_BUDGET) return { text: plain, branded: false }
  const noParen = tidy(seo.replace(/\s*\([^)]*\)\s*$/, ''))
  if (noParen && noParen.length <= max) return branded(noParen)
  const head = tidy(seo.split(': ')[0] ?? '')
  if (head.length >= 12 && head.length <= max) return branded(head)
  return branded(cutAtWord(noParen || seo, max))
}

/**
 * The SEO title (`metaTitle`) to store: `resolveSeoTitle(...).text`. At most
 * SEO_TITLE_MAX characters, except a full post title that fits TITLE_BUDGET on
 * its own (stored whole so the read path keeps rendering it unbranded).
 */
export function normalizeSeoTitle(metaTitle: string | null | undefined, title: string): string {
  return resolveSeoTitle(metaTitle, title).text
}

/**
 * Next.js metadata fields for a resolved title: a bare `title` the root
 * template brands, or `{ absolute }` for an unbranded one, plus the matching
 * og:title/twitter:title, so all three always agree.
 */
export function seoTitleMetadata(resolved: SeoTitle): {
  title: string | { absolute: string }
  shareTitle: string
} {
  return resolved.branded
    ? { title: resolved.text, shareTitle: brandTitle(resolved.text) }
    : { title: { absolute: resolved.text }, shareTitle: resolved.text }
}

/**
 * `displayPostTitle` as plain text: inline emphasis markers removed by the rules
 * InlineMarkdown renders them with (one pass, as it does), so every surface that
 * shows a title as text (JSON-LD, breadcrumbs, the /api/og card, RSS, image alt)
 * reads exactly what the visible title shows.
 */
export function plainPostTitle(title: string): string {
  return stripInlineEmphasis(displayPostTitle(title))
}
