import { type BlogBodyPart, renderBlogBody } from '@/lib/blog-body'
import { sanitizeBlogHtmlServer } from '@/lib/blog-sanitize.server'
import { createContextLogger } from '@/lib/logger'
import type { ContentType } from '@/types/blog'
import { BlogPostArticle } from './blog-post-article'

const logger = createContextLogger('BlogPostBody')

interface BlogPostBodyCommon {
  className?: string
  allowCopy?: boolean
}

type BlogPostBodyProps = BlogPostBodyCommon &
  (
    | {
        /** Parts already rendered and sanitized by `sanitizedBodyParts`. */
        parts: BlogBodyPart[]
      }
    | {
        content: string
        contentType?: ContentType
        /** Post title: a body that opens by repeating it has that heading dropped at render. */
        title?: string
      }
  )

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
 * The stored body rendered to parts on the server (markdown, fence split,
 * table-scroll wrappers, focusable pre) with every HTML part sanitized
 * (src/lib/blog-sanitize.server.ts). The post layout calls this once per request
 * and shares the parts between the table of contents and BlogPostBody.
 */
export function sanitizedBodyParts(input: {
  content: string
  contentType?: ContentType
  title?: string
}): BlogBodyPart[] {
  return renderBlogBody({
    content: input.content,
    contentType: input.contentType ?? 'MARKDOWN',
    title: input.title,
    onHeadingIdError: (error) =>
      logger.error('Blog heading ids could not be generated; body served without them', error),
  }).map(sanitizedPart)
}

/**
 * Server Component boundary of the post body: serves sanitized HTML on a hard
 * load, from precomputed `parts` or by rendering and sanitizing `content`.
 * BlogPostArticle sanitizes again on client renders, with DOMPurify and the same policy.
 */
export function BlogPostBody(props: BlogPostBodyProps) {
  const parts = 'parts' in props ? props.parts : sanitizedBodyParts(props)
  return <BlogPostArticle parts={parts} className={props.className} allowCopy={props.allowCopy} />
}
