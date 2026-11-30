import { renderBlogBody } from '@/lib/blog-body'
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
 * on the server (markdown, fence split, table-scroll wrappers, focusable pre), so
 * the served HTML carries the scroll boxes. Sanitizing happens in BlogPostArticle,
 * on client renders only.
 */
export function BlogPostBody({
  content,
  contentType = 'MARKDOWN',
  title,
  className,
  allowCopy,
}: BlogPostBodyProps) {
  const parts = renderBlogBody({ content, contentType, title })
  return <BlogPostArticle parts={parts} className={className} allowCopy={allowCopy} />
}
