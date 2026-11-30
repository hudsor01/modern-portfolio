import { type BlogBodyPart, renderBlogBody } from '@/lib/blog-body'
import { sanitizeBlogHtmlServer } from '@/lib/blog-sanitize.server'
import { createContextLogger } from '@/lib/logger'
import type { ContentType } from '@/types/blog'
import { BlogPostArticle } from './blog-post-article'

const logger = createContextLogger('BlogPostBody')

interface BlogPostBodyProps {
  content: string
  contentType?: ContentType
  /** Post title: a body that opens by repeating it has that heading dropped at render. */
  title?: string
  className?: string
  allowCopy?: boolean
}

/**
 * One HTML part, sanitized. Fails closed: a part the sanitizer cannot process
 * (a body nested thousands of elements deep exhausts the stack) is served empty
 * and reported, rather than unsanitized or as a failed page.
 */
function sanitizedPart(part: BlogBodyPart): BlogBodyPart {
  if (part.kind !== 'html') return part
  try {
    return { ...part, html: sanitizeBlogHtmlServer(part.html, part.mode) }
  } catch (error) {
    logger.error(
      'Blog body part could not be sanitized; served empty',
      error instanceof Error ? error : new Error(String(error))
    )
    return { ...part, html: '' }
  }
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
  const parts = renderBlogBody({ content, contentType, title }).map(sanitizedPart)
  return <BlogPostArticle parts={parts} className={className} allowCopy={allowCopy} />
}
