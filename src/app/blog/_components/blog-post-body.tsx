import { renderBlogBody } from '@/lib/blog-body'
import { sanitizeBlogHtmlServer } from '@/lib/blog-sanitize.server'
import type { ContentType } from '@/types/blog'
import { BlogPostArticle } from './blog-post-article'

interface BlogPostBodyProps {
  content: string
  contentType?: ContentType
  /** Post title: a body that opens by repeating it has that heading dropped at render. */
  title?: string
  className?: string
  allowCopy?: boolean
}

/**
 * Server Component boundary of the post body: renders the stored body to parts
 * on the server (markdown, fence split, table-scroll wrappers, focusable pre) and
 * sanitizes every HTML part (src/lib/blog-sanitize.server.ts), so a hard load
 * serves sanitized HTML with the scroll boxes. BlogPostArticle sanitizes again on
 * client renders, with DOMPurify and the same policy.
 */
export function BlogPostBody({
  content,
  contentType = 'MARKDOWN',
  title,
  className,
  allowCopy,
}: BlogPostBodyProps) {
  const parts = renderBlogBody({ content, contentType, title }).map((part) =>
    part.kind === 'html' ? { ...part, html: sanitizeBlogHtmlServer(part.html, part.mode) } : part
  )
  return <BlogPostArticle parts={parts} className={className} allowCopy={allowCopy} />
}
