import { Marked, type Tokens } from 'marked'
import { stripInlineEmphasis } from './inline-emphasis'
import { decodeTextEntities } from './text-entities'
import { wrapTables } from './table-scroll'

/**
 * Markdown rendering for trusted blog-post bodies.
 *
 * Replaces a hand-rolled regex parser that escaped the whole document up front
 * and then re-escaped URLs — which double-escaped every href/src, never
 * rendered images (the link pass consumed `![alt](url)` first), and never
 * matched relative URLs (`/` had already become `&#x2F;`). `marked` tokenizes
 * correctly; heading demotion and external-link hardening are applied as
 * post-passes.
 *
 * Output is NOT sanitized here: the parts renderBlogBody (./blog-body) splits it
 * into are sanitized on the server (./blog-sanitize.server) and again on client
 * renders (./blog-sanitize), as the HTML/RICH_TEXT path is. Blog content is
 * trusted (token-gated admin writes), not user input.
 * Tables are wrapped in a focusable scroll region (see ./table-scroll).
 */
export function markdownToHtml(markdown: string): string {
  const html = blogMarked.parse(markdown) as string
  return wrapTables(externalizeLinks(demoteHeadings(html)))
}

const BR_TAG = /^<br\s*\/?>$/i
/** `\s` (which covers U+00A0 and U+FEFF) plus the zero-width U+200B and U+2060. */
const BLANK_TEXT = /^[\s\u200B\u2060]*$/

/** An inline HTML token that renders nothing visible: one comment, or a `<br>` in any case or form. */
function isInvisibleHtml(html: string): boolean {
  if (html.startsWith('<!--')) return html.indexOf('-->', 2) === html.length - 3
  return BR_TAG.test(html)
}

/**
 * A header cell with no content: nothing, whitespace (U+00A0 and the
 * zero-width U+200B, U+2060, U+FEFF included, as characters or entities), an
 * HTML comment or a `<br>`. An escape token is content: `\&nbsp;` is the
 * literal text `&nbsp;` the author wants shown, never an entity to decode.
 */
function isBlankCell(token: Tokens.TableCell): boolean {
  let text = ''
  for (const t of token.tokens) {
    if (t.type === 'html' && isInvisibleHtml(t.text)) continue
    if (t.type !== 'text') return false
    text += t.text
  }
  return BLANK_TEXT.test(decodeTextEntities(text))
}

// Dedicated instance (the global `marked` is never mutated). A blank header
// cell becomes a <td>: an empty <th> fails axe `empty-table-header`, and the
// Phase 47 per-post sweep needs a fixed renderer. Other cells use the default.
const blogMarked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    tablecell(token) {
      if (!token.header || !isBlankCell(token)) return false
      return `<td${token.align ? ` align="${token.align}"` : ''}></td>\n`
    },
  },
})

// Heading-demotion passes, ordered high→low so a heading demoted on one pass
// isn't demoted again. Compiled once at module load rather than rebuilding 10
// RegExp objects on every render. Global regexes are safe to reuse across
// calls: String.prototype.replace resets lastIndex when it completes.
const HEADING_DEMOTIONS = [5, 4, 3, 2, 1].map((level) => ({
  openTag: new RegExp(`<h${level}(\\s[^>]*)?>`, 'gi'),
  closeTag: new RegExp(`</h${level}>`, 'gi'),
  openReplacement: `<h${level + 1}$1>`,
  closeReplacement: `</h${level + 1}>`,
}))

/**
 * Shift every heading down one level (h1→h2 … h5→h6; h6 unchanged) so body
 * markdown never emits an `<h1>` that competes with the page title's `<h1>`.
 * A double-h1 confuses Google's content-hierarchy parser; this preserves the
 * visual hierarchy (the `prose` wrapper styles h2–h6) while fixing semantics.
 */
function demoteHeadings(html: string): string {
  let out = html
  for (const { openTag, closeTag, openReplacement, closeReplacement } of HEADING_DEMOTIONS) {
    out = out.replace(openTag, openReplacement).replace(closeTag, closeReplacement)
  }
  return out
}

/**
 * Add `target="_blank" rel="noopener noreferrer"` to external (http/https)
 * links. `marked` emits bare `<a href>`; relative/anchor links are left as-is.
 */
function externalizeLinks(html: string): string {
  return html.replace(
    /<a href="(https?:\/\/[^"]*)"/gi,
    '<a href="$1" target="_blank" rel="noopener noreferrer"'
  )
}

/**
 * Decode the five HTML entities `marked` escapes in code-fence content back to
 * their characters, so a `<CodeBlock>` (which renders the value as React text,
 * re-escaping it) displays the original source instead of double-escaped
 * entities. `&amp;` is decoded last to avoid re-introducing other entities.
 */
export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

/** Lower-cased plain text of a title/heading: markup, entities, emphasis marks and spacing removed. */
export function normalizeTitle(value: string): string {
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, ''))
    .replace(/[*_`]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * `normalizeTitle` of a post title, which is markdown: read first by the parser
 * InlineMarkdown renders it with, so an escaped marker counts as its character
 * and a code span as its text, as they do in a rendered heading or in alt text.
 */
export function normalizePostTitle(title: string): string {
  return normalizeTitle(stripInlineEmphasis(title))
}

/**
 * Drop a leading `<h1>` to `<h3>` whose text repeats the post title. The page header
 * already renders the title as the H1, and stored bodies often open with the same
 * line again. Render-time only: the stored post is never touched. Any other
 * opening heading is kept.
 */
export function stripLeadingTitleHeading(html: string, title: string): string {
  const m = /^\s*<h([1-3])(?:\s[^>]*)?>([\s\S]*?)<\/h\1>/i.exec(html)
  if (!m) return html
  const target = normalizePostTitle(title)
  if (target && normalizeTitle(m[2] ?? '') === target)
    return promoteHeadings(html.slice(m[0].length))
  return html
}

/**
 * Re-level the headings left after the repeated title is gone, so the page `<h1>`
 * is followed by an `<h2>` and heading order never skips (axe heading-order).
 *
 * - Any `<h1>` still in the body becomes an `<h2>` first: the page header owns the only h1.
 * - The shift is taken from the FIRST remaining heading, not the shallowest. A later,
 *   shallower heading (a stray h1 or h2) used to pin the minimum at 2, so an opening `<h3>`
 *   stayed an `<h3>` straight under the page `<h1>`.
 * - Later headings shift by the same amount and bottom out at `<h2>`, so relative levels are
 *   kept wherever they can be and nothing is promoted above h2.
 */
function promoteHeadings(html: string): string {
  const demoted = html.replace(/<h1(?=[\s>])/gi, '<h2').replace(/<\/h1>/gi, '</h2>')
  const first = /<h([2-6])[\s>]/i.exec(demoted)
  const shift = first ? Number(first[1]) - 2 : 0
  if (shift <= 0) return demoted
  return demoted.replace(/<(\/?)h([1-6])(?=[\s>])/gi, (_, slash: string, level: string) => {
    return `<${slash}h${Math.max(2, Number(level) - shift)}`
  })
}
