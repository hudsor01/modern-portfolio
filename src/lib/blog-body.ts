import type { ContentType } from '@/types/blog'
import type { BlogSanitizeMode } from './blog-sanitize'
import { addHeadingIds } from './blog-heading-ids'
import { decodeHtmlEntities, markdownToHtml, stripLeadingTitleHeading } from './markdown'
import { focusablePre, wrapTables } from './table-scroll'

/**
 * A rendered post body, as the ordered parts BlogPostArticle draws: HTML (with the
 * allow-list a client render sanitizes it with) or a fenced code block's decoded
 * source, which React renders as text.
 */
export type BlogBodyPart =
  | { kind: 'html'; mode: BlogSanitizeMode; html: string }
  | { kind: 'code'; language: string; code: string }

interface BlogBodyInput {
  content: string
  contentType: ContentType
  /** Post title: a body that opens by repeating it has that heading dropped at render. */
  title?: string
  /**
   * Called when heading ids cannot be generated (the body is then served without them).
   * The server caller logs through it; this module stays free of the logger and its
   * Sentry import, because e2e helpers load it under plain Bun.
   */
  onHeadingIdError?: (error: Error) => void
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
 * addHeadingIds, failing closed: if parse5 or the splice throws (a stack or memory
 * failure on pathological nesting), the body is returned without generated ids, so
 * the post still renders (sanitised) and simply has no table of contents.
 */
function withHeadingIds(html: string, onError: BlogBodyInput['onHeadingIdError']): string {
  try {
    return addHeadingIds(html)
  } catch (error) {
    onError?.(error instanceof Error ? error : new Error(String(error)))
    return html
  }
}

/**
 * A stored post body split into the parts BlogPostArticle draws, with every
 * post-pass applied. Pure string work (no DOM), so it runs in the Server
 * Component (BlogPostBody) and the served HTML already carries the table-scroll
 * wrappers and focusable pre boxes:
 *
 * - MARKDOWN: markdownToHtml (which wraps tables), drop a leading title heading,
 *   give every H2 a slug id (addHeadingIds), split out the fences, then each other part gets focusablePre and is marked
 *   for the inline allow-list. Empty parts between adjacent fences are kept.
 * - HTML / RICH_TEXT: demote h1, wrapTables, focusablePre, drop a leading title
 *   heading, give every H2 a slug id, as one part for the full allow-list.
 *
 * Heading ids are added here, before either sanitizer, so both serve the same
 * stored id as `user-content-<slug>` (adding them after sanitising would diverge
 * on a client re-sanitise).
 *
 * Nothing is sanitized here: BlogPostBody sanitizes each HTML part on the server
 * (./blog-sanitize.server), and BlogPostArticle again on client renders
 * (./blog-sanitize.client), with the same policy.
 */
export function renderBlogBody({
  content,
  contentType,
  title,
  onHeadingIdError,
}: BlogBodyInput): BlogBodyPart[] {
  if (contentType === 'MARKDOWN') {
    const rendered = markdownToHtml(content)
    const processed = withHeadingIds(
      title ? stripLeadingTitleHeading(rendered, title) : rendered,
      onHeadingIdError
    )
    return processed.split(FENCE_SPLIT).map((part): BlogBodyPart => {
      const fence = part.match(FENCE)
      if (fence) {
        const [, language, code] = fence
        return { kind: 'code', language: language || 'text', code: decodeHtmlEntities(code || '') }
      }
      return { kind: 'html', mode: 'inline', html: focusablePre(part) }
    })
  }
  const rendered = focusablePre(wrapTables(demoteH1(content)))
  const processed = withHeadingIds(
    title ? stripLeadingTitleHeading(rendered, title) : rendered,
    onHeadingIdError
  )
  return [{ kind: 'html', mode: 'full', html: processed }]
}
