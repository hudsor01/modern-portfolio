import { renderBlogBody } from '@/lib/blog-body'
import { serverBlogPurifier } from '@/lib/blog-sanitize.server'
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
 * Server Component boundary of the post body: renders and sanitizes the stored
 * body on the server (jsdom purifier), so the client component only ever
 * receives sanitized parts, in the served HTML and in the RSC payload alike.
 */
export function BlogPostBody({
  content,
  contentType = 'MARKDOWN',
  title,
  className,
  allowCopy,
}: BlogPostBodyProps) {
  const parts = renderBlogBody({ content, contentType, title }, serverBlogPurifier())
  return <BlogPostArticle parts={parts} className={className} allowCopy={allowCopy} />
}
