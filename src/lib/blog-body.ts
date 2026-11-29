import type { ContentType } from '@/types/blog'
import { type BlogPurifier, type BlogSanitizeMode, sanitizeBlogHtml } from './blog-sanitize'
import { decodeHtmlEntities, markdownToHtml, stripLeadingTitleHeading } from './markdown'
import { focusablePre, wrapTables } from './table-scroll'

/**
 * A rendered post body, as the ordered parts BlogPostArticle draws: sanitized HTML
 * (with the allow-list it was sanitized with, so a second pass uses the same one)
 * or a fenced code block's decoded source, which React renders as text.
 */
export type BlogBodyPart =
  | { kind: 'html'; mode: BlogSanitizeMode; html: string }
  | { kind: 'code'; language: string; code: string }

export interface BlogBodyInput {
  content: string
  contentType: ContentType
  /** Post title: a body that opens by repeating it has that heading dropped at render. */
  title?: string
}

// `marked` emits `<pre><code class="language-x">…</code></pre>` with the body
// HTML-escaped. Those fences are split out into the themed <CodeBlock> (copy
// button), with the entities decoded so React renders the original source
// rather than double-escaping it.
// Known limitation (pre-existing): a fence inside raw-HTML table markup splits the table across parts.
const FENCE_SPLIT = /(<pre><code(?: class="language-[\w-]+")?>[\s\S]*?<\/code><\/pre>)/g
const FENCE = /^<pre><code(?: class="language-([\w-]+)")?>([\s\S]*?)<\/code><\/pre>$/

// For HTML/RICH_TEXT content, defensively demote any in-body <h1> to <h2> so we
// never get a double-h1 alongside the page title in blog-post-layout.tsx.
// (Markdown content has its headings demoted by markdownToHtml.) Browser audit
// surfaced this on `/blog/stop-using-generic-scripts...`: the post body shipped
// with a literal <h1> matching the page title.
function demoteH1(html: string): string {
  return html.replace(/<h1(\s[^>]*)?>/gi, '<h2$1>').replace(/<\/h1>/gi, '</h2>')
}

/**
 * Render a stored post body to sanitized parts. Runs on the server render
 * (BlogPostBody, with the server purifier), so the served HTML is sanitized.
 *
 * - MARKDOWN: markdownToHtml (which wraps tables), drop a leading title heading,
 *   split out the fences, then each other part gets focusablePre and the inline
 *   allow-list. Empty parts between adjacent fences are kept, as before.
 * - HTML / RICH_TEXT: demote h1, wrapTables, focusablePre, drop a leading title
 *   heading, then the full allow-list, as one part.
 */
export function renderBlogBody(
  { content, contentType, title }: BlogBodyInput,
  purifier: BlogPurifier
): BlogBodyPart[] {
  if (contentType === 'MARKDOWN') {
    const rendered = markdownToHtml(content)
    const processed = title ? stripLeadingTitleHeading(rendered, title) : rendered
    return processed.split(FENCE_SPLIT).map((part): BlogBodyPart => {
      const fence = part.match(FENCE)
      if (fence) {
        const [, language, code] = fence
        return { kind: 'code', language: language || 'text', code: decodeHtmlEntities(code || '') }
      }
      return {
        kind: 'html',
        mode: 'inline',
        html: sanitizeBlogHtml(purifier, focusablePre(part), 'inline'),
      }
    })
  }
  const rendered = focusablePre(wrapTables(demoteH1(content)))
  const processed = title ? stripLeadingTitleHeading(rendered, title) : rendered
  return [{ kind: 'html', mode: 'full', html: sanitizeBlogHtml(purifier, processed, 'full') }]
}
