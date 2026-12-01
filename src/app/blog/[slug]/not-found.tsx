import type { Metadata } from 'next'
import { NotFoundShell } from '@/components/error/not-found-shell'

// Segment-level not-found for /blog/[slug]. Rendered when getBlogPost returns
// null and the page calls notFound(). HTTP 404 status comes from the
// notFound() call in the page; this template just supplies the body.
//
// Exporting metadata here overrides the layout-default title ("Richard
// Hudson | Revenue Operations Professional") that would otherwise leak
// into 404 responses — tab strips and social-share previews of bad blog
// URLs would look identical to the homepage.
export const metadata: Metadata = {
  title: '404 — Post not found',
  robots: { index: false, follow: false },
}

export default function BlogPostNotFound() {
  return (
    <NotFoundShell
      heading="Post not found"
      message="The post you're looking for doesn't exist or may have been moved."
      href="/blog"
      linkLabel="← Browse all posts"
      kind="post"
    />
  )
}
